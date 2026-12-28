import * as THREE from 'three';
import { SPAWNS, PICKUP_SPOTS, POWERUP_SPOTS } from './world.js';
import { advanceMovement, createMovementState } from '../src/core/movement.js';
import { raycastWorld } from '../src/core/physics.js';
import { rayAABB } from '../src/core/utils.js';
import { createPowerState, PLAYER_BALANCE } from '../src/systems/pickupConfig.js';
import { WEAPONS } from '../src/entities/weaponDefs.js';
import { ONLINE_MAX_PLAYERS, clampNumber, normalizeInput } from '../src/systems/onlineProtocol.js';

const EYE_HEIGHT = 1.62;
const MATCH_SECONDS = 360;
const SCORE_TARGET = 30;
const RESPAWN_SECONDS = 3.2;
const SPAWN_GRACE = 1.2;
const PICKUP_RADIUS = 1.35;

function freshAmmo() {
  return Object.fromEntries(Object.entries(WEAPONS).map(([id, def]) => [id, {
    mag: def.mag,
    reserve: def.reserve,
  }]));
}

function cleanName(value) {
  return String(value || 'VIPER').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) || 'VIPER';
}

function isWeapon(id) {
  return typeof id === 'string' && Object.hasOwn(WEAPONS, id);
}

function direction(yaw, pitch) {
  const cp = Math.cos(pitch);
  return new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp).normalize();
}

/**
 * One room's deterministic-ish game state. Networking is deliberately outside
 * this class so the simulation can be tested without opening sockets.
 */
export class RoomSimulation {
  constructor(code, { rng = Math.random } = {}) {
    this.code = code;
    this.rng = rng;
    this.players = new Map();
    this.state = 'lobby';
    this.time = 0;
    this.timeLeft = MATCH_SECONDS;
    this.scores = { blue: 0, red: 0 };
    this.scoreTarget = SCORE_TARGET;
    this.events = [];
    this.tick = 0;
    this.nextPlayerNumber = 1;
    this.pickups = new Map();
    this.resetPickups();
  }

  resetPickups() {
    this.pickups.clear();
    const add = (spot, index, power = false) => {
      this.pickups.set(`${power ? 'power' : 'item'}-${index}`, {
        id: `${power ? 'power' : 'item'}-${index}`,
        x: spot.pos[0], y: spot.pos[1], z: spot.pos[2], kind: spot.kind,
        active: true, respawn: 0, power,
      });
    };
    PICKUP_SPOTS.forEach((spot, i) => add(spot, i));
    POWERUP_SPOTS.forEach((spot, i) => add(spot, i, true));
  }

  addPlayer({ id, name = 'VIPER', team } = {}) {
    if (this.players.size >= ONLINE_MAX_PLAYERS) return { error: 'ROOM_FULL' };
    if (this.players.has(id)) return { error: 'ALREADY_JOINED' };
    const blue = [...this.players.values()].filter((p) => p.team === 'blue').length;
    const red = this.players.size - blue;
    const selectedTeam = team === 'blue' || team === 'red'
      ? team
      : (blue <= red ? 'blue' : 'red');
    const player = {
      id,
      name: cleanName(name),
      team: selectedTeam,
      ...createMovementState(),
      health: 100,
      armor: 0,
      alive: true,
      spawnGrace: SPAWN_GRACE,
      lastHurtT: 99,
      powers: createPowerState(),
      kills: 0,
      deaths: 0,
      streak: 0,
      bestStreak: 0,
      headshots: 0,
      weapon: 'rifle',
      pendingWeapon: null,
      ammo: freshAmmo(),
      cooldown: 0,
      reloading: false,
      reloadT: 0,
      reloadDuration: 0,
      switching: 0,
      charge: 0,
      triggerHeld: false,
      meleeCooldown: 0,
      respawnTimer: 0,
      input: normalizeInput(),
      previousInput: normalizeInput(),
      lastInputSeq: 0,
      joinedAt: Date.now(),
    };
    this.players.set(id, player);
    this.spawnPlayer(player);
    this.events.push({ type: 'playerJoined', player: this.publicPlayer(player) });
    return { player };
  }

