/* DUSK PROTOCOL — weapon definitions, low-poly viewmodels, firing logic */
import * as THREE from 'three';
import { clamp, damp, rand } from '../core/utils.js';
import { raycastWorld } from '../core/physics.js';
import { areTeammates } from '../core/teams.js';
import { buildViewmodelHands, setViewmodelHandsTeam } from './viewmodelHands.js';

export const WEAPONS = {
  rifle: {
    id: 'rifle',
    name: 'VX-9 RIFLE',
    mode: 'AUTO',
    damage: 17,
    headMult: 2.2,
    rpm: 640,
    spread: 0.011,
    spreadMoving: 0.026,
    spreadAir: 0.05,
    recoil: 0.0058,
    recoilH: 0.0032,
    mag: 30,
    reserve: 240,
    reloadTime: 1.7,
    pellets: 1,
    range: 220,
    tracer: 'orange',
    zoom: 0,
    color: 0x3a4654,
    accent: 0xff9a3c,
    kickback: 0.05,
    sound: 'rifle',
    moveMult: 1,
    hidden: true,
  },
  shotgun: {
    id: 'shotgun',
    name: 'BR-12 BREACHER',
    mode: 'PUMP',
    damage: 12,
    headMult: 1.5,
    rpm: 78,
    spread: 0.055,
    spreadMoving: 0.062,
    spreadAir: 0.08,
    recoil: 0.032,
    recoilH: 0.012,
    mag: 8,
    reserve: 48,
    reloadTime: 2.6,
    reloadShell: 0.42,
    pellets: 9,
    range: 45,
    tracer: 'red',
    zoom: 0,
    kickback: 0.14,
    sound: 'shotgun',
    moveMult: 1,
    hidden: true,
  },
  railgun: {
    id: 'railgun',
    name: 'ARC-7 RAILGUN',
    mode: 'CHARGE',
    damage: 88,
    headMult: 1.7,
    rpm: 48,
    spread: 0.0006,
    spreadMoving: 0.02,
    spreadAir: 0.09,
    recoil: 0.055,
    recoilH: 0.008,
    mag: 5,
    reserve: 25,
    reloadTime: 2.2,
    pellets: 1,
    range: 300,
    tracer: 'cyan',
    zoom: 0.32,
    color: 0x2a3340,
    accent: 0x38e1c6,
    kickback: 0.09,
    sound: 'railgun',
    pierce: true,
    moveMult: 0.86,
    hidden: true,
  },
};

/* ------------------------------------------------------------ viewmodels */
function mat(color, rough = 0.5, metal = 0.6, emissive = null, ei = 0) {
  // Viewmodel materials get a constant emissive lift so the gun reads in dark areas.
  const c = new THREE.Color(color);
  const lift = c.clone().multiplyScalar(0.16);
  return new THREE.MeshStandardMaterial({
    color, roughness: rough, metalness: metal,
    emissive: emissive ?? lift,
    emissiveIntensity: emissive ? ei : 1,
  });
}

