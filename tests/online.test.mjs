import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { RoomSimulation } from '../server/simulation.js';
import { GameServer } from '../server/gameServer.js';
import { ARENA_DATA } from '../src/world/arenaData.js';
import { normalizeRoom, sanitizeCallsign } from '../src/systems/onlineProtocol.js';

function makeRoom() {
  const room = new RoomSimulation('TEST1', { rng: () => 0.5 });
  room.addPlayer({ id: 'a', name: 'alice' });
  room.addPlayer({ id: 'b', name: 'bob' });
  room.start();
  room.state = 'live';
  room.time = 0;
  return room;
}

function neutral(yaw = 0) {
  return { fwd: 0, strafe: 0, sprint: false, ads: false, yaw, pitch: 0, weapon: 'rifle', firing: false };
}

test('shared arena data is server-safe and complete', () => {
  assert.equal(ARENA_DATA.colliders.length, 154);
  assert.equal(ARENA_DATA.spawns.length, 16);
  assert.equal(ARENA_DATA.pickups.length, 16);
  assert.equal(ARENA_DATA.powers.length, 8);
  assert.equal(normalizeRoom(' k7-m2q '), 'K7M2Q');
  assert.equal(sanitizeCallsign('bad name!'), 'BADNAME');
});

test('rooms enforce two-player start and eight-player capacity', () => {
  const room = new RoomSimulation('CAPACITY');
  assert.equal(room.start().error, 'NEED_TWO_PLAYERS');
  for (let i = 0; i < 8; i++) assert.equal(room.addPlayer({ id: `p${i}`, name: `P${i}` }).error, undefined);
  assert.equal(room.addPlayer({ id: 'overflow' }).error, 'ROOM_FULL');
  assert.equal(room.players.size, 8);
  assert.equal([...room.players.values()].filter((p) => p.team === 'blue').length, 4);
});

test('input sequence is ordered and movement is simulated on the server', () => {
  const room = makeRoom();
  const player = room.players.get('a');
  const start = player.position.clone();
  assert.equal(room.setInput('a', { ...neutral(), fwd: 1 }, 4), true);
  assert.equal(room.setInput('a', { ...neutral(), fwd: -1 }, 3), false);
  for (let i = 0; i < 15; i++) room.update(1 / 30);
  assert.ok(player.position.distanceTo(start) > 0.5);
  assert.equal(player.lastInputSeq, 4);
});

test('authoritative hitscan consumes ammo, damages and scores kills', () => {
  const room = makeRoom();
  const shooter = room.players.get('a');
  const target = room.players.get('b');
  shooter.position.set(0, 0, 38);
  target.position.set(0, 0, 28);
  shooter.spawnGrace = 0;
  target.spawnGrace = 0;
  shooter.velocity.set(0, 0, 0);
  target.velocity.set(0, 0, 0);
  room.setInput('a', { ...neutral(0), firing: true }, 1);
  room.setInput('b', neutral(0), 1);
  for (let i = 0; i < 90; i++) room.update(1 / 30);
  assert.ok(shooter.kills >= 1);
  assert.equal(room.scores.blue, 1);
  assert.equal(target.deaths, 1);
  assert.ok(shooter.ammo.rifle.mag < 30 || shooter.ammo.rifle.reserve < 240);
  assert.ok(room.events.some((event) => event.type === 'kill'));
  assert.ok(room.events.some((event) => event.type === 'hit' && event.damage > 0));
});

test('teammates cannot damage each other', () => {
  const room = makeRoom();
  const shooter = room.players.get('a');
  const target = room.players.get('b');
  target.team = shooter.team;
  shooter.position.set(0, 0, 38);
  target.position.set(0, 0, 28);
  shooter.spawnGrace = 0;
  target.spawnGrace = 0;
  room.setInput('a', { ...neutral(0), firing: true }, 1);
  room.setInput('b', neutral(0), 1);
  for (let i = 0; i < 20; i++) room.update(1 / 30);
  assert.equal(target.health, 100);
  assert.equal(shooter.kills, 0);
});

class TestClient {
  constructor(port) {
    this.messages = [];
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.socket.on('message', (data) => this.messages.push(JSON.parse(data.toString())));
  }
  async open() { await new Promise((resolve, reject) => { this.socket.once('open', resolve); this.socket.once('error', reject); }); }
  send(message) { this.socket.send(JSON.stringify(message)); }
  async wait(type, predicate = () => true, timeout = 4000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const index = this.messages.findIndex((message) => message.type === type && predicate(message));
      if (index >= 0) return this.messages.splice(index, 1)[0];
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    throw new Error(`Timed out waiting for ${type}`);
  }
  close() { this.socket.close(); }
}

test('WebSocket create/join/start and snapshots work end to end', async () => {
  const server = http.createServer();
  const game = new GameServer(server, { tickRate: 30, snapshotRate: 20 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const a = new TestClient(port);
  const b = new TestClient(port);
  try {
    await a.open(); await b.open();
    a.send({ type: 'create', name: 'alice' });
    const joined = await a.wait('joined');
    b.send({ type: 'join', code: joined.code, name: 'bob' });
    await b.wait('joined');
    await a.wait('room', (message) => message.players.length === 2);
    a.send({ type: 'start' });
    await a.wait('snapshot', (message) => message.state === 'warmup');
    const live = await a.wait('snapshot', (message) => message.state === 'live');
    assert.equal(live.players.length, 2);
    const own = live.players.find((player) => player.id === joined.id);
    a.send({ type: 'input', seq: 1, input: { ...neutral(own.yaw), fwd: 1 } });
    const moved = await a.wait('snapshot', (message) => message.players.find((player) => player.id === joined.id)?.inputSeq >= 1);
    assert.ok(moved.players.find((player) => player.id === joined.id).inputSeq >= 1);
  } finally {
    a.close(); b.close(); game.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