  removePlayer(id) {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    this.events.push({ type: 'playerLeft', id, name: player.name });
    if (this.players.size < 2 && this.state !== 'lobby') {
      this.state = 'lobby';
      this.events.push({ type: 'matchPaused', reason: 'WAITING_FOR_PLAYERS' });
    }
  }

  spawnPlayer(player) {
    // Choose the spawn farthest from living opponents, with a little randomness
    // to avoid two players repeatedly selecting the same corner.
    let best = SPAWNS[0];
    let bestScore = -Infinity;
    for (const spawn of SPAWNS) {
      let nearest = 999;
      for (const other of this.players.values()) {
        if (other.id === player.id || !other.alive) continue;
        nearest = Math.min(nearest, Math.hypot(spawn.x - other.position.x, spawn.z - other.position.z));
      }
      const score = Math.min(nearest, 45) + this.rng() * 4;
      if (score > bestScore) { bestScore = score; best = spawn; }
    }
    const movement = createMovementState(best);
    player.position.copy(movement.position);
    player.velocity.set(0, 0, 0);
    player.yaw = best.ry;
    player.pitch = 0;
    player.grounded = true;
    player.aim = 0;
    player.health = 100;
    player.armor = 0;
    player.alive = true;
    player.spawnGrace = SPAWN_GRACE;
    player.lastHurtT = 99;
    player.powers = createPowerState();
    player.respawnTimer = 0;
    player.reloading = false;
    player.reloadT = 0;
    player.switching = 0;
    player.pendingWeapon = null;
    player.charge = 0;
    player.triggerHeld = false;
    player.cooldown = 0;
    player.meleeCooldown = 0;
    player.input = normalizeInput({ yaw: player.yaw, pitch: 0, weapon: player.weapon });
    player.previousInput = normalizeInput(player.input);
  }

  start() {
    if (this.players.size < 2) return { error: 'NEED_TWO_PLAYERS' };
    if (this.state === 'warmup' || this.state === 'live') return { error: 'MATCH_ALREADY_RUNNING' };
    this.state = 'warmup';
    this.time = 0;
    this.timeLeft = MATCH_SECONDS;
    this.scores = { blue: 0, red: 0 };
    this.resetPickups();
    this.events.length = 0;
    for (const player of this.players.values()) {
      player.kills = 0;
      player.deaths = 0;
      player.streak = 0;
      player.bestStreak = 0;
      player.headshots = 0;
      player.weapon = 'rifle';
      player.ammo = freshAmmo();
      this.spawnPlayer(player);
    }
    this.events.push({ type: 'matchStarted', state: this.state });
    return { ok: true };
  }

  setInput(id, value, seq = 0) {
    const player = this.players.get(id);
    if (!player) return false;
    // Inputs are ordered by sequence; a delayed packet must not move a player
    // backwards or reactivate a trigger after release.
    if (seq && seq <= player.lastInputSeq) return false;
    if (seq) player.lastInputSeq = seq;
    player.input = normalizeInput(value);
    return true;
  }

  action(id, action, value) {
    const player = this.players.get(id);
    if (!player || !player.alive || this.state !== 'live') return false;
    if (action === 'reload') this.startReload(player);
    if (action === 'melee') this.melee(player);
    if (action === 'select' && isWeapon(value)) this.selectWeapon(player, value);
    return true;
  }

  selectWeapon(player, id) {
    if (!isWeapon(id) || id === player.weapon || player.switching > 0) return;
    player.pendingWeapon = id;
    player.switching = 0.42;
    player.reloading = false;
    player.charge = 0;
  }

  startReload(player) {
    const def = WEAPONS[player.weapon];
    const ammo = player.ammo[player.weapon];
    if (!def || player.reloading || player.switching > 0 || ammo.mag >= def.mag || ammo.reserve <= 0) return;
    player.reloading = true;
    player.reloadT = 0;
    player.reloadDuration = def.reloadTime;
    player.charge = 0;
  }

