import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { RoomSimulation } from './simulation.js';
import {
  ONLINE_MAX_PLAYERS, ONLINE_SNAPSHOT_RATE, ONLINE_TICK_RATE,
  normalizeRoom, sanitizeCallsign,
} from '../src/systems/onlineProtocol.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_MESSAGE_BYTES = 4096;
const MAX_MESSAGES_PER_SECOND = 240;

function makeRoomCode() {
  const bytes = crypto.randomBytes(5);
  return [...bytes].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
}

function send(socket, message) {
  if (socket.readyState !== WebSocket.OPEN) return;
  try { socket.send(JSON.stringify(message)); } catch { /* socket closed between check and send */ }
}

/** HTTP upgrade + room lifecycle. The simulation itself has no socket dependency. */
export class GameServer {
  constructor(httpServer, { tickRate = ONLINE_TICK_RATE, snapshotRate = ONLINE_SNAPSHOT_RATE, allowOtherUpgrades = false } = {}) {
    this.httpServer = httpServer;
    this.allowOtherUpgrades = allowOtherUpgrades;
    this.rooms = new Map();
    this.clients = new Map();
    this.wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
    this.tickRate = tickRate;
    this.snapshotRate = snapshotRate;
    this.intervals = new Set();

    httpServer.on('upgrade', (request, socket, head) => this.handleUpgrade(request, socket, head));
    this.wss.on('connection', (socket, request) => this.handleConnection(socket, request));

    this.simulationTimer = setInterval(() => this.simulate(), 1000 / tickRate);
    this.snapshotTimer = setInterval(() => this.broadcastSnapshots(), 1000 / snapshotRate);
    this.heartbeatTimer = setInterval(() => this.heartbeat(), 30000);
    this.intervals.add(this.simulationTimer);
    this.intervals.add(this.snapshotTimer);
    this.intervals.add(this.heartbeatTimer);
  }

