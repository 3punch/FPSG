/* Browser WebSocket transport for the separate online mode. */
import { onlineSocketUrl } from './onlineProtocol.js';

const INPUT_RATE = 30;

export class OnlineManager {
  constructor({ onRoom, onSnapshot, onStatus, onError, onEvent } = {}) {
    this.onRoom = onRoom;
    this.onSnapshot = onSnapshot;
    this.onStatus = onStatus;
    this.onError = onError;
    this.onEvent = onEvent;
    this.socket = null;
    this.playerId = null;
    this.roomCode = null;
    this.room = null;
    this.snapshot = null;
    this.sequence = 0;
    this.pending = new Map();
    this.lastInputSent = 0;
    this.intentionalClose = false;
    this.generation = 0;
    this.pingTimer = null;
  }

  get connected() {
    const Socket = window.WebSocket;
    return Boolean(Socket && this.socket && this.socket.readyState === Socket.OPEN && this.playerId);
  }

  connect({ mode, code = '', name = 'VIPER' }) {
    this.close();
    this.intentionalClose = false;
    const generation = ++this.generation;
    this.onStatus?.('connecting');
    let socket;
    try { socket = new window.WebSocket(onlineSocketUrl(window.location)); }
    catch { this.onError?.('WEBSOCKET_UNAVAILABLE'); this.onStatus?.('error'); return; }
    this.socket = socket;
    socket.addEventListener('open', () => {
      if (generation !== this.generation) return;
      this.onStatus?.('connected');
      socket.send(JSON.stringify({ type: mode === 'create' ? 'create' : 'join', code, name }));
      this.pingTimer = setInterval(() => {
        if (socket.readyState === window.WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping', time: Date.now() }));
      }, 20000);
    });
    socket.addEventListener('message', (event) => {
      if (generation !== this.generation) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      this.handleMessage(message);
    });
    socket.addEventListener('error', () => {
      if (generation === this.generation) this.onError?.('CONNECTION_ERROR');
    });
    socket.addEventListener('close', () => {
      if (generation !== this.generation) return;
      clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (!this.intentionalClose) {
        this.playerId = null;
        this.onStatus?.('disconnected');
        this.onError?.('DISCONNECTED');
      }
    });
  }

  handleMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'joined') {
      this.playerId = message.id;
      this.roomCode = message.code;
      this.onStatus?.('joined');
    } else if (message.type === 'room') {
      this.room = message;
      this.roomCode = message.code;
      this.onRoom?.(message);
    } else if (message.type === 'snapshot') {
      this.snapshot = message;
      const own = message.players?.find((player) => player.id === this.playerId);
      if (own?.inputSeq) this.acknowledge(own.inputSeq);
      this.onSnapshot?.(message);
    } else if (message.type === 'error') {
      this.onError?.(message.message || 'SERVER_ERROR');
    } else if (message.type === 'pong') {
      this.onStatus?.('online');
    }
  }

  sendInput(input, force = false) {
    if (!this.connected) return;
    const now = performance.now();
    if (!force && now - this.lastInputSent < 1000 / INPUT_RATE) return;
    this.lastInputSent = now;
    const seq = ++this.sequence;
    this.pending.set(seq, { input, sentAt: now });
    // Bound memory if a server stops acknowledging input.
    for (const [oldSeq, value] of this.pending) {
      if (now - value.sentAt > 2500 || this.pending.size > 120) this.pending.delete(oldSeq);
    }
    this.socket.send(JSON.stringify({ type: 'input', seq, input }));
  }

  acknowledge(seq) {
    for (const oldSeq of this.pending.keys()) if (oldSeq <= seq) this.pending.delete(oldSeq);
  }

  pendingInputs() {
    return [...this.pending.entries()].sort((a, b) => a[0] - b[0]).map(([, value]) => value.input);
  }

  sendAction(action, value) {
    if (!this.connected) return;
    this.socket.send(JSON.stringify({ type: 'action', action, value }));
  }

  start() {
    if (!this.connected) return;
    this.socket.send(JSON.stringify({ type: 'start' }));
  }

  close() {
    this.intentionalClose = true;
    this.generation++;
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    const Socket = window.WebSocket;
    if (this.socket && Socket && this.socket.readyState < Socket.CLOSING) this.socket.close(1000, 'left room');
    this.socket = null;
    this.playerId = null;
    this.roomCode = null;
    this.room = null;
    this.snapshot = null;
    this.pending.clear();
    this.sequence = 0;
    this.lastInputSent = 0;
    this.onStatus?.('offline');
  }
}