  update(dt) {
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    this.tick++;
    if (this.state === 'lobby' || this.state === 'over' || step === 0) return;
    this.time += step;

    if (this.state === 'warmup' && this.time >= 3) {
      this.state = 'live';
      this.time = 0;
      this.events.push({ type: 'matchLive' });
    }

    if (this.state === 'live') {
      this.timeLeft = Math.max(0, this.timeLeft - step);
      for (const player of this.players.values()) this.updatePlayer(player, step);
      this.updatePickups(step);
      if (this.timeLeft <= 0) this.end('time');
      else if (this.scores.blue >= this.scoreTarget || this.scores.red >= this.scoreTarget) this.end('score');
    } else {
      // Let players look around and walk during warmup, but no damage is dealt.
      for (const player of this.players.values()) this.updatePlayer(player, step, false);
    }
  }

  updatePlayer(player, dt, combat = true) {
    player.spawnGrace = Math.max(0, player.spawnGrace - dt);
    player.cooldown = Math.max(0, player.cooldown - dt);
    player.meleeCooldown = Math.max(0, player.meleeCooldown - dt);
    player.lastHurtT += dt;
    for (const key of Object.keys(player.powers)) player.powers[key] = Math.max(0, player.powers[key] - dt);

    if (!player.alive) {
      player.respawnTimer -= dt;
      if (player.respawnTimer <= 0 && this.players.size >= 2) this.spawnPlayer(player);
      return;
    }

    const input = player.input;
    player.yaw = input.yaw;
    player.pitch = input.pitch;
    advanceMovement(player, input, dt);

    if (isWeapon(input.weapon) && input.weapon !== player.weapon && input.weapon !== player.pendingWeapon) {
      this.selectWeapon(player, input.weapon);
    }
    if (player.switching > 0) {
      player.switching = Math.max(0, player.switching - dt);
      if (player.switching === 0 && player.pendingWeapon) {
        player.weapon = player.pendingWeapon;
        player.pendingWeapon = null;
        player.charge = 0;
      }
    }

    if (player.reloading) {
      player.reloadT += dt;
      if (player.reloadT >= player.reloadDuration) {
        const def = WEAPONS[player.weapon];
        const ammo = player.ammo[player.weapon];
        const take = Math.min(def.mag - ammo.mag, ammo.reserve);
        ammo.mag += take;
        ammo.reserve -= take;
        player.reloading = false;
      }
    }

    if (combat && this.state === 'live') this.updateWeapon(player, dt);
    else player.triggerHeld = Boolean(input.firing);

    if (player.lastHurtT > 6 && player.health < 60) {
      player.health = Math.min(60, player.health + 6 * dt);
    }
  }

  updateWeapon(player, dt) {
    const input = player.input;
    const def = WEAPONS[player.weapon];
    const ammo = player.ammo[player.weapon];
    const canFire = player.alive && !player.reloading && player.switching <= 0 && !player.sprinting;
    const trigger = Boolean(input.firing);

    if (def.mode === 'CHARGE') {
      if (trigger && canFire) {
        player.charge = clampNumber(player.charge + dt * (player.aim > 0.5 ? 2.4 : 1.4), 0, 1);
      } else if (!trigger && player.triggerHeld && player.charge > 0.35 && canFire && player.cooldown <= 0) {
        this.fire(player, player.charge);
      }
      if (!trigger) player.charge = 0;
    } else if (trigger && canFire && player.cooldown <= 0 && (def.mode === 'AUTO' || !player.triggerHeld)) {
      this.fire(player, 1);
    }

    if (trigger && ammo.mag === 0 && !player.reloading && def.mode !== 'CHARGE') this.startReload(player);
    player.triggerHeld = trigger;
  }

