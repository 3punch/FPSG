/* DUSK PROTOCOL — bot AI: perception, pathing, combat, squad roles.
 * Bots are full players: they move with physics, aim with reaction-time and
 * error models, take cover, strafe and use ordinary health/armor pickups.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp, rand, randomInt, angleDelta, pick } from '../core/utils.js';
import { BASELINE_DIFFICULTY, difficultyIndex, getDifficultyProfile } from '../core/settings.js';
import { areTeammates } from '../core/teams.js';
import { moveBody, GRAVITY, raycastWorld, STEP_HEIGHT } from '../core/physics.js';
import { colliders, SPAWNS } from '../world/arena.js';
import { WEAPONS } from './weapons.js';

const BOT_NAMES = [
  'REAPER', 'NOVA', 'HAVOC', 'SABLE', 'WRAITH', 'ONYX', 'BLAZE', 'RIFT',
  'CIPHER', 'GHOST', 'RAZOR', 'VENOM', 'TEMPO', 'TALON', 'HEX', 'JINX',
];
export const SKILL_TITLES = ['ROOKIE', 'REGULAR', 'VETERAN', 'ELITE', 'LEGEND'];

// shared geometry/material caches (huge perf win with 8 bots)
const cache = {};
function getGeo(key, build) { return cache[key] || (cache[key] = build()); }
function bodyMat(color) {
  const k = 'body' + color;
  return cache[k] || (cache[k] = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.55 }));
}

const TEAM_COLORS = {
  blue: { primary: 0x2f6ea8, trim: 0x45a8ff, visor: 0x7fdcff, dark: 0x18222e },
  red: { primary: 0x8c2530, trim: 0xff4b5c, visor: 0xffa0a8, dark: 0x241418 },
};

/**
 * Collapse every leaf mesh under `group` into the minimum number of meshes
 * (one per material), preserving world transforms relative to `group`.
 * Used to cut per-bot draw calls while keeping articulated joints animatable.
 */
function mergeRigidGroup(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  const skip = new Set();
  // never absorb subtrees that carry their own animated materials / pivots
  group.traverse((o) => {
    if (o.userData.keepSeparate) {
      o.traverse((k) => skip.add(k));
    }
  });
  group.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !o.material || Array.isArray(o.material)) return;
    if (o.material.transparent) return;
    if (skip.has(o)) return;
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    const geo = o.geometry.clone();
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    // matrix relative to the group (parents chain: o.matrixWorld * inv)
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    buckets.get(key).geos.push(geo);
    victims.push(o);
  });
  if (victims.length < 3) return;
  for (const o of victims) o.parent?.remove(o);
  for (const { mat, geos } of buckets.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    group.add(mesh);
    if (merged !== geos[0]) geos.forEach((gg) => { if (gg !== merged) gg.dispose(); });
  }
}

