/* DUSK PROTOCOL — capsule-vs-AABB physics, ray casts, spatial queries */
import * as THREE from 'three';
import { colliders } from '../world/arenaData.js';
import { rayAABB, clamp } from './utils.js';

export const PLAYER_RADIUS = 0.42;
export const PLAYER_HEIGHT = 1.8;
export const GRAVITY = 24;
export const STEP_HEIGHT = 0.58;

const _v = new THREE.Vector3();

/**
 * Moves an entity (position = feet) through the world.
 * Returns info about ground contact, head bumps, and wall impacts.
 */
export function moveBody(pos, vel, dt, opts = {}) {
  const radius = opts.radius ?? PLAYER_RADIUS;
  const height = opts.height ?? PLAYER_HEIGHT;
  const wasGround = opts.grounded ?? false;
  const result = { grounded: false, hitWall: false, hitCeiling: false, groundNormal: null, speedXZ: 0 };

  // --- horizontal sweep, axis separated for clean wall sliding ---
  const dx = vel.x * dt;
  const dz = vel.z * dt;
  const sweepSteps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius * 0.8)));
  for (let i = 0; i < sweepSteps; i++) {
    const sx = dx / sweepSteps;
    const sz = dz / sweepSteps;
    // X axis
    if (sx !== 0) {
      const nx = pos.x + sx;
      if (hitsAt(nx, pos.y, pos.z, radius, height)) {
        if (!wasGround || !tryStep(pos, nx, pos.z, radius, height)) {
          vel.x = 0; result.hitWall = true;
        } else pos.x = nx;
      } else pos.x = nx;
    }
    // Z axis
    if (sz !== 0) {
      const nz = pos.z + sz;
      if (hitsAt(pos.x, pos.y, nz, radius, height)) {
        if (!wasGround || !tryStep(pos, pos.x, nz, radius, height)) {
          vel.z = 0; result.hitWall = true;
        } else pos.z = nz;
      } else pos.z = nz;
    }
  }

  // --- vertical ---
  const dy = vel.y * dt;
  if (dy < 0) {
    const previousY = pos.y;
    pos.y += dy;
    const top = groundHeightAt(pos.x, pos.z, previousY + 0.05, radius);
    if (pos.y <= top + 0.02) {
      if (pos.y < top) pos.y = top;
      result.grounded = true;
      if (vel.y < -9) result.landSpeed = -vel.y;
      vel.y = 0;
    }
    // When walking down stairs or a stepped ramp, snap to a nearby lower
    // surface instead of becoming airborne for one frame per tread.
    if (wasGround && vel.y <= 0) snapToNearbyGround(pos, vel, radius, height, result);
    if (hitsAt(pos.x, pos.y, pos.z, radius, height)) {
      // we sank into something: push back up
      const h = highestTopAt(pos.x, pos.z, pos.y + dy + 0.05, radius);
      if (h !== null) { pos.y = h; result.grounded = true; vel.y = 0; }
    }
  } else if (dy > 0) {
    const ny = pos.y + dy;
    if (hitsAt(pos.x, ny, pos.z, radius, height)) {
      result.hitCeiling = true;
      vel.y = 0;
    } else pos.y = ny;
  } else {
    // still standing?
    const top = groundHeightAt(pos.x, pos.z, pos.y + 0.06, radius);
    if (pos.y <= top + 0.02 && vel.y <= 0) { pos.y = Math.max(pos.y, top); vel.y = 0; result.grounded = true; }
    if (wasGround && vel.y <= 0) snapToNearbyGround(pos, vel, radius, height, result);
  }

  if (result.grounded && result.landSpeed === undefined && wasGround === false && vel.y === 0 && opts.fallSpeed) result.landSpeed = opts.fallSpeed;
  result.speedXZ = Math.hypot(vel.x, vel.z);

  // keep inside outer playable bounds
  const B = 45.2;
  pos.x = clamp(pos.x, -B, B);
  pos.z = clamp(pos.z, -B, B);
  return result;
}