function buildRifle() {
  const g = new THREE.Group();
  const body = mat(0x4a5868, 0.42, 0.55);
  const dark = mat(0x1c232b, 0.35, 0.7);
  const accent = mat(0xff9a3c, 0.3, 0.4, 0xff7a10, 1.5);
  const steel = mat(0x7b8b9c, 0.3, 0.8);

  // main receiver
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.34), body);
  receiver.position.set(0, 0, -0.02);
  g.add(receiver);
  // handguard (tapered front) + barrel
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.065, 0.24), dark);
  guard.position.set(0, 0.006, -0.28);
  g.add(guard);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.24, 8), steel);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.022, -0.42);
  g.add(barrel);
  const brake = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.07), dark);
  brake.position.set(0, 0.022, -0.55);
  g.add(brake);
  for (let i = 0; i < 2; i++) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.008, 0.012), accent);
    vent.position.set(0, 0.022 + (i ? 0.015 : -0.015), -0.545);
    g.add(vent);
  }
  // magazine (angled)
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.08), dark);
  mag.position.set(0, -0.1, 0.03);
  mag.rotation.x = 0.22;
  g.add(mag);
  const magBase = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.082), accent);
  magBase.position.set(0, -0.178, 0.048);
  magBase.rotation.x = 0.22;
  g.add(magBase);
  // pistol grip + trigger guard
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), dark);
  grip.position.set(0, -0.09, 0.15);
  grip.rotation.x = -0.32;
  g.add(grip);
  // stock
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, 0.18), body);
  stock.position.set(0, -0.01, 0.29);
  g.add(stock);
  const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.02, 0.12), dark);
  cheek.position.set(0, 0.032, 0.272);
  g.add(cheek);
  // top rail + holo sight
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.3), dark);
  rail.position.set(0, 0.058, -0.06);
  g.add(rail);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.055, 0.07), dark);
  sight.position.set(0, 0.09, -0.02);
  g.add(sight);
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.038, 0.038), new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.5 }));
  lens.position.set(0, 0.092, 0.017);
  g.add(lens);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.005, 8), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  dot.position.set(0, 0.092, 0.018);
  g.add(dot);
  // side accents
  for (const side of [-1, 1]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.2), accent);
    st.position.set(side * 0.039, 0.01, -0.06);
    g.add(st);
  }
  // muzzle ref
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.022, -0.6);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

function buildShotgun() {
  const g = new THREE.Group();
  const body = mat(0x3d2a1e, 0.55, 0.35);
  const dark = mat(0x1a1d22, 0.4, 0.75);
  const accent = mat(0xff9a3c, 0.3, 0.4, 0xff6a10, 1.4);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.34), body);
  g.add(receiver);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.5, 12), dark);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.045, -0.4);
  g.add(barrel);
  const barrel2 = barrel.clone(); barrel2.position.set(0, -0.008, -0.4); barrel2.scale.set(0.85, 1, 0.85);
  g.add(barrel2);
  const pump = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.06, 0.16), mat(0x4a2f1c, 0.7, 0.2));
  pump.position.set(0, -0.03, -0.26);
  g.add(pump);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.26), mat(0x3d2a1e, 0.7, 0.2));
  stock.position.set(0, -0.028, 0.27);
  g.add(stock);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.13, 0.07), dark);
  grip.position.set(0, -0.1, 0.1);
  grip.rotation.x = -0.32;
  g.add(grip);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.07), accent);
  shell.position.set(0.06, 0.02, 0.02);
  g.add(shell);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.045, -0.66);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  g.userData.pump = pump;
  return g;
}

function buildRailgun() {
  const g = new THREE.Group();
  const body = mat(0x2a3340, 0.4, 0.7);
  const dark = mat(0x10141a, 0.3, 0.85);
  const glow = mat(0x38e1c6, 0.2, 0.3, 0x14ffd0, 2.4);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.46), body);
  g.add(receiver);
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.56), dark);
  barrel.position.set(0, 0.048, -0.42);
  g.add(barrel);
  for (const s of [-1, 1]) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.009, 6, 16), glow);
    coil.position.set(0, 0.048, -0.26 + (s > 0 ? 0 : 0.16));
    coil.rotation.y = Math.PI / 2;
    g.add(coil);
  }
  const heat = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.015, 0.3), glow);
  heat.position.set(0.05, 0.08, -0.2);
  g.add(heat);
  const heat2 = heat.clone(); heat2.position.x = -0.05; g.add(heat2);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.22, 12), dark);
  scope.rotation.x = Math.PI / 2;
  scope.position.set(0, 0.15, -0.05);
  g.add(scope);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.026, 16), new THREE.MeshBasicMaterial({ color: 0x7ffff0 }));
  lens.position.set(0, 0.15, -0.16);
  g.add(lens);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.07), dark);
  grip.position.set(0, -0.11, 0.12);
  grip.rotation.x = -0.28;
  g.add(grip);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.24), body);
  stock.position.set(0, -0.02, 0.32);
  g.add(stock);
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.6), glow);
  core.position.set(0, -0.055, -0.2);
  g.add(core);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.048, -0.72);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