function buildBotModel(team, variant = 0) {
  const c = TEAM_COLORS[team];
  const g = new THREE.Group();
  const bodyM = bodyMat(c.primary);
  const darkM = bodyMat(c.dark);
  const trimM = new THREE.MeshStandardMaterial({ color: c.trim, emissive: c.trim, emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.4 });
  const visorM = new THREE.MeshStandardMaterial({ color: c.visor, emissive: c.visor, emissiveIntensity: 2.2, roughness: 0.2 });

  const root = new THREE.Group(); // rotates to face move dir
  g.add(root);

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  const torso = new THREE.Mesh(getGeo('torso', () => new THREE.BoxGeometry(0.6, 0.62, 0.36)), bodyM);
  torso.position.y = 0.42;
  torso.castShadow = true;
  hips.add(torso);

  const chestPlate = new THREE.Mesh(getGeo('chest', () => new THREE.BoxGeometry(0.5, 0.3, 0.1)), darkM);
  chestPlate.position.set(0, 0.5, 0.19);
  hips.add(chestPlate);
  const stripe = new THREE.Mesh(getGeo('stripe', () => new THREE.BoxGeometry(0.42, 0.045, 0.03)), trimM);
  stripe.position.set(0, 0.46, 0.25);
  hips.add(stripe);

  const neck = new THREE.Mesh(getGeo('neck', () => new THREE.CylinderGeometry(0.08, 0.1, 0.1, 8)), darkM);
  neck.position.set(0, 0.78, 0);
  hips.add(neck);
  const head = new THREE.Group();
  head.position.y = 0.92;
  head.userData.keepSeparate = true; // visor material animates on hit
  const skull = new THREE.Mesh(getGeo('skull', () => new THREE.BoxGeometry(0.28, 0.26, 0.28)), darkM);
  skull.castShadow = true;
  head.add(skull);
  const visor = new THREE.Mesh(getGeo('visor', () => new THREE.BoxGeometry(0.22, 0.07, 0.06)), visorM);
  visor.position.set(0, 0.02, 0.16);
  head.add(visor);
  // crest per variant
  if (variant % 3 === 0) {
    const crest = new THREE.Mesh(getGeo('crest', () => new THREE.BoxGeometry(0.05, 0.16, 0.24)), trimM);
    crest.position.set(0, 0.19, -0.02);
    head.add(crest);
  } else if (variant % 3 === 1) {
    const fin = new THREE.Mesh(getGeo('fin', () => new THREE.BoxGeometry(0.34, 0.05, 0.1)), trimM);
    fin.position.set(0, 0.14, 0.02);
    head.add(fin);
  } else {
    const horn = new THREE.Mesh(getGeo('horn', () => new THREE.ConeGeometry(0.04, 0.18, 4)), trimM);
    horn.position.set(0.1, 0.2, 0);
    horn.rotation.z = -0.4;
    head.add(horn);
  }
  hips.add(head);

  const armGeo = getGeo('armGeo', () => new THREE.BoxGeometry(0.16, 0.52, 0.16));
  const upperArmGeo = getGeo('upperArm', () => new THREE.BoxGeometry(0.17, 0.3, 0.17));
  const mkArm = (side) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.38, 0.68, 0);
    const shoulder = new THREE.Mesh(upperArmGeo, bodyM);
    shoulder.position.y = -0.14;
    shoulder.castShadow = true;
    armPivot.add(shoulder);
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    const forearm = new THREE.Mesh(armGeo, darkM);
    forearm.position.y = -0.24;
    forearm.castShadow = true;
    elbow.add(forearm);
    const glove = new THREE.Mesh(getGeo('glove', () => new THREE.BoxGeometry(0.14, 0.14, 0.14)), trimM);
    glove.position.y = -0.5;
    elbow.add(glove);
    armPivot.add(elbow);
    hips.add(armPivot);
    return { armPivot, elbow };
  };
  const armL = mkArm(-1), armR = mkArm(1);

  const legGeo = getGeo('leg', () => new THREE.BoxGeometry(0.2, 0.86, 0.22));
  const mkLeg = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.16, 0, 0);
    const thigh = new THREE.Mesh(legGeo, bodyM);
    thigh.position.y = -0.42;
    thigh.castShadow = true;
    pivot.add(thigh);
    const shinPivot = new THREE.Group();
    shinPivot.position.y = -0.86;
    const boot = new THREE.Mesh(getGeo('boot', () => new THREE.BoxGeometry(0.22, 0.26, 0.3)), darkM);
    boot.position.y = -0.13;
    boot.castShadow = true;
    shinPivot.add(boot);
    const knee = new THREE.Mesh(getGeo('knee', () => new THREE.BoxGeometry(0.1, 0.08, 0.1)), trimM);
    knee.position.set(0, -0.02, 0.12);
    shinPivot.add(knee);
    pivot.add(shinPivot);
    hips.add(pivot);
    return { pivot, shinPivot };
  };
  const legL = mkLeg(-1), legR = mkLeg(1);

  // weapon in hands (simple rifle silhouette)
  const gun = new THREE.Group();
  const gunBody = new THREE.Mesh(getGeo('gunBody', () => new THREE.BoxGeometry(0.08, 0.14, 0.5)), darkM);
  gunBody.position.set(0, 0, 0);
  gun.add(gunBody);
  const gunBarrel = new THREE.Mesh(getGeo('gunBarrel', () => new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6)), bodyM);
  gunBarrel.rotation.x = Math.PI / 2;
  gunBarrel.position.set(0, 0.03, -0.36);
  gun.add(gunBarrel);
  const gunGlow = new THREE.Mesh(getGeo('gunGlow', () => new THREE.BoxGeometry(0.02, 0.02, 0.18)), trimM);
  gunGlow.position.set(0.035, 0.03, -0.1);
  gun.add(gunGlow);
  gun.position.set(0.22, 0.55, 0.28);
  hips.add(gun);

  root.scale.setScalar(1.0);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });

  // ---- draw-call reduction -------------------------------------------------
  // Bots animate at the joint level, so merge only the segments that are rigid
  // relative to their joint: the whole upper body (hips), each forearm, each
  // shin, and the weapon. ~21 meshes/bot -> ~9.
  // NOTE: head is intentionally left unmerged — its visor material is animated
  // on hit (emissive flash). Merging it would collapse the visor mesh away.
  mergeRigidGroup(hips);
  mergeRigidGroup(armL.elbow);
  mergeRigidGroup(armR.elbow);
  mergeRigidGroup(legL.shinPivot);
  mergeRigidGroup(legR.shinPivot);
  mergeRigidGroup(gun);

  return {
    group: g, root, hips, head, torso, armL, armR, legL, legR, gun,
    visorMat: visorM, trimMat: trimM,
    headWorld: new THREE.Vector3(),
  };
}