  fire(player, charge = 1) {
    if (this.state !== 'live' || !player.alive || player.reloading || player.switching > 0 || player.cooldown > 0) return false;
    const def = WEAPONS[player.weapon];
    const ammo = player.ammo[player.weapon];
    if (!def || ammo.mag <= 0) return false;
    ammo.mag--;
    player.cooldown = 60 / def.rpm;
    const chargeMult = def.mode === 'CHARGE' ? Math.max(0.35, Math.min(1, charge)) : 1;
    const origin = new THREE.Vector3(player.position.x, player.position.y + EYE_HEIGHT, player.position.z);
    const forward = direction(player.yaw, player.pitch);
    const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const baseSpread = player.aim > 0.5 ? def.spread * 0.55 : def.spread;
    const moving = Math.hypot(player.velocity.x, player.velocity.z) > 1.5;
    const spread = baseSpread + (moving ? def.spreadMoving : 0) + (!player.grounded ? def.spreadAir : 0);
    const hits = [];
    let end = origin.clone().addScaledVector(forward, def.range);

    for (let pellet = 0; pellet < def.pellets; pellet++) {
      const sx = (this.rng() - 0.5) * 2 * spread;
      const sy = (this.rng() - 0.5) * 2 * spread;
      const dir = forward.clone().addScaledVector(right, sx).addScaledVector(up, sy).normalize();
      const worldHit = raycastWorld(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, def.range);
      const worldT = worldHit ? worldHit.t : def.range;
      const targets = this.traceTargets(player, origin, dir, worldT);
      if (!targets.length) {
        end = origin.clone().addScaledVector(dir, worldT);
        continue;
      }
      const limit = def.pierce ? Math.min(3, targets.length) : 1;
      let damageMult = 1;
      for (let i = 0; i < limit; i++) {
        const hit = targets[i];
        const falloff = def.id === 'shotgun' ? clampNumber(1 - hit.t / def.range, 0.25, 1) : 1;
        const damage = def.damage * damageMult * falloff * chargeMult * (hit.head ? def.headMult : 1);
        const result = this.damagePlayer(player, hit.player, damage, hit.head, hit.point, def.id);
        hits.push({ type: 'hit', attacker: player.id, victim: hit.player.id, damage: result.damage, headshot: hit.head, killed: result.killed, point: hit.point.toArray() });
        if (def.pierce) damageMult *= 0.7;
      }
      end = targets[0].point.clone();
    }

    if (hits.length) this.events.push(...hits);
    this.events.push({
      type: 'shot', player: player.id, weapon: player.weapon,
      origin: origin.toArray(), end: end.toArray(), charge: chargeMult,
    });
    return true;
  }

  traceTargets(shooter, origin, dir, maxDist) {
    const hits = [];
    for (const target of this.players.values()) {
      if (target.id === shooter.id || !target.alive || target.team === shooter.team) continue;
      const body = rayAABB(
        origin.x, origin.y, origin.z, dir.x, dir.y, dir.z,
        target.position.x - 0.43, target.position.y + 0.12, target.position.z - 0.43,
        target.position.x + 0.43, target.position.y + 1.38, target.position.z + 0.43,
      );
      const head = rayAABB(
        origin.x, origin.y, origin.z, dir.x, dir.y, dir.z,
        target.position.x - 0.24, target.position.y + 1.4, target.position.z - 0.24,
        target.position.x + 0.24, target.position.y + 1.86, target.position.z + 0.24,
      );
      let t = body;
      let isHead = false;
      if (head >= 0 && (body < 0 || head <= body + 0.12)) { t = head; isHead = true; }
      if (t >= 0 && t <= maxDist) {
        hits.push({ player: target, t, head: isHead, point: origin.clone().addScaledVector(dir, t) });
      }
    }
    hits.sort((a, b) => a.t - b.t);
    return hits;
  }

  damagePlayer(attacker, target, amount, headshot, point, weapon) {
    if (!target.alive || target.spawnGrace > 0 || target.powers.saqe > 0 || target.team === attacker.team) {
      return { damage: 0, killed: false };
    }
    let damage = amount;
    if (attacker.powers.amp > 0) damage *= PLAYER_BALANCE.ampDamageMultiplier;
    if (attacker.powers.titap > 0) damage *= PLAYER_BALANCE.titapDamageMultiplier;
    if (target.powers.shield > 0) damage *= 0.4;
    if (target.armor > 0) {
      const absorbed = Math.min(target.armor, damage * 0.65);
      target.armor -= absorbed;
      damage -= absorbed;
    }
    target.health = Math.max(0, target.health - damage);
    target.lastHurtT = 0;
    if (headshot) attacker.headshots++;
    let killed = false;
    if (target.health <= 0) {
      killed = true;
      target.alive = false;
      target.deaths++;
      target.streak = 0;
      target.respawnTimer = RESPAWN_SECONDS;
      target.velocity.set(0, 0, 0);
      attacker.kills++;
      attacker.streak++;
      attacker.bestStreak = Math.max(attacker.bestStreak, attacker.streak);
      this.scores[attacker.team]++;
      this.events.push({
        type: 'kill', attacker: attacker.id, victim: target.id,
        attackerName: attacker.name, victimName: target.name,
        team: attacker.team, headshot, weapon,
      });
    }
    return { damage, killed };
  }

