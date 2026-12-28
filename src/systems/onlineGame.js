import * as THREE from 'three';
import { OnlineManager } from './online.js';
import { normalizeRoom } from './onlineProtocol.js';
import { advanceMovement } from '../core/movement.js';
import { otherTeam } from '../core/teams.js';
import { RemoteAvatar } from '../entities/remoteAvatar.js';
import { WEAPONS } from '../entities/weaponDefs.js';

const STATUS_LABELS = {
  offline: 'OFFLINE / LOCAL SIM', connecting: 'CONNECTING…', connected: 'CONNECTED',
  joined: 'IN ROOM', online: 'ONLINE', disconnected: 'DISCONNECTED', error: 'CONNECTION ERROR',
};

/** Game-specific adapter; the transport and room simulation remain independent. */
export class OnlineGameController {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.matchEnded = false;
    this.hasLocalSnapshot = false;
    this.previousTrigger = false;
    this.avatars = new Map();
    this.lastSnapshot = null;
    this.status = 'offline';
    this.transport = new OnlineManager({
      onRoom: (room) => this.handleRoom(room),
      onSnapshot: (snapshot) => this.handleSnapshot(snapshot),
      onStatus: (status) => { this.status = status; this.updateUI(); },
      onError: (error) => this.handleError(error),
      onEvent: (event) => this.handleEvent(event),
    });
  }

  createRoom() { this.transport.connect({ mode: 'create', name: this.game.settings.get('callsign') }); }

  joinRoom(code) {
    const normalized = normalizeRoom(code);
    if (normalized.length < 4) { this.handleError('ENTER_A_VALID_ROOM_CODE'); return; }
    this.transport.connect({ mode: 'join', code: normalized, name: this.game.settings.get('callsign') });
  }

  start() {
    this.transport.start();
    // This is called from the Start button's user gesture, which gives the
    // browser its best chance to grant pointer lock before the first snapshot.
    this.game.input.requestLock();
  }

  leave() {
    this.transport.close();
    this.cleanupMatch();
    this.game.input.exitLock();
    this.game.input.releaseAll();
    document.querySelector('#pause')?.classList.add('hidden');
    document.querySelector('#results')?.classList.add('hidden');
    this.game.mode = 'menu';
    this.game.hud.show(false);
    this.game.menu.showMenu(true);
    this.game.menu.refreshProfile();
    this.game.spawnBots();
    this.updateUI();
  }

  handleError(error) {
    if (this.active && ['DISCONNECTED', 'CONNECTION_ERROR', 'WEBSOCKET_UNAVAILABLE'].includes(error)) {
      this.transport.close();
      this.returnToLobby();
    }
    const labels = {
      ROOM_NOT_FOUND: 'ROOM NOT FOUND', ROOM_FULL: 'ROOM IS FULL (8 PLAYERS MAX)',
      NEED_TWO_PLAYERS: 'WAITING FOR AT LEAST 2 PLAYERS', ALREADY_IN_ROOM: 'ALREADY IN A ROOM',
      MATCH_ALREADY_RUNNING: 'MATCH ALREADY IN PROGRESS',
      ENTER_A_VALID_ROOM_CODE: 'ENTER A VALID ROOM CODE', DISCONNECTED: 'DISCONNECTED FROM SERVER',
      CONNECTION_ERROR: 'WEBSOCKET CONNECTION ERROR', WEBSOCKET_UNAVAILABLE: 'WEBSOCKET UNAVAILABLE',
    };
    this.status = 'error';
    this.game.menu?.setOnlineStatus?.(labels[error] || String(error || 'SERVER ERROR').replaceAll('_', ' '));
    this.updateUI(labels[error] || String(error || 'SERVER ERROR').replaceAll('_', ' '));
    if (this.active) this.game.hud.centerMsg('CONNECTION PROBLEM', 'warn', 2, labels[error] || String(error));
  }

  handleRoom(room) {
    this.updateUI();
    if (room.state === 'lobby' && this.active) {
      this.returnToLobby();
      return;
    }
    if (room.state !== 'lobby' && !this.active) this.beginMatch();
  }

  returnToLobby() {
    this.cleanupMatch();
    this.game.input.exitLock();
    this.game.input.releaseAll();
    this.game.mode = 'menu';
    this.game.hud.show(false);
    this.game.menu.showMenu(true);
    this.game.menu.openPanel('online');
    this.updateUI();
  }

  beginMatch() {
    const game = this.game;
    this.active = true;
    this.matchEnded = false;
    this.hasLocalSnapshot = false;
    this.previousTrigger = false;
    game.onlineMode = true;
    game.mode = 'playing';
    game.audio.init();
    game.audio.startAmbience();
    game.weapons.setNetworked(true);
    for (const bot of game.bots.list) game.scene.remove(bot.group);
    game.bots.list.length = 0;
    game.nameplates?.occl?.clear();
    game.match.start();
    game.player.reset(game.spawns[0]);
    game.weapons.ammo = Object.fromEntries(Object.entries(WEAPONS).map(([id, def]) => [id, { mag: def.mag, reserve: def.reserve }]));
    game.weapons.reset(game.settings.get('primary'));
    game.weapons.setVisible(true);
    game.hud.show(true);
    game.hud.setMode(`ONLINE · ${this.transport.roomCode || ''}`);
    game.hud.setNetlabel(`ONLINE · ${this.transport.roomCode || 'ROOM'}`);
    game.hud.setRound(1);
    game.menu.hidePanels();
    game.menu.showMenu(false);
    document.querySelector('#pause')?.classList.add('hidden');
    document.querySelector('#results')?.classList.add('hidden');
    game.hud.hideScoreboard();
    game.input.enabled = true;
    game._hadLock = false;
    game.input.requestLock();
    game.syncTouchUI?.();
    game.hud.banner('ONLINE MULTIPLAYER', 'DEPLOY', 'server authoritative · 2–8 players', 2.5);
  }

  handleSnapshot(snapshot) {
    if (!snapshot.players) return;
    if (snapshot.state === 'lobby') {
      if (this.active) this.returnToLobby();
      return;
    }
    if (!this.active) this.beginMatch();
    if (!this.active) return;
    const restarting = this.lastSnapshot?.state === 'over' && snapshot.state === 'warmup';
    if (restarting) {
      this.hasLocalSnapshot = false;
      this.game.mode = 'playing';
      document.querySelector('#results')?.classList.add('hidden');
      this.game.hud.show(true);
      this.game.input.enabled = true;
      this.game.input.requestLock();
    }
    this.lastSnapshot = snapshot;
    this.game.pickups.setOnlineState(snapshot.pickups || []);
    const own = snapshot.players.find((player) => player.id === this.transport.playerId);
    if (own) this.applyLocalSnapshot(own, snapshot);
    this.syncRoster(snapshot.players);
    const match = this.game.match;
    match.state = snapshot.state;
    match.timeLeft = snapshot.timeLeft;
    match.scores = { ...snapshot.scores };
    for (const event of snapshot.events || []) this.handleEvent(event);
    this.game.hud.setScores(snapshot.scores.blue, snapshot.scores.red);
    this.game.hud.setTimer(snapshot.timeLeft);
    if (snapshot.state === 'over' && !this.matchEnded) this.finishMatch(own);
    if (snapshot.state !== 'over') this.matchEnded = false;
  }

  applyLocalSnapshot(own, snapshot) {
    const game = this.game;
    const player = game.player;
    const wasAlive = player.alive;
    const oldPosition = player.position.clone();
    player.team = own.team;
    player.health = own.health;
    player.armor = own.armor;
    player.alive = own.alive;
    player.spawnGrace = own.spawnGrace || 0;
    player.respawnTimer = own.respawnTimer || 0;
    player.lastHurtT = own.lastHurtT ?? player.lastHurtT;
    player.powers = { ...own.powers };
    player.stats.kills = own.kills;
    player.stats.deaths = own.deaths;
    player.stats.streak = own.streak;
    player.stats.bestStreak = own.bestStreak || 0;
    player.stats.headshots = own.headshots || 0;

    const match = game.match;
    match.playerKills = own.kills;
    match.playerDeaths = own.deaths;
    match.playerHeadshots = own.headshots || 0;
    match.playerStreak = own.streak;
    match.playerBestStreak = own.bestStreak || 0;

    const distance = oldPosition.distanceTo(new THREE.Vector3(own.x, own.y, own.z));
    const respawned = own.alive && !wasAlive;
    const shouldSnap = !this.hasLocalSnapshot || respawned || distance > 1.5 || !own.alive;
    if (shouldSnap) {
      player.position.set(own.x, own.y, own.z);
      player.velocity.set(own.vx || 0, own.vy || 0, own.vz || 0);
      player.grounded = Boolean(own.grounded);
      if (!this.hasLocalSnapshot || respawned) {
        player.yaw = own.yaw;
        player.pitch = own.pitch;
        player.deadT = 0;
        if (!this.hasLocalSnapshot || respawned) game.weapons.reset(own.weapon);
      }
      // Replay unacknowledged inputs after a correction. This is the rollback
      // part of client prediction; small errors are left smooth between snapshots.
      const yaw = player.yaw;
      const pitch = player.pitch;
      if (own.alive) {
        for (const input of this.transport.pendingInputs()) {
          player.yaw = input.yaw;
          player.pitch = input.pitch;
          advanceMovement(player, input, 1 / 30);
        }
      }
      player.yaw = yaw;
      player.pitch = pitch;
    }
    if (!own.alive && wasAlive) player.deadT = 0;
    this.hasLocalSnapshot = true;

    // Ammo and weapon state are authoritative snapshots, not client guesses.
    game.weapons.ammo = Object.fromEntries(Object.entries(own.ammo || {}).map(([id, ammo]) => [id, { ...ammo }]));
    game.weapons.current = own.weapon;
    game.weapons.pendingSwitch = null;
    game.weapons.switching = 0;
    game.weapons.reloading = Boolean(own.reloading);
    game.weapons.reloadDuration = WEAPONS[own.weapon]?.reloadTime || 1;
    game.weapons.reloadT = (own.reloadProgress || 0) * game.weapons.reloadDuration;
    game.weapons.charge = own.charge || 0;
    for (const [id, model] of Object.entries(game.weapons.models)) {
      model.visible = game.weapons.visible && id === own.weapon;
    }
    game.weapons.setTeam(own.team);
    game.hud.updateWeapon();
    // Keep the local match object useful to the existing pause/results UI.
    match.scores = { ...snapshot.scores };
  }

  syncRoster(players) {
    const seen = new Set();
    for (const player of players) {
      if (player.id === this.transport.playerId) continue;
      seen.add(player.id);
      let avatar = this.avatars.get(player.id);
      if (!avatar) {
        avatar = new RemoteAvatar({ id: player.id, name: player.name, team: player.team, scene: this.game.scene });
        this.avatars.set(player.id, avatar);
      }
      avatar.update(player, 0);
    }
    for (const [id, avatar] of this.avatars) {
      if (!seen.has(id)) { avatar.dispose(); this.avatars.delete(id); }
    }
    this.game.bots.list.length = 0;
    this.game.bots.list.push(...this.avatars.values());
  }

  handleEvent(event) {
    const game = this.game;
    const me = this.transport.playerId;
    if (event.type === 'shot' && event.player !== me) {
      const origin = new THREE.Vector3(...event.origin);
      const end = new THREE.Vector3(...event.end);
      const definition = WEAPONS[event.weapon];
      const tracer = definition?.tracer || 'orange';
      game.effects.tracer(origin, end, tracer, event.weapon === 'railgun' ? 0.14 : 0.08, 0.03);
      game.audio.shoot(definition?.sound || 'enemy', 0, event.origin[0], event.origin[2]);
    } else if (event.type === 'hit') {
      if (event.attacker === me && event.damage > 0) {
        game.hud.hitmarker(event.headshot ? 'head' : 'hit');
        game.audio.hit(event.headshot);
        if (event.killed) { game.audio.kill(); game.hud.killConfirm(); }
      }
      if (event.victim === me && event.point) {
        const point = new THREE.Vector3(...event.point);
        game.effects.blood(point, new THREE.Vector3(0, 0, 1));
        const attacker = this.lastSnapshot?.players.find((player) => player.id === event.attacker);
        if (attacker) {
          game.player.hurtDirection = Math.atan2(attacker.x - game.player.position.x, -(attacker.z - game.player.position.z));
          game.player.hurtFlash = 1;
          game.hud.addDamageDirection(game.player.hurtDirection);
        }
      }
    } else if (event.type === 'kill') {
      game.hud.killfeed(event.attackerName, event.victimName, event.team, otherTeam(event.team), event.headshot, event.weapon);
      if (event.attacker === me) game.hud.centerMsg('ELIMINATED', 'kill', 1.1, event.victimName);
      if (event.victim === me) game.hud.centerMsg('YOU WERE ELIMINATED', 'warn', 2.2, `killed by ${event.attackerName}`);
    } else if (event.type === 'matchStarted') {
      game.hud.banner('ONLINE MATCH', 'WARMUP', 'get ready · server is live', 2.5);
    } else if (event.type === 'matchLive') {
      game.hud.banner('ENGAGE', 'FIGHT', 'first to 30 · 6 minutes', 2.5);
    } else if (event.type === 'pickup' && event.player === me) {
      game.hud.powerup(event.kind);
    } else if (event.type === 'playerLeft') {
      this.updateUI();
    }
  }

  finishMatch(own) {
    this.matchEnded = true;
    const game = this.game;
    const team = own?.team || game.player.team;
    const result = game.match.scores[team] > game.match.scores[otherTeam(team)] ? 'win'
      : game.match.scores[team] < game.match.scores[otherTeam(team)] ? 'lose' : 'draw';
    game.endMatch(result);
  }

  selectWeapon(id) {
    if (!WEAPONS[id]) return;
    this.game.weapons.select(id);
    this.transport.sendAction('select', id);
  }

  reload() {
    this.game.weapons.reload();
    this.transport.sendAction('reload');
  }

  melee() {
    this.game.audio.whoosh();
    this.transport.sendAction('melee');
  }

  neutralInput() {
    const player = this.game.player;
    return { fwd: 0, strafe: 0, sprint: false, ads: false, yaw: player.yaw, pitch: player.pitch, weapon: this.game.weapons.current, firing: false };
  }

  update(dt) {
    if (!this.active) return;
    const game = this.game;
    const active = game.mode === 'playing' && (game.input.locked || Boolean(game.touch));
    const pState = game.player.update(dt, game.input, active, false);

    if (active && game.player.alive) {
      if (game.input.consume('Digit1')) this.selectWeapon('rifle');
      if (game.input.consume('Digit2')) this.selectWeapon('shotgun');
      if (game.input.consume('Digit3')) this.selectWeapon('railgun');
      if (game.input.consume('KeyR')) this.reload();
      if (game.input.consume('KeyQ')) this.melee();
      const wheel = game.input.takeWheel();
      if (wheel !== 0) {
        const slots = game.weapons.slots;
        const index = slots.indexOf(game.weapons.current);
        this.selectWeapon(slots[(index + (wheel > 0 ? 1 : -1) + slots.length) % slots.length]);
      }
    }
    const wantsAds = active && game.player.alive && (game.input.mouse.right || game.touchAim || (game.settings.get('toggleAim') && game._toggleAimOn));
    game.player.setAdsWant(wantsAds);
    const combatActive = active && this.lastSnapshot?.state === 'live';
    const trigger = combatActive && (game.input.mouse.left || game.touch?.fire) && game.player.alive;
    const state = {
      ...pState,
      canFire: pState.canFire && combatActive,
      canAim: pState.canAim && active,
      touchFire: Boolean(game.touch?.fire),
      prevTrigger: this.previousTrigger,
      shotsFired: 0,
    };
    this.previousTrigger = Boolean(trigger);
    game.weapons.update(dt, game.input, state);

    const touch = game.touch || { moveX: 0, moveY: 0 };
    const fwd = active ? (game.input.down('KeyW') ? 1 : 0) - (game.input.down('KeyS') ? 1 : 0) - touch.moveY : 0;
    const strafe = active ? (game.input.down('KeyD') ? 1 : 0) - (game.input.down('KeyA') ? 1 : 0) + touch.moveX : 0;
    this.transport.sendInput({
      fwd, strafe,
      sprint: active && (game.input.down('ShiftLeft') || Boolean(touch.sprint)),
      ads: wantsAds,
      yaw: game.player.yaw,
      pitch: game.player.pitch,
      weapon: game.weapons.current,
      firing: trigger,
    });

    if (this.lastSnapshot) {
      for (const player of this.lastSnapshot.players) {
        if (player.id === this.transport.playerId) continue;
        this.avatars.get(player.id)?.update(player, dt);
      }
    }

    // Online mode never runs local bot AI, pickups or Match timers. Those are
    // all represented by the authoritative snapshot.
    game.effects.cameraPos = game.camera.position;
    game.effects.update(dt);
    game.audio.setListener(game.player.position, game.player.yaw);
    game.hud.update(dt, {
      speedXZ: pState.speedXZ || 0,
      aiming: game.player.aim > 0.5,
      zoom: game.weapons.def.zoom * game.player.aim,
      hurtFrom: true,
      entities: game.getMinimapEntities(),
      spreadBase: game.weapons.def.spread * 900 * (game.player.aim > 0.5 ? 0.55 : 1),
    });
    game.nameplates.update(dt, game.time);
    game.hud.setScores(game.match.scores.blue, game.match.scores.red);
    game.hud.setTimer(game.match.timeLeft);

    if (game.input.down('Tab') && game.mode === 'playing' && this.lastSnapshot) {
      const rows = this.lastSnapshot.players.map((player) => ({
        name: player.name, team: player.team, kills: player.kills, deaths: player.deaths,
        streak: player.streak, me: player.id === this.transport.playerId,
        ping: player.id === this.transport.playerId ? 0 : 24 + (player.name.length * 7) % 45,
      })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      game.hud.showScoreboard(rows, game.match.timeLeft);
    } else game.hud.hideScoreboard();

    if (active && game.input.consume('Escape')) game.pause();
    game.renderer.render(game.scene, game.camera);
  }

  updateUI(message) {
    const room = this.transport.room;
    const status = message || STATUS_LABELS[this.status] || this.status;
    const statusEl = document.querySelector('#online-status');
    if (statusEl) statusEl.textContent = status;
    const codeEl = document.querySelector('#online-room-code');
    if (codeEl) codeEl.textContent = this.transport.roomCode || room?.code || '—';
    const start = document.querySelector('#online-start');
    if (start) start.disabled = !room?.canStart || room?.state !== 'lobby' || !this.transport.connected;
    const leave = document.querySelector('#online-leave');
    if (leave) leave.disabled = !this.transport.roomCode;
    const roster = document.querySelector('#online-players');
    if (!roster) return;
    roster.replaceChildren();
    for (const player of room?.players || []) {
      const row = document.createElement('div');
      row.className = `online-player ${player.team}`;
      const name = document.createElement('span');
      name.textContent = player.name;
      const team = document.createElement('b');
      team.textContent = player.team === 'blue' ? 'ALPHA' : 'VANGUARD';
      row.append(name, team);
      roster.appendChild(row);
    }
    if (!room?.players?.length) {
      const empty = document.createElement('p');
      empty.className = 'muted small';
      empty.textContent = 'CREATE A ROOM OR ENTER A CODE TO JOIN.';
      roster.appendChild(empty);
    }
  }

  cleanupMatch() {
    this.game.onlineMode = false;
    for (const avatar of this.avatars.values()) avatar.dispose();
    this.avatars.clear();
    this.game.bots.list.length = 0;
    this.game.pickups?.setOnlineState(null);
    this.game.weapons?.setNetworked(false);
    this.game.hud?.setNetlabel('OFFLINE / LOCAL SIM');
    this.active = false;
    this.hasLocalSnapshot = false;
    this.lastSnapshot = null;
    this.matchEnded = false;
  }
}