function tryStep(pos, nx, nz, radius, height) {
  // Use the surface at the destination, not a long probe ahead. This avoids
  // looking through several ramp slices and mistaking the next tread for a wall.
  const maxY = pos.y + STEP_HEIGHT;
  // groundHeightAt uses a slightly inset probe for edge stability. Step
  // collision must use the same full capsule radius as hitsAt instead.
  const top = groundHeightAt(nx, nz, maxY, radius / 0.9);
  if (top <= pos.y + 0.001 || top > maxY) return false;
  // Ignore other treads within one step when checking headroom; a genuine
  // wall or low ceiling still blocks the move.
  if (!hasHeadroom(nx, top + 0.01, nz, radius, height, top + STEP_HEIGHT)) return false;
  pos.y = top + 0.01;
  return true;
}

function snapToNearbyGround(pos, vel, radius, height, result) {
  if (vel.y > 0) return false;
  const top = groundHeightAt(pos.x, pos.z, pos.y + STEP_HEIGHT, radius / 0.9);
  if (top < pos.y - STEP_HEIGHT || top > pos.y + STEP_HEIGHT) return false;
  if (!hasHeadroom(pos.x, top + 0.01, pos.z, radius, height, top + STEP_HEIGHT)) return false;
  pos.y = top;
  vel.y = 0;
  result.grounded = true;
  return true;
}

function hasHeadroom(x, y, z, radius, height, ignoreBelowY) {
  const minY = y + 0.02;
  const maxY = y + height;
  for (const c of colliders) {
    if (c.maxY <= ignoreBelowY) continue;
    if (maxY <= c.minY || minY >= c.maxY) continue;
    if (circleOverlapsAABB(x, z, radius, c)) return false;
  }
  return true;
}

export function circleOverlapsAABB(x, z, r, c) {
  const cx = clamp(x, c.minX, c.maxX);
  const cz = clamp(z, c.minZ, c.maxZ);
  const dx = x - cx, dz = z - cz;
  return dx * dx + dz * dz < r * r - 1e-6;
}

/** True if the capsule (feet pos, radius r, height h) intersects any collider. */
export function hitsAt(x, y, z, radius = PLAYER_RADIUS, height = PLAYER_HEIGHT) {
  const minY = y + 0.02;
  const maxY = y + height;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (maxY <= c.minY || minY >= c.maxY) continue;
    if (circleOverlapsAABB(x, z, radius, c)) return true;
  }
  return false;
}

/** Highest walkable surface under the capsule within reach (+tolerance). */
export function groundHeightAt(x, z, maxY, radius = PLAYER_RADIUS) {
  let best = 0; // world floor
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.maxY > maxY) continue;
    if (c.maxY <= best) continue;
    if (circleOverlapsAABB(x, z, radius * 0.9, c)) best = c.maxY;
  }
  return best;
}

function highestTopAt(x, z, maxY, radius) {
  let best = null;
  for (const c of colliders) {
    if (c.maxY > maxY + 0.4) continue;
    if (circleOverlapsAABB(x, z, radius, c)) best = Math.max(best ?? -Infinity, c.maxY);
  }
  return best;
}

/** Walkability probe used by bot pathfinding (point check). */
export function walkableAt(x, z, clearance = 1.7) {
  // must be on a surface & have headroom
  const ground = groundHeightAt(x, z, 20, 0.3);
  if (hitsAt(x, ground + 0.1, z, 0.3, clearance)) return -1;
  return ground;
}

/** Ray vs world colliders. origin dir normalized. Returns {t, collider} or null. */
export function raycastWorld(ox, oy, oz, dx, dy, dz, maxDist = 200) {
  let best = null;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const t = rayAABB(ox, oy, oz, dx, dy, dz, c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ);
    if (t >= 0 && t < maxDist && (best === null || t < best.t)) best = { t, collider: c };
  }
  return best;
}

export function randomClearSpot(spawns, minDistFrom, minDist = 14) {
  const candidates = spawns.filter((s) => !minDistFrom || Math.hypot(s.x - minDistFrom.x, s.z - minDistFrom.z) > minDist);
  const pool = candidates.length ? candidates : spawns;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function surfaceNormalFromHit(ox, oy, oz, dx, dy, dz, t, collider) {
  const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
  const eps = 0.02;
  const n = _v.set(0, 0, 0);
  if (Math.abs(px - collider.minX) < eps) n.x = -1;
  else if (Math.abs(px - collider.maxX) < eps) n.x = 1;
  else if (Math.abs(py - collider.minY) < eps) n.y = -1;
  else if (Math.abs(py - collider.maxY) < eps) n.y = 1;
  else if (Math.abs(pz - collider.minZ) < eps) n.z = -1;
  else n.z = 1;
  return n.clone();
}