  melee(player) {
    if (player.meleeCooldown > 0 || !player.alive || this.state !== 'live') return;
    player.meleeCooldown = 0.55;
    const origin = new THREE.Vector3(player.position.x, player.position.y + EYE_HEIGHT, player.position.z);
    const forward = direction(player.yaw, player.pitch);
    let hit = false;
    for (const target of this.players.values()) {
      if (target.id === player.id || !target.alive || target.team === player.team) continue;
      const to = new THREE.Vector3(target.position.x, target.position.y + 1, target.position.z).sub(origin);
      if (to.length() > 2.8 || to.normalize().dot(forward) < 0.6) continue;
      const result = this.damagePlayer(player, target, 65, false, target.position.clone(), 'melee');
      this.events.push({ type: 'hit', attacker: player.id, victim: target.id, damage: result.damage, headshot: false, killed: result.killed, point: target.position.toArray() });
      hit = true;
    }
    if (hit) this.events.push({ type: 'melee', player: player.id });
  }

  updatePickups(dt) {
    for (const pickup of this.pickups.values()) {
      if (!pickup.active) {
        pickup.respawn -= dt;
        if (pickup.respawn <= 0) pickup.active = true;
        continue;
      }
      for (const player of this.players.values()) {
        if (!player.alive || Math.abs(player.position.y - pickup.y) > 2.2) continue;
        if (Math.hypot(player.position.x - pickup.x, player.position.z - pickup.z) > PICKUP_RADIUS) continue;
        this.applyPickup(player, pickup);
        pickup.active = false;
        pickup.respawn = pickup.power ? 22 : 16;
        this.events.push({ type: 'pickup', player: player.id, pickup: pickup.id, kind: pickup.kind });
        break;
      }
    }
  }

  applyPickup(player, pickup) {
    if (pickup.kind === 'health') player.health = 100;
    else if (pickup.kind === 'armor') player.armor = Math.min(100, player.armor + 50);
    else if (pickup.kind in player.powers) player.powers[pickup.kind] = 30;
  }

  end(reason) {
    if (this.state === 'over') return;
    this.state = 'over';
    this.endReason = reason;
    this.events.push({ type: 'matchOver', reason, scores: { ...this.scores } });
  }

  publicPlayer(player) {
    return {
      id: player.id,
      name: player.name,
      team: player.team,
      x: player.position.x,
      y: player.position.y,
      z: player.position.z,
      vx: player.velocity.x,
      vy: player.velocity.y,
      vz: player.velocity.z,
      yaw: player.yaw,
      pitch: player.pitch,
      inputSeq: player.lastInputSeq,
      spawnGrace: player.spawnGrace,
      respawnTimer: player.respawnTimer,
      lastHurtT: player.lastHurtT,
      health: player.health,
      armor: player.armor,
      alive: player.alive,
      grounded: player.grounded,
      weapon: player.weapon,
      ammo: player.ammo,
      reloading: player.reloading,
      reloadProgress: player.reloading ? player.reloadT / player.reloadDuration : 0,
      charge: player.charge,
      kills: player.kills,
      deaths: player.deaths,
      streak: player.streak,
      bestStreak: player.bestStreak,
      headshots: player.headshots,
      powers: { ...player.powers },
    };
  }

  roomSnapshot() {
    return {
      type: 'room',
      code: this.code,
      state: this.state,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths,
      })),
      canStart: this.players.size >= 2,
      maxPlayers: ONLINE_MAX_PLAYERS,
    };
  }

  snapshot(events = []) {
    return {
      type: 'snapshot',
      tick: this.tick,
      state: this.state,
      time: this.time,
      timeLeft: this.timeLeft,
      scores: { ...this.scores },
      players: [...this.players.values()].map((p) => this.publicPlayer(p)),
      pickups: [...this.pickups.values()].filter((p) => !p.active).map((p) => p.id),
      events,
    };
  }

  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }
}