export class Bot {
  constructor({ id, team, skill, scene, arena, effects, audio, bots, player, settings }) {
    this.id = id;
    this.team = team;
    this.baseSkill = skill;
    this.skill = skill; // 0..1
    this.difficultyLevel = -1;
    this.difficultyProfile = getDifficultyProfile(BASELINE_DIFFICULTY);
    this.scene = scene;
    this.arena = arena;
    this.effects = effects;
    this.audio = audio;
    this.bots = bots;
    this.player = player;
    this.settings = settings;

    this.name = BOT_NAMES[id % BOT_NAMES.length];
    this.color = team;

    this.model = buildBotModel(team, id);
    this.group = this.model.group;
    scene.add(this.group);

    this.position = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.grounded = true;
    this.yaw = 0;
    this.pitch = 0;

    this.health = 100;
    this.armor = 0;
    this.dead = false;
    this.respawnT = 0;
    this.deathT = 0;

    this.weapon = pick(['rifle', 'rifle', 'shotgun', 'railgun']);
    this.mag = WEAPONS[this.weapon].mag;
    this.fireCd = 0;
    this.reloadT = 0;
    this.burstLeft = randomInt(3, 8);
    this.burstPause = 0;

    this.aimError = new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).multiplyScalar(2);
    this.aimErrorTarget = this.aimError.clone();
    this.errorSwapT = 0;
    this.lastSeen = new THREE.Vector3();
    this.seenT = 0;
    this.spotT = 0;         // reaction delay
    this.target = null;     // 'player' | bot
    this.targetPos = new THREE.Vector3();
    this.baseReaction = rand(0.18, 0.42);
    this.reaction = this.baseReaction * (1.2 - skill * 0.7);
    this.normalReaction = this.reaction;

    this.state = 'roam';
    this.stateT = 0;
    this.path = null;
    this.pathT = 0;
    this.stuckT = 0;
    this.stuckPos = new THREE.Vector3();
    this.strafeDir = 1;
    this.strafeT = 0;
    this.patrolPt = null;
    this.coverPt = null;
    this.pickupTarget = null;
    this.sprint = false;
    this.recoilKick = 0;
    this.animT = rand(0, 10);
    this.animSpeed = 0;
    this.legPhase = 0;
    this.hitFlash = 0;
    this.deathFall = 0;
    this.spawnGrace = 1.2;
    this.lastFireT = 0;

