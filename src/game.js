/* DUSK PROTOCOL — Game orchestrator: renderer, loop, bots, match wiring, save data */
import * as THREE from 'three';
import { Settings, normalizeBotCount } from './core/settings.js';
import { botTeamTargets, normalizeTeam } from './core/teams.js';
import { Input } from './core/input.js';
import { AudioEngine } from './core/audio.js';
import { HUD } from './ui/hud.js';
import { Menu } from './ui/menu.js';
import { Nameplates } from './systems/nameplates.js';
import { buildArena, SPAWNS, MINIMAP_RECTS } from './world/arena.js';
import { createPowerState, POWER_DURATION } from './systems/pickupConfig.js';
import { Effects } from './systems/effects.js';
import { PickupSystem } from './systems/pickups.js';
import { Match, TEAMS } from './systems/match.js';
import { Player } from './entities/player.js';
import { WeaponSystem, WEAPONS } from './entities/weapons.js';
import { Bot } from './entities/bot.js';
import { clamp, damp, formatTime } from './core/utils.js';
import { OnlineGameController } from './systems/onlineGame.js';

export class Game {
  constructor() {
    this.THREE = THREE;
    this.settings = new Settings();
    this.canvas = document.querySelector('#scene');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.shadowTick = 0;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070a0e);
    // Metal without an environment map renders pure black. Build a tiny
    // procedural "studio" env (a few emissive quads) instead of pulling in
    // RoomEnvironment, which adds ~200 kB to the bundle for the same result.
    {
      const envScene = new THREE.Scene();
      const addPanel = (hex, intensity, pos, size) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(size, size),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(intensity), side: THREE.DoubleSide })
        );
        m.position.set(...pos);
        m.lookAt(0, 0, 0);
        envScene.add(m);
      };
      addPanel(0xcfe0ff, 1.5, [0, 10, 0], 14);        // cool overhead
      addPanel(0xffb070, 1.2, [0, -6, 0], 10);        // warm floor bounce
      addPanel(0xfff0dd, 2.2, [10, 3, 6], 6);         // key highlight
      addPanel(0x7fb2ff, 0.9, [-10, 3, -6], 8);       // cool fill
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(envScene, 0.06).texture;
      this.scene.environmentIntensity = 0.22;
      envScene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      pmrem.dispose();
    }
    this.camera = new THREE.PerspectiveCamera(this.settings.get('fov'), innerWidth / innerHeight, 0.03, 300);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.clock = new THREE.Clock();
    this.time = 0;
    this.running = false;
    this.mode = 'menu'; // menu | playing | paused | results
    this.dtClamp = 0.05;
    this.frame = 0;
    this.fps = 60;

    this.input = new Input(this.canvas);
    this.audio = new AudioEngine(this.settings);

    // build arena
    const arenaData = buildArena(this.scene);
    this.arena = arenaData;
    this.minimapRects = MINIMAP_RECTS;
    this.spawns = SPAWNS;

    this.effects = new Effects(this.scene);

    // player
    this.player = new Player({ camera: this.camera, input: this.input, effects: this.effects, audio: this.audio, settings: this.settings });
    this.player.isPlayer = true;
    this.player.reset(this.spawns[6]);

    this.bots = {
      list: [],
      findPickupFor: (bot) => {
        const target = this.pickups?.findNearest(bot.position, 34);
        return target ? target.pos : null;
      },
      onBotKilled: (bot, attacker, headshot) => {
        bot.kills = bot.kills || 0;
        bot.deaths = (bot.deaths || 0) + 1;
        bot.streak = 0;
        if (attacker === this.player || attacker?.isPlayer) {
          this.match.registerPlayerKill(bot, headshot);
          this.audio.kill();
          this.hud.killConfirm();
          // streak rewards
          if (this.match.playerStreak === 3) this.hud.reward('ON A STREAK · RELOAD SPEED UP');
          if (this.match.playerStreak === 5) { this.hud.reward('KILLING SPREE · AMMO RESTOCK'); this.weapons.addAmmo('rifle', 90); this.weapons.addAmmo('shotgun', 16); this.weapons.addAmmo('railgun', 6); }
          if (this.match.playerStreak === 7) { this.hud.reward('DOMINATING · AEGIS GRANTED'); this.player.powers.shield = POWER_DURATION.shield; }
          if (this.match.playerStreak === 10) { this.hud.reward('IMMORTAL · FULL RESTORE'); this.player.health = 100; this.player.armor = 100; }
        } else {
          attacker.kills = (attacker.kills || 0) + 1;
          attacker.streak = (attacker.streak || 0) + 1;
          this.match.registerBotKill(attacker, bot, headshot);
        }
      },
    };

    this.hud = new HUD({ settings: this.settings, player: this.player });
    this.nameplates = new Nameplates({ hudRoot: document.querySelector('#hud'), camera: this.camera, bots: this.bots, player: this.player });
    this.weapons = new WeaponSystem({
      camera: this.camera, scene: this.scene, effects: this.effects, audio: this.audio,
      player: this.player, hud: this.hud, bots: this.bots, arena: this.arena,
    });
    this.weapons.build();
    this.weapons.setVisible(false);
    this.hud.weaponSystem = this.weapons;
    this.hud.updateWeapon();

    this.pickups = new PickupSystem({ scene: this.scene, player: this.player, bots: this.bots, audio: this.audio, effects: this.effects, hud: this.hud });

    this.match = new Match({ audio: this.audio, hud: this.hud, effects: this.effects, settings: this.settings, player: this.player });
    this.match.onEnd = (result) => this.endMatch(result);

    // spawn bots
    this.spawnBots();
    this.settings.onChange((key, value) => {
      if (this.onlineMode && ['difficulty', 'team', 'botCount'].includes(key)) return;
      if (key === 'difficulty') this.applyDifficulty();
      if (key === 'team') this.applyTeam(value);
      if (key === 'botCount') this.applyBotCount();
      if (key === 'difficulty' || key === 'team' || key === 'botCount') this.menu?.syncInputs();
    });

    // menu / UI
    this.menu = new Menu({ game: this });
    this.menu.init();
    this.onlineMode = false;
    this.onlineController = new OnlineGameController(this);
    this.onlineController.updateUI();

    this.input.onLockChange = (locked) => this.onPointerLock(locked);
    this.bindUi();

    this.lastScoreUpdate = -1;
    this._lastScoreboardT = 0;
    this.adaptive = { enabled: true, scale: 1, timer: 0, samples: 0, sum: 0 };
    this.fpsRaw = 60;

    addEventListener('resize', () => this.onResize());
    this.onResize();

    this.clock.start();
    this.renderer.setAnimationLoop(() => this.tick());

    // pre-render one frame of the menu backdrop
    this.updateCameraMenu(0);
  }

  makeBot(id, team, skill) {
    const bot = new Bot({
      id, team, skill, scene: this.scene, arena: this.arena, effects: this.effects,
      audio: this.audio, bots: this.bots, player: this.player, settings: this.settings,
    });
    bot.setDifficulty(this.settings.get('difficulty'));
    bot.kills = 0; bot.deaths = 0; bot.streak = 0;
    return bot;
  }

  spawnBots() {
    for (const b of this.bots.list) this.scene.remove(b.group);
    this.bots.list.length = 0;
    this.nameplates?.occl?.clear();
    const total = normalizeBotCount(this.settings.get('botCount'));
    const targets = botTeamTargets(total, this.player.team);
    for (let i = 0; i < total; i++) {
      const team = i < targets.blue ? 'blue' : 'red';
      const skill = clamp(0.32 + (i % 4) * 0.16 + Math.random() * 0.08, 0.3, 0.92);
      const bot = this.makeBot(i, team, skill);
      bot.spawn(this.spawns);
      this.bots.list.push(bot);
    }
  }

  applyBotCount() {
    const total = normalizeBotCount(this.settings.get('botCount'));
    const targets = botTeamTargets(total, this.player.team);
    const targetBlue = targets.blue;
    const targetRed = targets.red;

    // Remove from the team that is above its share, preserving the other
    // bots' scores and positions when the roster changes mid-match.
    while (this.bots.list.length > total) {
      const blueCount = this.bots.list.filter((bot) => bot.team === 'blue').length;
      const redCount = this.bots.list.length - blueCount;
      let index = this.bots.list.length - 1;
      if (blueCount > targetBlue) {
        for (let i = this.bots.list.length - 1; i >= 0; i--) {
          if (this.bots.list[i].team === 'blue') { index = i; break; }
        }
      } else if (redCount > targetRed) {
        for (let i = this.bots.list.length - 1; i >= 0; i--) {
          if (this.bots.list[i].team === 'red') { index = i; break; }
        }
      }
      const [removed] = this.bots.list.splice(index, 1);
      removed.dead = true;
      removed.group.visible = false;
      this.scene.remove(removed.group);
      this.nameplates?.occl?.delete(removed.id);
      for (const bot of this.bots.list) {
        if (bot.target === removed || bot.enemyBot === removed) {
          bot.target = null;
          bot.enemyBot = null;
          bot.state = 'roam';
          bot.spotT = 0;
        }
      }
    }

    while (this.bots.list.length < total) {
      const blueCount = this.bots.list.filter((bot) => bot.team === 'blue').length;
      const redCount = this.bots.list.length - blueCount;
      let team;
      if (blueCount < targetBlue) team = 'blue';
      else if (redCount < targetRed) team = 'red';
      else team = blueCount <= redCount ? 'blue' : 'red';

      let id = 0;
      while (this.bots.list.some((bot) => bot.id === id)) id++;
      const skill = clamp(0.32 + (id % 4) * 0.16 + Math.random() * 0.08, 0.3, 0.92);
      const bot = this.makeBot(id, team, skill);
      bot.spawn(this.spawns);
      this.bots.list.push(bot);
    }
  }

  bindUi() {
    // Async online room transitions can happen after the original click gesture.
    // Let a click on the game canvas reclaim pointer lock without reloading.
    this.canvas.addEventListener('click', () => {
      if (this.mode === 'playing' && !this.input.locked && !this.touch) this.input.requestLock();
    });

    // player damage direction hooks
    const origHurt = this.player.hurt.bind(this.player);
    this.player.hurt = (amount, fromPos, name, attacker) => {
      const dead = origHurt(amount, fromPos, name, attacker);
      // Spawn protection, teammates and Saqe invulnerability must not produce
      // a damage direction or a hit flash.
      if (fromPos && this.player._damageApplied) this.hud.addDamageDirection(this.player.hurtDirection);
      if (dead) {
        this.match.registerPlayerDeath(name, attacker);
        this.player.respawnTimer = 3.2;
        this.hud.centerMsg('YOU WERE ELIMINATED', 'warn', 2.4, `killed by ${name || 'VANGUARD'}`);
      }
      return dead;
    };
  }

  /* ---------------------------------- flow ---------------------------------- */
  applyDifficulty() {
    const level = this.settings.get('difficulty');
    for (const bot of this.bots?.list || []) bot.setDifficulty(level);
  }

  applyTeam(team) {
    this.player.team = normalizeTeam(team);
    this.weapons?.setTeam(this.player.team);
  }

  startMatch(weaponId) {
    if (!this.onlineMode && this.onlineController?.transport.roomCode) this.onlineController.leave();
    if (this.onlineMode) {
      document.querySelector('#results')?.classList.add('hidden');
      document.querySelector('#pause')?.classList.add('hidden');
      this.mode = 'playing';
      this.onlineController.matchEnded = false;
      this.onlineController.transport.start();
      this.input.enabled = true;
      this.input.requestLock();
      return;
    }
    this.audio.init();
    this.audio.startAmbience();
    this.applyTeam(this.settings.get('team'));
    const requestedWeapon = weaponId || this.settings.get('primary');
    const primary = WEAPONS[requestedWeapon] ? requestedWeapon : 'rifle';
    this.settings.set('primary', primary);
    this.mode = 'playing';
    this.syncTouchUI?.();
    this.hud.show(true);
    this.hud.setMode('TIMED DEATHMATCH');
    this.hud.setNetlabel('OFFLINE / LOCAL SIM');
    this.hud.setRound(1);
    this.player.reset(this.bestSpawn());
    this.player.powers = createPowerState();
    this.weapons.ammo = {};
    for (const id of this.weapons.slots) this.weapons.ammo[id] = { mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve };
    // Restore the selected model, its hands, and the viewmodel pose together.
    // Resetting only `current` leaves a hidden model or an old reload/switch
    // pose in place when REDEPLOY reuses the same WeaponSystem instance.
    this.weapons.reset(primary);
    this.hud.updateWeapon();

    this.match.start();
    this.spawnBots();
    this.frame = 0;
    this.time = 0;
    this.input.enabled = true;
    this._hadLock = false;
    this.input.requestLock();

    this.menu.hidePanels();
    this.menu.showMenu(false);
    document.querySelector('#pause').classList.add('hidden');
    document.querySelector('#results').classList.add('hidden');
    this.hud.hideScoreboard();
    const botCount = this.bots.list.length;
    this.hud.banner('SECTOR 07 — FOUNDRY', 'DEPLOY', `${botCount} ${botCount === 1 ? 'hostile' : 'hostiles'} · first to 30 kills`, 3.0);
  }

  onPointerLock(locked) {
    if (locked) { this._hadLock = true; return; }
    // only auto-pause when we had a lock and lost it (Esc / alt-tab)
    if (!locked && this.mode === 'playing' && this._hadLock) {
      this._hadLock = false;
      this.pause();
    }
  }

  pause() {
    if (this.mode !== 'playing') return;
    if (this.onlineMode) this.onlineController.transport.sendInput(this.onlineController.neutralInput(), true);
    this.mode = 'paused';
    this.syncTouchUI?.();
    this._hadLock = false;
    this.input.exitLock();
    this.input.releaseAll();
    const el = document.querySelector('#pause');
    el.classList.remove('hidden');
    const m = this.match;
    document.querySelector('#pause-stats').innerHTML = `
      <div>KILLS<b>${m.playerKills}</b></div>
      <div>DEATHS<b>${m.playerDeaths}</b></div>
      <div>ALPHA<b>${m.scores.blue}</b></div>
      <div>VANGUARD<b>${m.scores.red}</b></div>
      <div>TIME<b>${formatTime(m.timeLeft)}</b></div>`;
  }

  resume() {
    if (this.mode !== 'paused') return;
    this.mode = 'playing';
    this.syncTouchUI?.();
    document.querySelector('#pause').classList.add('hidden');
    document.querySelectorAll('.panel-page').forEach((p) => p.parentElement.classList.add('hidden'));
    this.menu.overlay.classList.add('hidden');
    this.input.requestLock();
  }

  abandon() {
    if (this.onlineMode) { this.onlineController.leave(); return; }
    this.mode = 'menu';
    this.syncTouchUI?.();
    this.input.enabled = false;
    this.input.exitLock();
    this.hud.show(false);
    document.querySelector('#pause').classList.add('hidden');
    this.menu.showMenu(true);
    this.menu.refreshProfile();
  }

  endMatch(result) {
    this.mode = 'results';
    this.syncTouchUI?.();
    this.input.exitLock();
    this.input.releaseAll();
    const m = this.match;
    const isWin = result === 'win';
    const xp = this.settings.addMatchResult({
      kills: m.playerKills, deaths: m.playerDeaths, headshots: m.playerHeadshots,
      streak: m.playerBestStreak, won: isWin,
    });
    const el = document.querySelector('#results');
    el.classList.remove('hidden');
    document.querySelector('#res-title').textContent = isWin ? 'VICTORY' : result === 'draw' ? 'DRAW' : 'DEFEAT';
    document.querySelector('#res-title').className = `res-title ${isWin ? 'win' : result === 'draw' ? 'draw' : 'lose'}`;
    document.querySelector('#res-kicker').textContent = isWin ? 'OPERATION SUCCESS' : 'OPERATION CLOSED';
    document.querySelector('#res-sub').textContent = `${TEAMS.blue.name} ${m.scores.blue} — ${m.scores.red} ${TEAMS.red.name}`;
    const kd = m.playerDeaths ? (m.playerKills / m.playerDeaths) : m.playerKills;
    const hsPct = m.playerKills ? Math.round((m.playerHeadshots / m.playerKills) * 100) : 0;
    document.querySelector('#res-kills').textContent = m.playerKills;
    document.querySelector('#res-deaths').textContent = m.playerDeaths;
    document.querySelector('#res-kd').textContent = kd.toFixed(2);
    document.querySelector('#res-hs').textContent = `${hsPct}%`;
    document.querySelector('#res-streak').textContent = m.playerBestStreak;
    document.querySelector('#res-xp').textContent = `+${xp}`;
    const rank = this.settings.rank();
    document.querySelector('#res-xpfill').style.width = '0%';
    document.querySelector('#res-xptext').textContent = `${rank.xp} / ${rank.next} XP · LVL ${rank.level} ${rank.name}`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelector('#res-xpfill').style.width = `${Math.round(rank.progress * 100)}%`;
    }));
    this.menu.refreshProfile();
    this.playEndStinger(isWin);
  }

  playEndStinger(win) {
    // simple victory/defeat motif
    if (!this.audio.ready) return;
    const notes = win ? [523, 659, 784, 1046] : [392, 349, 311, 262];
    notes.forEach((f, i) => {
      setTimeout(() => this.audio._tone({ freq: f, dur: win ? 0.35 : 0.5, type: 'triangle', gain: 0.1 }), i * 180);
    });
  }

  /* ---------------------------------- loop ---------------------------------- */
  tick() {
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, this.dtClamp);
    this.frame++;
    this.fpsRaw = 1 / Math.max(0.0001, raw);
    this.fps = damp(this.fps, this.fpsRaw, 4, dt);
    if (this.fps > 240) this.fps = 240;
    this._adaptiveCheck(raw);

    if (this.mode === 'playing' || this.mode === 'results') {
      this.time += dt;
      if (this.onlineMode) this.onlineController.update(dt);
      else this.updatePlaying(dt);
    } else if (this.mode === 'paused') {
      this.renderer.render(this.scene, this.camera);
    } else {
      if (this.weapons) this.weapons.setVisible(false);
      this.updateCameraMenu(dt);
      this.renderer.render(this.scene, this.camera);
    }
    // shadow map refresh at 20 Hz (static-heavy scene → massive savings)
    this.shadowTick = (this.shadowTick + 1) % 3;
    if (this.shadowTick === 0) this.renderer.shadowMap.needsUpdate = true;
    this.input.endFrame();
    this._updateDebug(raw);
  }

  _adaptiveCheck(raw) {
    const a = this.adaptive;
    if (!a.enabled || this.mode === 'menu') return;
    a.timer += raw;
    if (a.timer < 1.6) return;
    a.timer = 0;
    const maxScale = Math.min(devicePixelRatio, 1.5);
    const minScale = 0.55;
    if (this.fps < 45 && a.scale > minScale) {
      a.scale = Math.max(minScale, a.scale - 0.12);
      this.renderer.setPixelRatio(Math.min(maxScale, a.scale));
      this.applyQuality(this.settings.get('quality'), true);
    } else if (this.fps > 58 && a.scale < maxScale) {
      a.scale = Math.min(maxScale, a.scale + 0.06);
      this.renderer.setPixelRatio(a.scale);
    }
  }

  _updateDebug(raw) {
    if (!this.debugEl) this.debugEl = document.querySelector('#debug');
    if (this.debugEl && this.debugEl.style.display !== 'none') {
      this.debugEl.textContent = `fps ${Math.round(1 / Math.max(raw, 1e-4))}\ndraw ${this.renderer.info.render.calls}\ntris ${this.renderer.info.render.triangles}`;
    }
  }

  updateCameraMenu(dt) {
    // cinematic slow crane shot across the arena
    const t = performance.now() * 0.00005;
    const r = 27 + Math.sin(t * 0.9) * 5;
    this.camera.position.set(Math.cos(t) * r, 9.5 + Math.sin(t * 1.3) * 2.4, Math.sin(t) * r);
    this.camera.lookAt(Math.cos(t + 2.2) * 4, 4.6 + Math.sin(t * 0.8) * 1.2, Math.sin(t + 2.2) * 4);
    this.camera.rotation.z = Math.sin(t * 0.6) * 0.012;
    if (dt > 0) {
      // animate powerup icons & bots idly for a live backdrop
      for (const p of this.pickups?.powerups || []) p.icon.rotation.y += dt * 0.6;
    }
  }

  updatePlaying(dt) {
    const active = this.input.locked && this.mode === 'playing';
    const paused = this.mode === 'paused';

    // ---- player ----
    const pState = this.player.update(dt, this.input, active, paused);

    // ---- weapon control ----
    if (active && this.player.alive) {
      if (this.input.consume('Digit1')) this.weapons.select('rifle');
      if (this.input.consume('Digit2')) this.weapons.select('shotgun');
      if (this.input.consume('Digit3')) this.weapons.select('railgun');
      if (this.input.consume('KeyR')) this.weapons.reload();
      if (this.input.consume('KeyQ')) { this.weapons.melee(this.bots); }
      const wheel = this.input.takeWheel();
      if (wheel !== 0) {
        const idx = this.weapons.slots.indexOf(this.weapons.current);
        const next = (idx + (wheel > 0 ? 1 : -1) + this.weapons.slots.length) % this.weapons.slots.length;
        this.weapons.select(this.weapons.slots[next]);
      }
    }
    this.player.setAdsWant(active && this.player.alive && (this.input.mouse.right || (this.settings.get('toggleAim') && this._toggleAimOn)));

    const state = {
      ...pState,
      canFire: pState.canFire && active,
      canAim: pState.canAim && active,
      touchFire: this.touch?.fire,
      shotsFired: 0,
    };
    this.weapons.update(dt, this.input, state);

    // ---- bots ----
    if (this.mode === 'playing') {
      for (const bot of this.bots.list) bot.update(dt, this.bots.list);
      this.pickups.update(dt);
      this.match.update(dt);
    }

    // ---- respawn player ----
    if (!this.player.alive) {
      this.player.respawnTimer -= dt;
      if (this.player.respawnTimer <= 0) {
        const spawn = this.bestSpawn();
        this.player.reset(spawn);
        // The death camera can leave the viewmodel in a reload/switch pose.
        // Restore the active weapon and hands before control returns.
        this.weapons.reset(this.weapons.current);
        this.hud.updateWeapon();
        this.player.spawnGrace = 1.4;
        this.hud.centerMsg('REDEPLOYED', 'info', 1.2, '');
      }
    }

    // ---- effects ----
    this.effects.cameraPos = this.camera.position;
    this.effects.update(dt);
    this.audio.setListener(this.player.position, this.player.yaw);

    // ---- HUD ----
    this.hud.update(dt, {
      speedXZ: pState.speedXZ || 0,
      aiming: this.player.aim > 0.5,
      zoom: this.weapons.def.zoom * this.player.aim,
      hurtFrom: true,
      entities: this.getMinimapEntities(),
      spreadBase: this.weapons.def.spread * 900 * (this.player.ads > 0.5 ? 0.55 : 1),
    });

    const m = this.match;
    this.nameplates.update(dt, this.time);
    this.hud.setScores(m.scores.blue, m.scores.red);
    this.hud.setTimer(m.timeLeft);

    // scoreboard hold TAB
    if (this.input.down('Tab') && this.mode === 'playing') {
      this.hud.showScoreboard(this.match.scoreboardData(this.settings.get('callsign'), this.bots.list.filter((b) => true)), m.timeLeft);
    } else {
      this.hud.hideScoreboard();
    }

    // pause key
    if (active && this.input.consume('Escape')) this.pause();

    // render
    this.renderer.render(this.scene, this.camera);
  }

  /** Spawn as far as possible from live enemies, preferring open ground. */
  bestSpawn() {
    // Reward distance from live enemies, but strongly avoid spawning inside a
    // pickup / powerup (you would start with the glow sprite in your face).
    const hazardAt = (x, z) => {
      let d = 99;
      const check = (p) => { d = Math.min(d, Math.hypot(p.x - x, p.z - z)); };
      for (const h of this.pickups?.health || []) check(h.pos);
      for (const p of this.pickups?.powerups || []) check(p.pos);
      return d;
    };
    let best = this.spawns[0], bestScore = -1e9;
    for (const s of this.spawns) {
      let nearest = 999;
      for (const b of this.bots.list) {
        if (b.dead) continue;
        nearest = Math.min(nearest, Math.hypot(s.x - b.position.x, s.z - b.position.z));
      }
      const clear = this.pickups ? hazardAt(s.x, s.z) : 99;
      let score = Math.min(nearest, 45) + Math.random() * 6;
      if (clear < 3.5) score -= 80;        // never spawn on a pickup
      if (Math.hypot(s.x, s.z) < 13) score -= 60; // keep off the reactor platform
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  getMinimapEntities() {
    return {
      rects: this.minimapRects,
      bots: this.bots.list.map((b) => ({ x: b.position.x, z: b.position.z, dead: b.dead, team: b.team })),
      pickups: [
        ...this.pickups.health.filter((h) => h.active).map((h) => ({ x: h.pos.x, z: h.pos.z, kind: h.kind })),
        ...this.pickups.powerups.filter((p) => p.active).map((p) => ({ x: p.pos.x, z: p.pos.z, kind: p.kind })),
      ],
    };
  }

  onResize() {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  }

  /* quality / settings application */
  applyQuality(q, preserve = false) {
    const presets = [
      { pixelRatio: 0.75, shadows: false, shadowSize: 512, fog: 0.009 },
      { pixelRatio: 1, shadows: true, shadowSize: 1024, fog: 0.011 },
      { pixelRatio: Math.min(devicePixelRatio, 2), shadows: true, shadowSize: 2048, fog: 0.011 },
    ];
    const pr = presets[q];
    this.renderer.shadowMap.enabled = pr.shadows;
    if (preserve) { this.renderer.shadowMap.enabled = q > 0; }
    const scale = this.adaptive ? Math.min(pr.pixelRatio, this.adaptive.scale) : pr.pixelRatio;
    this.renderer.setPixelRatio(Math.max(0.5, Math.min(devicePixelRatio, scale)));
    this.scene.traverse((o) => {
      if (o.isDirectionalLight && o.shadow) {
        o.shadow.mapSize.set(pr.shadowSize, pr.shadowSize);
        o.shadow.map?.dispose();
        o.shadow.map = null;
      }
    });
    if (this.scene.fog) this.scene.fog.density = pr.fog;
  }
}
