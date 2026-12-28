/* DUSK PROTOCOL — first-person player controller */
import * as THREE from 'three';
import { clamp, damp } from '../core/utils.js';
import { moveBody, GRAVITY } from '../core/physics.js';
import { JUMP_PADS } from '../world/arena.js';
import { areTeammates } from '../core/teams.js';

const EYE = 1.62;
const WALK = 6.4;
const SPRINT = 9.6;
const CROUCH = 3.4;
const ACCEL_GROUND = 52;
const ACCEL_AIR = 12;
const FRICTION = 10;
const JUMP_V = 8.1;
const DOUBLE_JUMP_V = 7.4;

export class Player {
  constructor({ camera, input, effects, audio, settings }) {
    this.camera = camera;
    this.input = input;
    this.effects = effects;
    this.audio = audio;
    this.settings = settings;
    this.team = settings.get('team') || 'blue';
    this.isPlayer = true;

    this.position = new THREE.Vector3(0, 0, 30);
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI;
    this.pitch = 0;
    this.grounded = true;
    this.crouching = false;
    this.sprinting = false;
    this.health = 100;
    this.armor = 0;
    this.maxHealth = 100;
    this.maxArmor = 100;
    this.alive = true;
    this.deadT = 0;

    this.sens = settings.get('sens');
    this.fov = settings.get('fov');

    this.jumps = 0;
    this.maxJumps = 2;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.bob = { t: 0, amp: 0 };
    this.landKick = 0;
    this.fallSpeed = 0;
    this.stepT = 0;
    this.sliding = false;
    this.slideT = 0;
    this.slideCooldown = 0;

    this.recoil = { pitch: 0, yaw: 0, pitchVel: 0, yawVel: 0 };
    this.aim = 0; // 0..1 ads blend
    this.tilt = 0;
    this.roll = 0;

    this.camera.position.copy(this.position).setY(EYE);
    this.camera.rotation.order = 'YXZ';

    this.stats = { shots: 0, hits: 0, headshots: 0, kills: 0, deaths: 0, streak: 0, bestStreak: 0 };
    this.powers = { amp: 0, speed: 0, vision: 0, shield: 0 };
    this.pickupTargets = [];
    this.hurtDirection = 0;
    this.hurtFlash = 0;
    this._groundPose = 0;
  }

  get eyePosition() {
    return new THREE.Vector3(this.position.x, this.position.y + (this.crouching ? 1.15 : EYE), this.position.z);
  }

  get forward() {
    return new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
  }

  reset(spawn) {
    this.position.set(spawn.x, 0, spawn.z);
    this.vel.set(0, 0, 0);
    this.yaw = spawn.ry;
    this.pitch = 0;
    this.grounded = true;
    this.health = this.maxHealth;
    this.armor = 0;
    this.alive = true;
    this.deadT = 0;
    this.powers = { amp: 0, speed: 0, vision: 0, shield: 0 };
    this.spawnGrace = 1.2;
    this.camera.rotation.set(0, this.yaw, 0);
    this.camera.position.copy(this.position).setY(EYE);
  }