/* ------------------------------------------------------------ weapon system */
const VIEW_MODEL_REST_POSITION = [0.205, -0.195, -0.5];
const VIEW_MODEL_REST_ROTATION = [0, 0.055, 0.05];

export class WeaponSystem {
  constructor({ camera, scene, effects, audio, player, hud, bots, arena }) {
    this.camera = camera;
    this.scene = scene;
    this.effects = effects;
    this.audio = audio;
    this.player = player;
    this.hud = hud;
    this.bots = bots;
    this.arena = arena;

    this.defs = WEAPONS;
    this.current = 'rifle';
    this.slots = ['rifle', 'shotgun', 'railgun'];

    this.ammo = {};
    for (const id of this.slots) this.ammo[id] = { mag: this.defs[id].mag, reserve: this.defs[id].reserve };

    this.cooldown = 0;
    this.reloading = false;
    this.reloadT = 0;
    this.reloadDuration = 0;
    this.switching = 0;
    this.pendingSwitch = null;
    this.recoilKick = 0;
    this.recoilPitch = 0;
    this.ads = 0;
    this.adsTarget = 0;
    this.sprintKick = 0;
    this.bobT = 0;
    this.visible = true;
    this.hitFlash = 0;
    this.meleeT = 0;

    this.models = {};
    this.root = new THREE.Group();
    this.camera.add(this.root);
    this.root.position.set(0, 0, 0);

    this.built = false;
    this.charge = 0;
    this.t = 0;
  }

  build(quality = 1) {
    if (this.built) return;
    this.built = true;
    const builders = { rifle: buildRifle, shotgun: buildShotgun, railgun: buildRailgun };
    for (const id of this.slots) {
      const m = builders[id]();
      m.position.set(0.22, -0.2, -0.5);
      m.rotation.set(0.02, 0.05, 0.02);
      m.scale.setScalar(0.52);
      const hands = buildViewmodelHands(id, this.player.team);
      m.add(hands);
      m.userData.hands = hands;
      m.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
      m.visible = false;
      this.root.add(m);
      this.models[id] = m;
    }
    this.models[this.current].visible = true;

    // muzzle light attached to camera
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 9, 2);
    this.muzzleLight.position.set(0.22, -0.16, -1.0);
    this.camera.add(this.muzzleLight);