    // sight check cache
    this._sightT = 0;
    this.canSeePlayer = false;
    this.setDifficulty(settings?.get('difficulty'));
  }

  setDifficulty(value) {
    const level = difficultyIndex(value);
    if (this.difficultyLevel === level) return;
    this.difficultyLevel = level;
    this.difficultyProfile = getDifficultyProfile(level);
    if (level === BASELINE_DIFFICULTY) {
      // Keep the original skill, reaction and random sequence for HARD (old NORMAL).
      this.skill = this.baseSkill;
      this.reaction = this.normalReaction;
    } else {
      this.skill = clamp(this.baseSkill * this.difficultyProfile.skillScale, 0.05, 1);
      this.reaction = this.baseReaction * (1.2 - this.skill * 0.7) * this.difficultyProfile.reactionScale;
    }
    this.skillLevel = Math.min(4, Math.floor(this.skill * 5));
    this.spotT = 0;
  }

  get eye() { return new THREE.Vector3(this.position.x, this.position.y + 1.62, this.position.z); }
  get chest() { return new THREE.Vector3(this.position.x, this.position.y + 1.15, this.position.z); }

  spawn(spawnList) {
    // pick farthest spawn from player & other bots
    let best = spawnList[0], bestScore = -1;
    const avoid = [this.player.position, ...this.bots.list.filter((b) => b !== this && !b.dead).map((b) => b.position)];
    for (const s of spawnList) {
      let score = 999;
      for (const p of avoid) score = Math.min(score, Math.hypot(s.x - p.x, s.z - p.z));
      score += rand(0, 18);
      if (score > bestScore) { bestScore = score; best = s; }
    }
    this.position.set(best.x, 0, best.z);
    this.vel.set(0, 0, 0);
    this.grounded = true;
    this.yaw = best.ry;
    this.pitch = 0;
    this.health = 100;
    this.armor = rand(0, 50);
    this.dead = false;
    this.deathFall = 0;
    this.state = 'roam';
    this.stateT = 0;
    this.path = null;
    this.weapon = pick(['rifle', 'rifle', 'rifle', 'shotgun', 'railgun']);
    this.mag = WEAPONS[this.weapon].mag;
    this.reloadT = 0;
    this.spawnGrace = 1.0;
    this.target = null;
    this.spotT = 0;
    this.group.visible = true;
    this.group.rotation.set(0, 0, 0);
    this.group.position.copy(this.position);
    this.respawnT = 0;
  }

  takeDamage(amount, attacker, headshot, point, dir) {
    if (this.dead || this.spawnGrace > 0) return false;
    // Damage is blocked at the entity boundary as well as in targeting code.
    if (attacker && areTeammates(this, attacker)) return false;
    let dmg = amount;
    if (this.armor > 0) {
      const abs = Math.min(this.armor, dmg * 0.5);
      this.armor -= abs;
      dmg -= abs;
    }
    this.health -= dmg;
    this.hitFlash = 1;
    // aggro: turn toward attacker
    if (attacker && this.target === null && this.state !== 'fight') {
      this.target = attacker;
      this.lastSeen.copy(attacker.position || this.position);
      this.seenT = 0.6;
      this.state = 'fight';
      this.stateT = 0;
      this.spotT = Math.min(this.spotT, 0.1);
    }
    if (this.health <= 0) {
      this.die(attacker, headshot);
      return true;
    }
    return false;
  }

  die(attacker, headshot) {
    this.dead = true;
    this.deathFall = 0;
    this.respawnT = rand(3.2, 5.0);
    this.effects.explosion(this.position.clone().setY(this.position.y + 1.0), 1.4);
    this.audio.explode(this.position.x, this.position.z);
    this.target = null;
    this.state = 'dead';
    this.bots.onBotKilled(this, attacker, headshot);
  }

  /** Ray vs bot hitboxes → { t, head, point } */
  rayHit(origin, dir, maxT) {
    if (this.dead || this.spawnGrace > 0) return null;
    const px = this.position.x, pz = this.position.z;
    // body capsule approx as AABB
    const halfW = 0.34;
    const minY = this.position.y + 0.1, maxY = this.position.y + 1.72;
    let t = rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z,
      px - halfW, minY, pz - halfW, px + halfW, maxY, pz + halfW);
    // head sphere
    const headY = this.position.y + 1.86;
    let headT = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, px, headY, pz, 0.22);
    let head = false;
    if (headT > 0 && headT < maxT && (t < 0 || headT < t + 0.2)) { t = headT; head = true; }
    if (t < 0 || t > maxT) return null;
    return { t, head, point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t) };
  }

  canSeeTarget(targetEye, targetPos) {
    if (!targetEye) return false;
    const origin = this.eye;
    const dx = targetEye.x - origin.x, dy = targetEye.y - origin.y, dz = targetEye.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 90) return false;
    const hit = raycastWorld(origin.x, origin.y, origin.z, dx / dist, dy / dist, dz / dist, dist);
    if (hit && hit.t < dist - 0.4) return false;
    // FOV check
    const ang = Math.atan2(dx, -dz);
    if (Math.abs(angleDelta(this.yaw, ang)) > Math.PI / 3 && dist > 4.5) return false;
    return true;
  }

  update(dt, botsList) {
    this.animT += dt;
    this.spawnGrace = Math.max(0, this.spawnGrace - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);

    if (this.dead) {
      this.deathFall = Math.min(1, this.deathFall + dt * 4);
      this.group.rotation.z = this.deathFall * 1.4;
      this.group.position.y = this.position.y - this.deathFall * 1.2;
      this.respawnT -= dt;
      if (this.respawnT <= 0) {
        this.group.rotation.z = 0;
        this.spawn(SPAWNS);
        this.effects.ringPulse(this.position.clone(), 0xff4b5c);
      }
      return;
    }

    // visor flash on hit
    this.model.visorMat.emissiveIntensity = 2.2 + this.hitFlash * 6;

    this.stateT += dt;
    const player = this.player;
    const playerAlive = player && player.alive;
    const playerEye = playerAlive ? player.eyePosition : null;

    // ---------- perception ----------
    this._sightT -= dt;
    if (this._sightT <= 0) {
      this._sightT = 0.12 + Math.random() * 0.08;
      const canSeeP = playerAlive && !areTeammates(this, player) && player.spawnGrace <= 0 && this.canSeeTarget(playerEye, player.position);
      if (canSeeP) { this.canSeePlayer = true; this.lastSeen.copy(player.position); this.seenT = 4.0; }
      else this.canSeePlayer = false;

      // also spot teammate enemies (bots on other team) — free-for-all with teams: bots fight the other team only
      let enemy = null, enemyDist = 1e9;
      for (const b of botsList) {
        if (b === this || b.dead || areTeammates(this, b)) continue;
        if (!this.canSeeTarget(b.eye, b.position)) continue;
        const d = b.position.distanceToSquared(this.position);
        if (d < enemyDist) { enemyDist = d; enemy = b; }
      }
      this.enemyBot = enemy;

      // target selection closest visible
      if (canSeeP) {
        const dP = this.position.distanceToSquared(player.position);
        if (!enemy || dP <= enemyDist) { this.target = player; this.targetPos.copy(player.position); }
        else { this.target = enemy; this.targetPos.copy(enemy.position); }
      } else if (enemy) { this.target = enemy; this.targetPos.copy(enemy.position); }
      else if (this.target && this.target !== 'player' && !this.target.dead) { /* keep */ }
    }

    this.seenT = Math.max(0, this.seenT - dt);
    const hasTarget = this.target && !areTeammates(this, this.target) && (this.target === player ? playerAlive : this.target.dead === false);
    if (!hasTarget) this.target = null;

    const targetObj = this.target;
    const targetEye = targetObj === player ? playerEye : (targetObj ? targetObj.eye : null);
    const targetBody = targetObj ? targetObj.position : null;
    const targetVisible = !areTeammates(this, targetObj) && (this.canSeePlayer && targetObj === player || (this.enemyBot && this.target === this.enemyBot));

    if (targetObj && targetBody) this.targetPos.copy(targetBody);
    if (!targetObj) this.target = null;

    // ---------- state machine ----------
    const toTarget = targetObj ? new THREE.Vector3(targetBody.x - this.position.x, 0, targetBody.z - this.position.z) : null;
    const distToTarget = toTarget ? toTarget.length() : 999;

    if (targetObj && targetVisible) {
      this.spotT += dt;
      if (this.state !== 'fight') { this.state = 'fight'; this.stateT = 0; }
      if (this.spotT >= this.reaction) this.spotT = this.reaction; // cap
    } else if (targetObj && this.seenT > 0.1) {
      this.spotT = 0;
      if (this.state !== 'chase') { this.state = 'chase'; this.stateT = 0; }
    } else if (this.state === 'fight' || this.state === 'chase') {
      this.spotT = 0;
      this.state = 'roam'; this.stateT = 0; this.target = null;
    }

    // pursue pickups when healthy-low
    if ((this.health < 55 || this.armor < 20) && this.state === 'roam') {
      this.state = 'loot'; this.pickupTarget = null; this.stateT = 0;
    }
    if (this.state === 'loot' && this.pickupTarget === null) {
      const spot = this.bots.findPickupFor(this);
      if (spot) this.pickupTarget = spot;
      else if (this.stateT > 2) { this.state = 'roam'; this.stateT = 0; }
    }

    // ---------- movement ----------
    let moveTarget = null;
    let wantSpeed = 4.6 + this.skill * 1.6;

    if (this.state === 'fight' && targetObj) {
      // combat strafing around aim point
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = rand(0.35, 0.8); this.strafeDir *= Math.random() < 0.55 ? -1 : 1; }
      const side = new THREE.Vector3(-toTarget.z, 0, toTarget.x).normalize();
      const away = distToTarget < 6 ? toTarget.clone().normalize().multiplyScalar(-1) : new THREE.Vector3();
      const approach = distToTarget > 22 ? toTarget.clone().normalize() : new THREE.Vector3();
      const dir = side.multiplyScalar(this.strafeDir).add(away.multiplyScalar(0.8)).add(approach.multiplyScalar(0.9));
      moveTarget = new THREE.Vector3(this.position.x + dir.x * 4, 0, this.position.z + dir.z * 4);
      wantSpeed = 3.4 + this.skill * 1.2;
    } else if (this.state === 'chase' && this.seenT > 0) {
      moveTarget = this.lastSeen.clone();
      wantSpeed = 6.2;
    } else if (this.state === 'loot' && this.pickupTarget) {
      moveTarget = new THREE.Vector3(this.pickupTarget.x, 0, this.pickupTarget.z);
      wantSpeed = 6.8;
    } else {
      // roam/patrol
      if (!this.patrolPt || this.stateT > 7 || this.position.distanceTo(this.patrolPt) < 2.5) {
        const spawn = pick(SPAWNS);
        this.patrolPt = new THREE.Vector3(spawn.x, 0, spawn.z);
        this.stateT = 0;
      }
      moveTarget = this.patrolPt;
      wantSpeed = 5.0;
    }

    // stuck detection
    this.stuckT += dt;
    if (this.stuckT > 1.2) {
      const moved = this.position.distanceTo(this.stuckPos);
      if (moved < 0.6 && moveTarget) {
        // Unstick by choosing another grounded route, never by adding vertical
        // velocity. Low steps and ramp slices are left to moveBody's stepping.
        const next = pick(SPAWNS);
        this.patrolPt = new THREE.Vector3(next.x, 0, next.z);
        if (this.state === 'roam') this.stateT = 99;
        this.stuckPos.copy(this.position);
      } else this.stuckPos.copy(this.position);
      this.stuckT = 0;
    }

    // path move
    let wishX = 0, wishZ = 0;
    if (moveTarget) {
      const dx = moveTarget.x - this.position.x, dz = moveTarget.z - this.position.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.6) {
        // simple obstacle avoidance: probe ahead; if blocked, strafe sideways
        // Probe just beyond the capsule. A long look-ahead can see several
        // ramp slices at once and incorrectly classify the next step as a wall.
        const probe = 0.6;
        const nx = this.position.x + (dx / len) * probe;
        const nz = this.position.z + (dz / len) * probe;
        let blocked = false;
        for (const c of colliders) {
          // Ignore overhead decks, surfaces below the feet, and colliders that
          // are within the shared step height. Physics handles those steps;
          // only genuine walls should trigger the sideways avoidance.
          if (c.minY > this.position.y + 1.7) continue;
          if (c.maxY <= this.position.y + 0.1) continue;
          if (c.maxY - this.position.y <= STEP_HEIGHT + 0.1) continue;
          if (nx > c.minX - 0.5 && nx < c.maxX + 0.5 && nz > c.minZ - 0.5 && nz < c.maxZ + 0.5) { blocked = true; break; }
        }
        let ax = dx / len, az = dz / len;
        if (blocked) {
          const s = this.strafeDir;
          ax = -az * s; az = (dx / len) * s;
        }
        wishX = ax * wantSpeed;
        wishZ = az * wantSpeed;
        if (this.difficultyLevel !== BASELINE_DIFFICULTY) {
          wishX *= this.difficultyProfile.moveScale;
          wishZ *= this.difficultyProfile.moveScale;
        }
      }
    }

    // acceleration
    const grounded = this.grounded;
    const accel = grounded ? 30 : 8;
    this.vel.x += clamp(wishX - this.vel.x, -accel * dt, accel * dt);
    this.vel.z += clamp(wishZ - this.vel.z, -accel * dt, accel * dt);
    if (grounded && !moveTarget) { this.vel.x *= Math.exp(-8 * dt); this.vel.z *= Math.exp(-8 * dt); }

    // gravity + physics
    this.vel.y -= GRAVITY * dt;
    const res = moveBody(this.position, this.vel, dt, { grounded: this.grounded });
    this.grounded = res.grounded;

    // keep away from the outer bounds
    const B = 43;
    if (Math.abs(this.position.x) > B || Math.abs(this.position.z) > B) {
      this.vel.x -= Math.sign(this.position.x) * 20 * dt;
      this.vel.z -= Math.sign(this.position.z) * 20 * dt;
    }

    // ---------- aiming ----------
    let aimYawTarget = this.yaw;
    let aimPitchTarget = 0;
    if (targetObj && targetEye) {
      const eye = this.eye;
      const dx = targetEye.x - eye.x, dy = targetEye.y - eye.y, dz = targetEye.z - eye.z;
      aimYawTarget = Math.atan2(dx, -dz);
      aimPitchTarget = Math.atan2(dy, Math.hypot(dx, dz));

      // error model: bigger when they're moving fast / target is far / low skill
      let errScale = (1 - this.skill) * 0.05 + 0.006;
      if (this.difficultyLevel !== BASELINE_DIFFICULTY) errScale *= this.difficultyProfile.accuracyScale;
      this.errorSwapT -= dt;
      if (this.errorSwapT <= 0) {
        this.errorSwapT = 0.14 + Math.random() * 0.16;
        const spreadK = 1 + distToTarget * 0.02;
        this.aimErrorTarget.set(rand(-1, 1), rand(-0.5, 0.5), rand(-1, 1)).multiplyScalar(errScale * spreadK);
      }
      this.aimError.lerp(this.aimErrorTarget, 1 - Math.exp(-9 * dt));
      aimYawTarget += this.aimError.x;
      aimPitchTarget += this.aimError.y;
    } else if (this.state === 'chase') {
      aimYawTarget = Math.atan2(this.lastSeen.x - this.position.x, -(this.lastSeen.z - this.position.z));
    } else if (Math.hypot(this.vel.x, this.vel.z) > 0.5) {
      aimYawTarget = Math.atan2(this.vel.x, -this.vel.z);
    }

    const turnRate = 5.5 + this.skill * 7 + (this.state === 'fight' ? 4 : 0);
    const ya = angleDelta(this.yaw, aimYawTarget);
    this.yaw += clamp(ya, -turnRate * dt, turnRate * dt);
    this.pitch = damp(this.pitch, aimPitchTarget, 10, dt);
    this.pitch = clamp(this.pitch, -1.2, 1.2);

    // ---------- shooting ----------
    this.fireCd -= dt;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { this.mag = WEAPONS[this.weapon].mag; }
    }

    if (this.burstPause > 0) this.burstPause -= dt;
    if (this.burstLeft <= 0 && this.burstPause <= 0) {
      this.burstPause = rand(0.45, 1.15) * (1.4 - this.skill * 0.5);
      this.burstLeft = randomInt(3, 8);
      this.burstPause = 0; // fire immediately next burst, pause handled below
    }
    if (targetObj && targetVisible && this.spotT >= this.reaction && this.spawnGrace <= 0 && this.reloadT <= 0 && this.fireCd <= 0 && this._burstReady !== false) {
      const inRange = distToTarget < (this.weapon === 'shotgun' ? 22 : 60);
      const facing = Math.abs(angleDelta(this.yaw, Math.atan2(targetEye.x - this.position.x, -(targetEye.z - this.position.z)))) < 0.25;
      const clearShot = this.canSeeTarget(targetEye, targetBody);
      if (inRange && facing && clearShot) {
        if (this.mag <= 0) {
          this.reloadT = WEAPONS[this.weapon].reloadTime;
        } else {
          this.shoot(targetEye, targetObj);
          this.burstLeft--;
          if (this.burstLeft <= 0) {
            this.burstPause = rand(0.5, 1.2) * (1.5 - this.skill * 0.6);
            this.burstLeft = randomInt(4, 10);
          }
        }
      }
    }

    // ---------- animation ----------
    this.animate(dt, res);
    this.group.position.set(this.position.x, this.position.y, this.position.z);
    this.group.rotation.y = this.yaw;
    this.model.root.rotation.x = 0;
    this.model.hips.rotation.x = clamp(-this.pitch * 0.3, -0.4, 0.4);

    // powerup glow
    if (this.armor > 60) this.model.trimMat.color.setHex(0xffd060);
  }

  shoot(targetEye, target) {
    // Never fire at a teammate, even if a stale target survived a team change.
    if (!target || areTeammates(this, target)) return;
    const def = WEAPONS[this.weapon];
    this.mag--;
    let rpm = def.id === 'rifle' ? 420 + this.skill * 180 : def.id === 'shotgun' ? 70 : 38;
    if (this.difficultyLevel !== BASELINE_DIFFICULTY) rpm *= this.difficultyProfile.fireRateScale;
    this.fireCd = 60 / rpm * rand(0.9, 1.3);

    const origin = this.eye;
    const muzzleWorld = new THREE.Vector3();
    this.model.gun.getWorldPosition(muzzleWorld);
    const dir = new THREE.Vector3(targetEye.x - origin.x, targetEye.y - origin.y, targetEye.z - origin.z).normalize();
    // skill-based scatter
    const playerMoving = this.target === this.player && Math.hypot(this.player.vel.x, this.player.vel.z) > 3;
    let scatter = (1 - this.skill) * 0.032 + 0.005 + (def.id === 'shotgun' ? 0.05 : 0) + (playerMoving ? 0.014 : 0);
    if (this.difficultyLevel !== BASELINE_DIFFICULTY) scatter *= this.difficultyProfile.accuracyScale;
    dir.x += rand(-1, 1) * scatter;
    dir.y += rand(-1, 1) * scatter * 0.7;
    dir.z += rand(-1, 1) * scatter;
    dir.normalize();

    this.audio.shoot(def.sound, 0, this.position.x, this.position.z);
    this.effects.muzzleFlash(muzzleWorld, dir);
    this.effects.tracer(muzzleWorld, origin.clone().addScaledVector(dir, 40), def.tracer === 'cyan' ? 'cyan' : 'orange', 0.07, 0.022);
    this.recoilKick = 0.06;

    // vs player
    if (target === this.player) {
      const hit = this.rayHitPlayer(origin, dir, def.range);
      if (hit) {
        let dmg = (def.id === 'shotgun' ? 7 : def.damage * 0.62) * (0.8 + this.skill * 0.3) * (hit.head ? 1.45 : 1);
        if (this.difficultyLevel !== BASELINE_DIFFICULTY) dmg *= this.difficultyProfile.damageScale;
        this.player.hurt(dmg, this.position, this.name, this);
        // Do not show a damaging hit when Saqe or spawn protection blocked it.
        if (this.player._damageApplied) this.effects.blood(hit.point, dir);
      } else {
        // world impact
        const w = raycastWorld(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, def.range);
        if (w) {
          const pt = origin.clone().addScaledVector(dir, w.t);
          this.effects.spark(pt, new THREE.Vector3(-dir.x, -dir.y, -dir.z), 3, 0xffb060, 2, 2.5);
        }
      }
      return;
    }
    // vs bot
    if (target && target.rayHit) {
      const h = target.rayHit(origin, dir, def.range);
      if (h) {
        let dmg = def.damage * (h.head ? 1.5 : 1);
        if (this.difficultyLevel !== BASELINE_DIFFICULTY) dmg *= this.difficultyProfile.damageScale;
        target.takeDamage(dmg, this, h.head, h.point, dir);
        this.effects.blood(h.point, dir);
      }
    }
  }

  rayHitPlayer(origin, dir, maxT) {
    const p = this.player;
    if (!p.alive || p.spawnGrace > 0 || areTeammates(this, p)) return null;
    const px = p.position.x, pz = p.position.z;
    const eyeH = 1.62;
    const halfW = 0.34;
    let t = rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, px - halfW, p.position.y + 0.1, pz - halfW, px + halfW, p.position.y + 1.7, pz + halfW);
    const headY = p.position.y + eyeH + 0.1;
    let headT = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, px, headY, pz, 0.2);
    let head = false;
    if (headT > 0 && headT < maxT && (t < 0 || headT < t + 0.2)) { t = headT; head = true; }
    if (t < 0 || t > maxT) return null;
    return { t, head, point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t) };
  }

  animate(dt, physRes) {
    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.animSpeed = damp(this.animSpeed, speed, 8, dt);
    const k = clamp(this.animSpeed / 6, 0, 1.6);
    this.legPhase += dt * (4 + speed * 1.4);

    const swing = Math.sin(this.legPhase) * 0.7 * Math.min(1, k);
    this.model.legL.pivot.rotation.x = swing;
    this.model.legR.pivot.rotation.x = -swing;
    this.model.legL.shinPivot.rotation.x = Math.max(0, -Math.sin(this.legPhase)) * -0.6 * k;
    this.model.legR.shinPivot.rotation.x = Math.max(0, Math.sin(this.legPhase)) * -0.6 * k;

    this.model.armL.armPivot.rotation.x = -swing * 0.6 - 0.35;
    this.model.armR.armPivot.rotation.x = swing * 0.6 - 0.9;
    this.model.armL.elbow.rotation.x = -0.5;
    this.model.armR.elbow.rotation.x = -0.7;
    this.model.armR.armPivot.rotation.z = -0.25;
    this.model.armL.armPivot.rotation.z = 0.25;

    // weapon aim pose: raise gun when fighting
    const aiming = this.state === 'fight' && this.target;
    this.model.gun.visible = true;
    this.model.gun.rotation.x = aiming ? -this.pitch : 0.3;
    this.model.gun.position.set(0.22, aiming ? 0.62 : 0.42, aiming ? 0.3 : 0.25);
    this.model.hips.position.y = 0.94;
    this.model.hips.rotation.z = Math.sin(this.legPhase * 0.5) * 0.02 * k;
    this.model.head.rotation.x = -this.pitch * 0.5;
    if (!this.grounded) {
      this.model.legL.pivot.rotation.x = -0.5;
      this.model.legR.pivot.rotation.x = 0.3;
    }
  }
}

/* -------------------------- helper: ray/sphere hit -------------------------- */
function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  if (tca < 0) return -1;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  if (d2 > r * r) return -1;
  const thc = Math.sqrt(r * r - d2);
  const t0 = tca - thc;
  return t0 >= 0 ? t0 : tca + thc;
}

function rayAABB(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = -Infinity, tmax = Infinity;
  const axes = [[ox, dx, minX, maxX], [oy, dy, minY, maxY], [oz, dz, minZ, maxZ]];
  for (const [o, d, mn, mx] of axes) {
    if (Math.abs(d) < 1e-8) { if (o < mn || o > mx) return -1; }
    else {
      let t1 = (mn - o) / d, t2 = (mx - o) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
    }
  }
  if (tmax < Math.max(0, tmin)) return -1;
  return tmin >= 0 ? tmin : tmax;
}
