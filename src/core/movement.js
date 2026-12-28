/* Shared online movement step. Offline Player keeps its original controller;
 * online prediction and the authoritative server both call this function. */
import * as THREE from 'three';
import { clamp, damp } from './utils.js';
import { moveBody, GRAVITY } from './physics.js';
import { PLAYER_BALANCE } from '../systems/pickupConfig.js';

export const MOVEMENT = Object.freeze({
  WALK: 6.4,
  SPRINT: 9.6,
  ACCEL_GROUND: 52,
  ACCEL_AIR: 12,
  FRICTION: 10,
});

export function createMovementState(spawn = { x: 0, z: 0, ry: 0 }) {
  return {
    position: new THREE.Vector3(spawn.x, 0, spawn.z),
    velocity: new THREE.Vector3(),
    yaw: spawn.ry ?? 0,
    pitch: 0,
    grounded: true,
    aim: 0,
    powers: { speed: 0 },
  };
}

/** Advance only movement/physics state; look, weapons and match state are separate. */
export function advanceMovement(state, input, dt) {
  const step = Math.min(Math.max(dt, 0), 0.1);
  const fwd = clamp(input.fwd || 0, -1, 1);
  const strafe = clamp(input.strafe || 0, -1, 1);
  const moving = fwd !== 0 || strafe !== 0;
  const wantSprint = Boolean(input.sprint) && fwd > 0 && state.aim < 0.4;

  let speed = wantSprint ? MOVEMENT.SPRINT : MOVEMENT.WALK;
  if (state.aim > 0.5) speed *= 0.55;
  if ((state.powers?.speed || 0) > 0) speed *= PLAYER_BALANCE.speedMultiplier;

  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  const wx = strafe * cosY - fwd * sinY;
  const wz = -strafe * sinY - fwd * cosY;
  const wlen = Math.hypot(wx, wz) || 1;
  const wishX = (wx / wlen) * (moving ? 1 : 0);
  const wishZ = (wz / wlen) * (moving ? 1 : 0);
  const accel = state.grounded ? MOVEMENT.ACCEL_GROUND : MOVEMENT.ACCEL_AIR;

  if (moving) {
    state.velocity.x += clamp(wishX * speed - state.velocity.x, -accel * step, accel * step);
    state.velocity.z += clamp(wishZ * speed - state.velocity.z, -accel * step, accel * step);
  }
  if (state.grounded && !moving) {
    const friction = Math.exp(-MOVEMENT.FRICTION * step);
    state.velocity.x *= friction;
    state.velocity.z *= friction;
  }

  state.velocity.y = Math.max(-40, state.velocity.y - GRAVITY * step);
  const wasGrounded = state.grounded;
  const result = moveBody(state.position, state.velocity, step, { grounded: wasGrounded });
  state.grounded = result.grounded;
  state.aim = damp(state.aim, input.ads ? 1 : 0, 12, step);
  state.sprinting = wantSprint;
  state.speedXZ = Math.hypot(state.velocity.x, state.velocity.z);
  return result;
}

export function movementSnapshot(state) {
  return {
    x: state.position.x,
    y: state.position.y,
    z: state.position.z,
    vx: state.velocity.x,
    vy: state.velocity.y,
    vz: state.velocity.z,
    yaw: state.yaw,
    pitch: state.pitch,
    grounded: Boolean(state.grounded),
  };
}