    // flashlight-ish rim from viewmodel
    this._quality = quality;
  }

  onQuality(q) {
    this._quality = q;
  }

  setVisible(v) {
    this.visible = v;
    this.root.visible = v;
    if (this.muzzleLight) this.muzzleLight.visible = v;
    // Keep the model hierarchy in sync with the root. In particular, a model
    // hidden by the menu must not remain hidden when a match is redeployed.
    for (const [id, model] of Object.entries(this.models)) {
      model.visible = v && id === this.current;
    }
  }

  /**
   * Restore a clean first-person view for a new life or match. Ammo is owned by
   * the match flow; this resets only transient viewmodel state and pose.
   */
  reset(weaponId = this.current) {
    const id = this.defs[weaponId] ? weaponId : 'rifle';
    this.current = id;
    this.cooldown = 0;
    this.reloading = false;
    this.reloadT = 0;
    this.reloadDuration = 0;
    this.switching = 0;
    this.pendingSwitch = null;
    this._swapAt = undefined;
    this.recoilKick = 0;
    this.recoilPitch = 0;
    this.ads = 0;
    this.adsTarget = 0;
    this.sprintKick = 0;
    this.charge = 0;
    this._chargeMult = 1;
    this.meleeT = 0;
    this.hitFlash = 0;
    this.lookSwayX = 0;
    this.lookSwayY = 0;
    this.bobT = 0;

    for (const model of Object.values(this.models)) {
      model.position.set(...VIEW_MODEL_REST_POSITION);
      model.rotation.set(...VIEW_MODEL_REST_ROTATION);
      model.scale.setScalar(0.52);
      if (model.userData.hands) model.userData.hands.visible = true;
    }
    this.setVisible(true);
    if (this.muzzleLight) this.muzzleLight.intensity = 0;
  }

  setTeam(team) {
    for (const model of Object.values(this.models)) {
      if (model.userData.hands) setViewmodelHandsTeam(model.userData.hands, team);
    }
  }

  get def() { return this.defs[this.current]; }
  get ammoState() { return this.ammo[this.current]; }

  select(id) {
    if (!this.defs[id] || id === this.current || this.switching > 0) {
      if (id === this.current) return;
    }
    if (!this.defs[id] || this.switching > 0) return;
    this.reloading = false;
    this.switching = 0.42;
    this.pendingSwitch = id;
    this.adsTarget = 0;
    this.audio.swap();
    this.hud?.weaponSwitching();
    // instant swap of visible model at midpoint
    this._swapAt = 0.21;
  }

  _doSwap() {
    if (!this.pendingSwitch) return;
    this.models[this.current].visible = false;
    this.current = this.pendingSwitch;
    this.pendingSwitch = null;
    this.models[this.current].visible = this.visible;
    this.hud?.updateWeapon();
  }

  reload() {
    const st = this.ammoState;
    const def = this.def;
    if (this.reloading || st.mag >= def.mag || st.reserve <= 0 || this.switching > 0) return;
    this.reloading = true;
    this.reloadDuration = def.reloadTime;
    this.reloadT = 0;
    this.audio.reload();
    this.hud?.reloadStart(this.reloadDuration);
  }

  addAmmo(id, amount) {
    const st = this.ammo[id];
    if (!st) return;
    st.reserve = Math.min(this.defs[id].reserve, st.reserve + amount);
    if (id === this.current) this.hud?.updateWeapon();
  }

  update(dt, input, state) {
    this.t += dt;
    const def = this.def;
    const st = this.ammoState;

    // ---- switching ----
    if (this.switching > 0) {
      this.switching -= dt;
      if (this._swapAt !== undefined && this.switching <= this._swapAt) { this._swapAt = undefined; this._doSwap(); }
      if (this.switching <= 0) this.switching = 0;
    }

    // ---- ADS ----
    const wantAds = state.canAim && (state.firing === undefined) && (input.mouse.right || state.toggleAim);
    this.adsTarget = wantAds ? 1 : 0;
    this.ads = damp(this.ads, this.adsTarget, 12, dt);

    // ---- reload progress ----
    if (this.reloading) {
      this.reloadT += dt;
      this.hud?.reloadProgress(this.reloadT / this.reloadDuration);
      if (this.reloadT >= this.reloadDuration) {
        const need = def.mag - st.mag;
        const take = Math.min(need, st.reserve);
        st.mag += take;
        st.reserve -= take;
        this.reloading = false;
        this.hud?.updateWeapon();
        this.hud?.reloadEnd();
      }
    }

    if (this.cooldown > 0) this.cooldown -= dt;

    // ---- firing ----
    const canFire = state.canFire && !this.reloading && this.switching <= 0 && !state.sprinting;
    const trigger = state.touchFire || input.mouse.left;
    let wantsShot = false;

    if (def.mode === 'AUTO' || def.mode === 'PUMP') {
      wantsShot = canFire && trigger && this.cooldown <= 0;
      if (def.mode === 'PUMP' && state.prevTrigger && trigger) wantsShot = false;
    } else if (def.mode === 'CHARGE') {
      // railgun: hold to charge, release to fire. While aiming it charges faster.
      if (trigger && canFire) this.charge = clamp(this.charge + dt * (this.ads > 0.5 ? 2.4 : 1.4), 0, 1);
      else if (this.charge > 0) {
        if (canFire && this.charge > 0.35 && this.cooldown <= 0) { wantsShot = true; this._chargeMult = this.charge; }
        this.charge = 0;
      }
    }

    if (state.touchFire && !this._prevTouch) wantsShot = canFire && def.mode !== 'CHARGE' && this.cooldown <= 0;

    // manual fire for charge handled by release above; also ensure press-hold works with mouse
    if (wantsShot) this.fire(state);

    // ---- auto reload ----
    if (!this.reloading && st.mag === 0 && this.cooldown <= 0 && trigger && def.mode !== 'CHARGE') this.reload();

    // ---- viewmodel animation ----
    this._animate(dt, input, state);
    return { ads: this.ads };
  }

  fire(state) {
    const def = this.def;
    const st = this.ammoState;
    if (st.mag <= 0) {
      this.audio.dryFire();
      this.cooldown = 0.2;
      this.hud?.flashAmmo();
      return;
    }
    st.mag--;
    this.cooldown = 60 / def.rpm;
    this.hud?.updateWeapon();
    this.hud?.muzzleFlash();
    this.hud?.recoilFromWeapon(def);

    const chargeMult = def.mode === 'CHARGE' ? (this._chargeMult ?? 1) : 1;
    if (def.mode === 'CHARGE') this._chargeMult = 1;

    const camera = this.camera;
    const origin = new THREE.Vector3();
    camera.getWorldPosition(origin);

    const baseSpread = this.ads > 0.5 ? def.spread * 0.55 : def.spread;
    const moving = state.speedXZ > 1.5;
    const airborne = !state.grounded;
    const spread = baseSpread + (moving ? def.spreadMoving : 0) + (airborne ? def.spreadAir : 0);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

    const shots = def.pellets;
    let anyHit = false;
    let hitHead = false;
    let kill = false;
    const dir = new THREE.Vector3();
    const end = new THREE.Vector3();
    const muzzleWorld = new THREE.Vector3();
    this.models[this.current].userData.muzzle.getWorldPosition(muzzleWorld);

    for (let s = 0; s < shots; s++) {
      const sx = (Math.random() - 0.5) * 2 * spread;
      const sy = (Math.random() - 0.5) * 2 * spread;
      dir.copy(forward).addScaledVector(right, sx).addScaledVector(up, sy).normalize();

      const res = this._traceShot(origin, dir, def, chargeMult);
      if (res) {
        anyHit = true;
        if (res.head) hitHead = true;
        if (res.kill) kill = true;
        end.copy(res.point);
      } else {
        end.copy(origin).addScaledVector(dir, def.range);
      }
      this.effects.tracer(muzzleWorld, end, def.tracer, def.mode === 'CHARGE' ? 0.14 : 0.08, def.mode === 'CHARGE' ? 0.05 : 0.03);
    }

    // recoil -> camera
    const kick = def.recoil * (this.ads > 0.5 ? 0.6 : 1);
    this.hud?.addRecoil(kick * rand(0.75, 1.25), (Math.random() - 0.5) * 2 * def.recoilH);
    this.player.vel.x -= forward.x * def.kickback * 0.15;
    this.player.vel.z -= forward.z * def.kickback * 0.15;

    this.recoilKick = Math.min(0.2, this.recoilKick + def.kickback * (this.ads > 0.5 ? 0.6 : 1));
    this.muzzleLight.intensity = 7;

    this.audio.shoot(def.sound);
    state.shotsFired = (state.shotsFired || 0) + 1;

    if (anyHit) {
      this.audio.hit(hitHead);
      this.hud?.hitmarker(hitHead ? 'head' : 'hit');
      this.hud?.hitspark?.();
    }
    if (hitHead) this.audio.headshotDing();
    if (kill) { this.audio.kill(); this.hud?.killConfirm(); }
  }

  _traceShot(origin, dir, def, chargeMult) {
    // world hit
    const worldHit = raycastWorld(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, def.range);
    let worldT = worldHit ? worldHit.t : def.range;

    // bots
    const botHit = this._piercingTrace(origin, dir, def, chargeMult, worldT);
    if (botHit) return botHit;

    if (worldHit) {
      const pt = origin.clone().addScaledVector(dir, worldT);
      const normal = new THREE.Vector3(-dir.x, -dir.y, -dir.z);
      // snap normal by finding dominant face — cheap approach:
      const cx = worldHit.collider;
      const eps = 0.03;
      normal.set(0, 0, 0);
      if (Math.abs(pt.x - cx.minX) < eps) normal.x = -1; else if (Math.abs(pt.x - cx.maxX) < eps) normal.x = 1;
      else if (Math.abs(pt.y - cx.minY) < eps) normal.y = -1; else if (Math.abs(pt.y - cx.maxY) < eps) normal.y = 1;
      else if (Math.abs(pt.z - cx.minZ) < eps) normal.z = -1; else normal.z = 1;
      this.effects.spark(pt, normal, 4, 0xffc070, 2.5, 3);
      this.effects.impactDecal(pt, normal, 0.26);
      this.audio.impact(pt.x, pt.z);
      return null;
    }
    return null;
  }

  _piercingTrace(origin, dir, def, chargeMult, maxT) {
    // gather all bot hits along the ray, sorted; railgun pierces through up to 3
    const hits = [];
    for (const bot of this.bots.list) {
      if (bot.dead || areTeammates(this.player, bot)) continue;
      const h = bot.rayHit(origin, dir, maxT);
      if (h) hits.push({ bot, ...h });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => a.t - b.t);
    const limit = def.pierce ? 3 : 1;
    let result = { point: origin.clone().addScaledVector(dir, hits[0].t), head: false, kill: false };
    let dmgMult = 1;
    const playerDamageMult = this.player.bulletDamageMultiplier || 1;
    for (let i = 0; i < Math.min(hits.length, limit); i++) {
      const h = hits[i];
      const distFalloff = def.id === 'shotgun' ? clamp(1 - h.t / def.range, 0.25, 1) : 1;
      const damage = def.damage * playerDamageMult * dmgMult * distFalloff * chargeMult * (h.head ? def.headMult : 1);
      const killed = h.bot.takeDamage(damage, this.player, h.head, h.point, dir);
      this.effects.blood(h.point, dir);
      this.effects.damageNumber(h.point.clone().add(new THREE.Vector3(0, 0.25, 0)), damage, h.head);
      if (h.head) result.head = true;
      if (killed) result.kill = true;
      if (def.pierce) dmgMult *= 0.7;
    }
    return result;
  }

  /* melee swing */
  melee(bots) {
    if (this.meleeT > 0) return;
    this.meleeT = 0.55;
    this.audio.whoosh();
    this.hud?.meleeSwing();
    const origin = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let hitAny = false;
    for (const bot of bots.list) {
      if (bot.dead || areTeammates(this.player, bot)) continue;
      const to = bot.position.clone().add(new THREE.Vector3(0, 1.0, 0)).sub(origin);
      const dist = to.length();
      if (dist > 2.8) continue;
      if (to.normalize().dot(dir) < 0.6) continue;
      bot.takeDamage(65, this.player, false, bot.position.clone().add(new THREE.Vector3(0, 1.1, 0)), dir);
      hitAny = true;
      this.audio.meleeHit();
      this.hud?.hitmarker('hit');
    }
    if (hitAny) this.hud?.killConfirm();
  }

  _animate(dt, input, state) {
    const model = this.models[this.current];
    if (!model) return;
    this.meleeT = Math.max(0, this.meleeT - dt);

    // sprint pose
    const sprintTarget = state.sprinting && !state.aiming ? 1 : 0;
    this.sprintKick = damp(this.sprintKick, sprintTarget, 8, dt);

    // sway from look
    this.lookSwayX = damp(this.lookSwayX || 0, clamp(-(state.lookDX || 0) * 0.0006, -0.03, 0.03), 8, dt);
    this.lookSwayY = damp(this.lookSwayY || 0, clamp((state.lookDY || 0) * 0.0006, -0.03, 0.03), 8, dt);

    // walk bob
    const bobSpeed = state.grounded ? Math.min(1, state.speedXZ / 5) : 0;
    this.bobT += dt * (6 + state.speedXZ * 1.1);
    const bobX = Math.sin(this.bobT) * 0.006 * bobSpeed;
    const bobY = Math.abs(Math.cos(this.bobT)) * 0.005 * bobSpeed;
    const idle = Math.sin(this.t * 1.4) * 0.0022;

    // ADS target position
    const adsK = this.ads;
    const def = this.def;
    const basePos = new THREE.Vector3(...VIEW_MODEL_REST_POSITION);
    const adsPos = new THREE.Vector3(0, -0.055, -0.34);
    const sprintPos = new THREE.Vector3(0.24, -0.24, -0.34);
    const pos = basePos.clone().lerp(adsPos, adsK).lerp(sprintPos, this.sprintKick * 0.9);
    pos.x += bobX + this.lookSwayX;
    pos.y += bobY + idle + this.lookSwayY;
    pos.z += this.recoilKick * 0.9 + (this.switching > 0 ? -0.15 : 0);

    // melee animation
    let meleeRot = 0, meleeOff = 0;
    if (this.meleeT > 0) {
      const k = 1 - this.meleeT / 0.55;
      meleeRot = Math.sin(k * Math.PI) * 0.9;
      meleeOff = -Math.sin(k * Math.PI) * 0.25;
    }

    model.position.lerp(pos, 1 - Math.exp(-18 * dt));
    const targetRotZ = this.sprintKick * 0.5 + meleeRot * 0.6;
    const targetRotX = this.recoilKick * (def.mode === 'CHARGE' ? 1.2 : 0.9) + (this.switching > 0 ? 0.35 : 0) + meleeRot * -0.8;
    const targetRotY = this.sprintKick * -0.45 + meleeOff;
    model.rotation.z = damp(model.rotation.z, targetRotZ + 0.05 * (1 - adsK), 14, dt);
    model.rotation.x = damp(model.rotation.x, targetRotX, 18, dt);
    model.rotation.y = damp(model.rotation.y, targetRotY + 0.055 * (1 - adsK), 14, dt);

    // reload animation (drop & rise)
    if (this.reloading) {
      const k = this.reloadT / this.reloadDuration;
      const dip = Math.sin(Math.min(1, k) * Math.PI);
      model.rotation.z += dip * 0.7;
      model.position.y -= dip * 0.13;
    }

    // shotgun pump
    if (def.id === 'shotgun' && model.userData.pump) {
      const pumpK = clamp(1 - this.cooldown / (60 / def.rpm), 0, 1);
      model.userData.pump.position.z = -0.26 + Math.sin(pumpK * Math.PI) * 0.06;
    }

    // railgun charge glow
    if (def.id === 'railgun') {
      this.muzzleLight.intensity = Math.max(this.muzzleLight.intensity, this.charge * 3);
      this.muzzleLight.color.setHex(0x38e1c6);
    } else this.muzzleLight.color.setHex(0xffb060);

    this.recoilKick = damp(this.recoilKick, 0, 12, dt);
    this.muzzleLight.intensity = damp(this.muzzleLight.intensity, 0, 22, dt);

    model.visible = this.visible;
    if (this.switching > 0 && this.pendingSwitch) {
      const k = this.switching / 0.42;
      model.position.y -= k * 0.25;
    }
  }

  updatePose(state) {}
}