  handleUpgrade(request, socket, head) {
    let pathname;
    try { pathname = new URL(request.url, 'http://localhost').pathname; } catch { socket.destroy(); return; }
    if (pathname !== '/ws') {
      // Vite owns its HMR upgrade on the development server. Production keeps
      // the stricter behavior and rejects unknown upgrade paths.
      if (this.allowOtherUpgrades) return;
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(request, socket, head, (ws) => {
      this.wss.emit('connection', ws, request);
    });
  }

  handleConnection(socket) {
    socket.playerId = null;
    socket.roomCode = null;
    socket.isAlive = true;
    socket.messageWindow = Date.now();
    socket.messageCount = 0;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('message', (data) => this.handleMessage(socket, data));
    socket.on('close', () => this.disconnect(socket));
    socket.on('error', () => this.disconnect(socket));
    send(socket, { type: 'hello', maxPlayers: ONLINE_MAX_PLAYERS });
  }

  handleMessage(socket, data) {
    const now = Date.now();
    if (now - socket.messageWindow >= 1000) {
      socket.messageWindow = now;
      socket.messageCount = 0;
    }
    socket.messageCount++;
    if (socket.messageCount > MAX_MESSAGES_PER_SECOND) {
      send(socket, { type: 'error', message: 'RATE_LIMITED' });
      socket.close(1008, 'rate limited');
      return;
    }
    if (data.length > MAX_MESSAGE_BYTES) return;
    let message;
    try { message = JSON.parse(data.toString()); } catch { return; }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return;

    try {
      if (message.type === 'create') this.createRoom(socket, message);
      else if (message.type === 'join') this.joinRoom(socket, message);
      else if (message.type === 'input') this.receiveInput(socket, message);
      else if (message.type === 'action') this.receiveAction(socket, message);
      else if (message.type === 'start') this.startRoom(socket);
      else if (message.type === 'leave') this.disconnect(socket, true);
      else if (message.type === 'ping') send(socket, { type: 'pong', time: message.time });
    } catch {
      send(socket, { type: 'error', message: 'INVALID_MESSAGE' });
    }
  }

  createRoom(socket, message) {
    if (socket.roomCode) return this.roomError(socket, 'ALREADY_IN_ROOM');
    let code;
    do { code = makeRoomCode(); } while (this.rooms.has(code));
    const room = new RoomSimulation(code);
    this.rooms.set(code, room);
    this.attach(socket, room, message.name);
  }

  joinRoom(socket, message) {
    if (socket.roomCode) return this.roomError(socket, 'ALREADY_IN_ROOM');
    const code = normalizeRoom(message.code);
    const room = this.rooms.get(code);
    if (!room) return this.roomError(socket, 'ROOM_NOT_FOUND');
    if (room.players.size >= ONLINE_MAX_PLAYERS) return this.roomError(socket, 'ROOM_FULL');
    this.attach(socket, room, message.name);
  }

  attach(socket, room, name) {
    const id = crypto.randomUUID();
    const result = room.addPlayer({ id, name: sanitizeCallsign(name) });
    if (result.error) {
      if (room.players.size === 0) this.rooms.delete(room.code);
      return this.roomError(socket, result.error);
    }
    socket.playerId = id;
    socket.roomCode = room.code;
    this.clients.set(id, socket);
    send(socket, { type: 'joined', id, code: room.code, maxPlayers: ONLINE_MAX_PLAYERS });
    this.broadcastRoom(room);
    this.sendSnapshot(room);
  }

  receiveInput(socket, message) {
    const room = this.roomFor(socket);
    if (!room) return this.roomError(socket, 'NOT_IN_ROOM');
    const seq = Number(message.seq);
    room.setInput(socket.playerId, message.input, Number.isFinite(seq) ? seq : 0);
  }

  receiveAction(socket, message) {
    const room = this.roomFor(socket);
    if (!room) return this.roomError(socket, 'NOT_IN_ROOM');
    if (typeof message.action !== 'string' || message.action.length > 24) return;
    room.action(socket.playerId, message.action, message.value);
  }

  startRoom(socket) {
    const room = this.roomFor(socket);
    if (!room) return this.roomError(socket, 'NOT_IN_ROOM');
    const result = room.start();
    if (result.error) return this.roomError(socket, result.error);
    this.broadcastRoom(room);
    this.sendSnapshot(room);
  }

  roomFor(socket) {
    return socket.roomCode ? this.rooms.get(socket.roomCode) : null;
  }

  roomError(socket, message) {
    send(socket, { type: 'error', message });
  }

  disconnect(socket, close = false) {
    if (socket.playerId && this.clients.get(socket.playerId) === socket) this.clients.delete(socket.playerId);
    const room = socket.roomCode ? this.rooms.get(socket.roomCode) : null;
    if (room && socket.playerId) {
      room.removePlayer(socket.playerId);
      if (room.players.size === 0) this.rooms.delete(room.code);
      else {
        this.broadcastRoom(room);
        this.sendSnapshot(room);
      }
    }
    socket.playerId = null;
    socket.roomCode = null;
    if (close && socket.readyState === WebSocket.OPEN) socket.close(1000, 'left room');
  }

  broadcastRoom(room) {
    const message = room.roomSnapshot();
    for (const player of room.players.values()) {
      const socket = this.clients.get(player.id);
      if (socket) send(socket, message);
    }
  }

  sendSnapshot(room) {
    const socketPlayers = [...room.players.values()]
      .map((player) => this.clients.get(player.id))
      .filter(Boolean);
    if (!socketPlayers.length) { room.drainEvents(); return; }
    const events = room.drainEvents();
    const message = room.snapshot(events);
    for (const socket of socketPlayers) send(socket, message);
  }

  broadcastSnapshots() {
    for (const room of this.rooms.values()) this.sendSnapshot(room);
  }

  simulate() {
    const dt = 1 / this.tickRate;
    for (const room of this.rooms.values()) room.update(dt);
  }

  heartbeat() {
    for (const socket of this.wss.clients) {
      if (!socket.isAlive) { socket.terminate(); continue; }
      socket.isAlive = false;
      socket.ping();
    }
  }

  close() {
    for (const timer of this.intervals) clearInterval(timer);
    this.intervals.clear();
    for (const socket of this.wss.clients) socket.terminate();
    this.wss.close();
  }
}