  hurt(amount, fromPos, attackerName, attacker = null) {
    if (!this.alive || this.spawnGrace > 0) return false;
    if (attacker && areTeammates(this, attacker)) return false;
    this.lastAttacker = attacker;
    let dmg = amount;
    if (this.powers.shield > 0) dmg *= 0.4;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, dmg * 0.65);
      this.armor -= absorbed;
      dmg -= absorbed;
      this.audio.shieldHit();
    }
    this.health -= dmg;
    this.hurtFlash = 1;
    this.lastHurtT = 0;
    if (fromPos) {
      const dx = fromPos.x - this.position.x;
      const dz = fromPos.z - this.position.z;
      const worldAngle = Math.atan2(dx, -dz);
      this.hurtDirection = worldAngle;
    }
    this.audio.hurt();
    if (this.health <= 0) {
      this.health = 0;
      this.die(attackerName, attacker);
      return true;
    }
    return false;
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  die(attackerName, attacker = null) {
    this.alive = false;
    this.lastAttacker = attacker;
    this.deadT = 0;
    this.vel.set(0, 0, 0);
    this.audio.death();
    this.stats.deaths++;
    this.stats.streak = 0;
  }

  addArmor(amount) {
    this.armor = Math.min(this.maxArmor, this.armor + amount);
  }

  update(dt, input, active, paused) {
    if (this.spawnGrace > 0 && !paused) this.spawnGrace = Math.max(0, this.spawnGrace - dt);
    if (paused) return {};
    const sensBase = 0.0022 * (this.settings.get('sens') || 1);
    const zoomScale = 1 - this.aim * 0.55;
    const invert = this.settings.get('invertY') ? -1 : 1;

    let lookDX = 0, lookDY = 0;
    const d = input.takeMouseDelta();
    if (active) {
      lookDX = d.dx; lookDY = d.dy;
      this.yaw -= d.dx * sensBase * zoomScale;
      this.pitch -= d.dy * sensBase * zoomScale * invert;
    }

    // recoil springs
    this.recoil.pitch += this.recoil.pitchVel * dt;
    this.recoil.yaw += this.recoil.yawVel * dt;
    this.recoil.pitchVel *= Math.exp(-14 * dt);
    this.recoil.yawVel *= Math.exp(-14 * dt);
    this.recoil.pitch = damp(this.recoil.pitch, 0, 3.2, dt);
    this.recoil.yaw = damp(this.recoil.yaw, 0, 3.6, dt);

    this.pitch = clamp(this.pitch, -Math.PI / 2 + 0.04, Math.PI / 2 - 0.04);

    if (!this.alive) {
      this.deadT += dt;
      // death camera: drop to floor, tilt
      const k = Math.min(1, this.deadT / 0.55);
      this.camera.position.set(
        this.position.x,
        this.position.y + EYE - k * 1.15,
        this.position.z,
      );
      this.camera.rotation.set(this.pitch - k * 0.45, this.yaw, Math.sin(k * Math.PI) * 0.35);
      return { dead: true };
    }

    // ---- movement wish direction ----
    let fwd = 0, strafe = 0;
    if (active) {
      if (input.down('KeyW')) fwd += 1;
      if (input.down('KeyS')) fwd -= 1;
      if (input.down('KeyD')) strafe += 1;
      if (input.down('KeyA')) strafe -= 1;
    }
    const moving = fwd !== 0 || strafe !== 0;
    this.crouching = active && input.down('KeyC');
    const wantSprint = active && input.down('ShiftLeft') && fwd > 0 && !this.crouching && this.aim < 0.4;

    // ----- slide -----
    if (this.crouching && !this.sliding && this.slideCooldown <= 0 && this.grounded && Math.hypot(this.vel.x, this.vel.z) > 5.5) {
      this.sliding = true;
      this.slideT = 0.85;
      this.slideCooldown = 1.6;
      this.audio.step(true);
    }
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    if (this.sliding) {
      this.slideT -= dt;
      if (this.slideT <= 0 || !this.crouching) this.sliding = false;
    }

    this.sprinting = wantSprint && !this.sliding;

    // ----- target speed -----
    let speed = this.crouching ? CROUCH : this.sprinting ? SPRINT : WALK;
    if (this.aim > 0.5) speed *= 0.55;
    if (this.powers.speed > 0) speed *= 1.28;
    if (this.sliding) speed = SPRINT * 1.12;

    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    // forward (0,0,-1) rotated by yaw
    const wx = strafe * cosY - fwd * sinY;
    const wz = -strafe * sinY - fwd * cosY;
    const wlen = Math.hypot(wx, wz) || 1;
    const wishX = (wx / wlen) * (moving ? 1 : 0);
    const wishZ = (wz / wlen) * (moving ? 1 : 0);

    const accel = this.grounded ? ACCEL_GROUND : ACCEL_AIR;
    const targetVX = wishX * speed;
    const targetVZ = wishZ * speed;
    const slideMul = this.sliding ? 0.35 : 1;

    if (moving) {
      this.vel.x += clamp(targetVX - this.vel.x, -accel * dt * slideMul, accel * dt * slideMul);
      this.vel.z += clamp(targetVZ - this.vel.z, -accel * dt * slideMul, accel * dt * slideMul);
    }
    if (this.grounded && !moving) {
      const f = Math.exp(-FRICTION * dt);
      this.vel.x *= f; this.vel.z *= f;
    }
    if (this.sliding) {
      // sliding preserves momentum with light friction
      const f = Math.exp(-0.9 * dt);
      this.vel.x *= f; this.vel.z *= f;
    }

    // ----- jumping -----
    if (this.grounded) { this.coyote = 0.1; this.jumps = 0; } else this.coyote -= dt;
    if (active && input.consume('Space')) this.jumpBuffer = 0.15;
    this.jumpBuffer -= dt;

    if (this.jumpBuffer > 0) {
      if (this.grounded || this.coyote > 0) {
        this.vel.y = JUMP_V;
        this.grounded = false; this.coyote = 0; this.jumps = 1; this.jumpBuffer = 0;
        this.audio.jump();
        if (this.sliding) this.sliding = false;
      } else if (this.jumps < this.maxJumps) {
        this.vel.y = DOUBLE_JUMP_V;
        this.jumps++;
        this.jumpBuffer = 0;
        this.audio.jump();
        this.effects.ringPulse(this.position.clone().setY(this.position.y + 0.1), 0x38e1c6);
      }
    }

    // ----- jump pads -----
    for (const pad of JUMP_PADS) {
      const dx = this.position.x - pad.x, dz = this.position.z - pad.z;
      if (dx * dx + dz * dz < 2.2 && this.position.y < 1.2) {
        this.vel.y = pad.power;
        this.grounded = false;
        this.jumps = 0;
        this.audio.jumpPadBurst?.(this.position);
        this.audio.jump();
        this.effects.jumpPadBurst(new THREE.Vector3(pad.x, 0.4, pad.z));
      }
    }

    // ----- gravity & collision -----
    this.vel.y -= GRAVITY * dt;
    if (this.vel.y < -40) this.vel.y = -40;
    const prevFall = -this.vel.y;
    const wasGrounded = this.grounded;

    const res = moveBody(this.position, this.vel, dt, { grounded: wasGrounded });
    this.grounded = res.grounded;
    if (res.grounded && !wasGrounded) {
      const landSpeed = Math.max(prevFall, this.fallSpeed);
      if (landSpeed > 4) {
        this.landKick = clamp(landSpeed / 16, 0.1, 1);
        this.audio.land(landSpeed > 12);
        if (landSpeed > 10) this.effects.spawnDust(this.position);
      }
      this.fallSpeed = 0;
    }
    if (!this.grounded) this.fallSpeed = Math.max(this.fallSpeed, -this.vel.y);

    // footsteps
    const hspeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && hspeed > 1.2) {
      this.stepT += dt * hspeed;
      if (this.stepT > (this.sprinting ? 3.2 : 2.6)) {
        this.stepT = 0;
        this.audio.step(this.sprinting);
        if (this.sprinting) this.effects.spawnDust(this.position);
      }
    }

    // ----- powerups timers -----
    for (const k of Object.keys(this.powers)) this.powers[k] = Math.max(0, this.powers[k] - dt);

    // out-of-combat regen (starts 6s after last hit, up to 60% max HP)
    this.lastHurtT = (this.lastHurtT || 0) + dt;
    if (this.lastHurtT > 6 && this.health < this.maxHealth * 0.6) {
      this.health = Math.min(this.maxHealth * 0.6, this.health + 6 * dt);
      this.regenerating = true;
    } else this.regenerating = false;

    // ----- camera pose -----
    this.aim = damp(this.aim, this._wantAds ? 1 : 0, 12, dt);
    const bobSpeed = this.grounded ? hspeed : 0;
    this.bob.t += dt * (5 + bobSpeed * 1.35);
    this.bob.amp = damp(this.bob.amp, this.grounded && !this.sliding ? clamp(bobSpeed / WALK, 0, 1) : 0, 8, dt);
    const bobY = Math.sin(this.bob.t * 2) * 0.038 * this.bob.amp;
    const bobX = Math.cos(this.bob.t) * 0.028 * this.bob.amp;
    this.landKick = damp(this.landKick, 0, 7, dt);

    // strafe tilt
    const strafeAmt = strafe;
    this.roll = damp(this.roll, -strafeAmt * 0.018 - (this.sliding ? 0.03 : 0), 8, dt);
    // speed tilt
    const speedTilt = clamp(hspeed / SPRINT, 0, 1) * 0.012;

    const eyeH = this.crouching ? 1.15 : EYE;
    const targetEye = this.position.y + eyeH - this.landKick * 0.22 + bobY + (this.sliding ? -0.25 : 0);
    this.camera.position.set(
      this.position.x + Math.cos(this.yaw) * bobX,
      targetEye,
      this.position.z - Math.sin(this.yaw) * bobX,
    );

    const recoilPitch = this.recoil.pitch;
    this.camera.rotation.set(this.pitch + recoilPitch - this.landKick * 0.05, this.yaw + this.recoil.yaw, this.roll + speedTilt);

    // FOV
    const baseFov = this.settings.get('fov');
    const sprintFov = this.sprinting ? 4 : 0;
    const aimFov = this.aim * 12;
    const fov = baseFov + sprintFov - aimFov + (this.powers.speed > 0 ? 3 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = damp(this.camera.fov, fov, 10, dt);
      this.camera.updateProjectionMatrix();
    }

    return {
      speedXZ: hspeed,
      grounded: this.grounded,
      sprinting: this.sprinting,
      crouching: this.crouching,
      sliding: this.sliding,
      aiming: this.aim > 0.5,
      lookDX,
      lookDY,
      canFire: this.alive,
      canAim: this.alive,
      dead: !this.alive,
    };
  }

  addRecoil(pitchKick, yawKick) {
    this.recoil.pitchVel += pitchKick * 26;
    this.recoil.yawVel += yawKick * 26;
  }

  setAdsWant(v) { this._wantAds = v; }
}
