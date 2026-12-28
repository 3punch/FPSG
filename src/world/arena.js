/* DUSK PROTOCOL — Arena: "SECTOR 07 — FOUNDRY"
 * A rebuilt symmetrical industrial arena: a rectangular outer catwalk, a
 * square reactor ring, straight bridges, container yards, stairs and ramps.
 * Everything is built
 * from box colliders so the whole map is ray/collide friendly. Vertical
 * traversal is grounded: launch pads and jumping are not used.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  box, plane, floorTexture, wallTexture, crateTexture, treadTexture, armorTexture, holoTexture, TAU,
} from '../core/utils.js';
import {
  ARENA_DATA, colliders, SPAWNS, PICKUP_SPOTS, POWERUP_SPOTS,
} from './arenaData.js';

export { colliders, SPAWNS, PICKUP_SPOTS, POWERUP_SPOTS } from './arenaData.js';

export const ARENA = { half: 46, height: 22 };

// The shared arrays are also imported by the server-safe physics module.
// buildArena below reconstructs the visual scene, then restores this canonical
// layout snapshot so browser and server collision data cannot drift apart.

export function clearColliders() { colliders.length = 0; }

export function addCollider(minX, minY, minZ, maxX, maxY, maxZ) {
  colliders.push({ minX, minY, minZ, maxX, maxY, maxZ });
}

function restoreSharedLayout() {
  colliders.splice(0, colliders.length, ...ARENA_DATA.colliders.map((c) => ({ ...c })));
  SPAWNS.splice(0, SPAWNS.length, ...ARENA_DATA.spawns.map((s) => ({ ...s })));
  PICKUP_SPOTS.splice(0, PICKUP_SPOTS.length, ...ARENA_DATA.pickups.map((p) => ({ ...p, pos: [...p.pos] })));
  POWERUP_SPOTS.splice(0, POWERUP_SPOTS.length, ...ARENA_DATA.powers.map((p) => ({ ...p, pos: [...p.pos] })));
}

export function addBoxCollider(mesh, pad = 0) {
  mesh.updateWorldMatrix(true, false);
  const b = new THREE.Box3().setFromObject(mesh);
  addCollider(b.min.x - pad, b.min.y, b.min.z - pad, b.max.x + pad, b.max.y, b.max.z + pad);
}

// Kept as an empty compatibility export for older tools. No launch pads are
// built; stairs and ramps are the only vertical traversal routes.
export const JUMP_PADS = [];
export const MINIMAP_RECTS = []; // { x, z, w, d, kind }

let scene = null;
let materials = null;

function mat(name, color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.35, ...opts });
}

export function buildArena(root, { restoreCanonical = true } = {}) {
  scene = root;
  clearColliders();
  SPAWNS.length = 0; PICKUP_SPOTS.length = 0; POWERUP_SPOTS.length = 0; JUMP_PADS.length = 0; MINIMAP_RECTS.length = 0;

  const floorTex = floorTexture();
  const wallTex = wallTexture();
  const crateTex = crateTexture();
  const treadTex = treadTexture();
  const armorTex = armorTexture();

  materials = {
    floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.93, metalness: 0.03, color: 0xa89f92 }),
    wall: new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.86, metalness: 0.06, color: 0x8d8579 }),
    crate: new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.7, metalness: 0.35 }),
    dark: mat('dark', 0x252c34, { roughness: 0.62, metalness: 0.4 }),
    steel: mat('steel', 0x475358, { roughness: 0.55, metalness: 0.35 }),
    tread: new THREE.MeshStandardMaterial({ map: treadTex, roughness: 0.78, metalness: 0.22, color: 0x565c62 }),
    rampSide: mat('rampSide', 0x2e343b, { roughness: 0.7, metalness: 0.28 }),
    armor: new THREE.MeshStandardMaterial({ map: armorTex, roughness: 0.68, metalness: 0.3, color: 0xb8bfc6 }),
    lightSteel: mat('lightSteel', 0x5c656d, { roughness: 0.55, metalness: 0.35 }),
    accent: mat('accent', 0xff8a2a, { emissive: 0xb8460a, emissiveIntensity: 0.55, roughness: 0.45 }),
    cyan: mat('cyan', 0x1fd8c0, { emissive: 0x0d7a6c, emissiveIntensity: 0.6, roughness: 0.35 }),

    rail: mat('rail', 0x232c36, { roughness: 0.4, metalness: 0.7 }),
  };

  buildGround();
  buildOuterWalls();
  buildCenter();
  buildCatwalks();
  buildContainers();
  buildRampsAndSteps();
  buildCeiling();
  buildDetails();
  buildLighting();
  buildSky();
  buildSpawns();
  buildPickupSpots();
  buildPowers();
  mergeStaticMeshes();
  if (restoreCanonical) restoreSharedLayout();

  return { colliders, SPAWNS, PICKUP_SPOTS, POWERUP_SPOTS, JUMP_PADS, MINIMAP_RECTS };
}

/* --------------------------------------------------------------- ground */
function buildGround() {
  const H = ARENA.half;
  const floor = plane(H * 2, H * 2, materials.floor);
  floor.position.y = 0;
  scene.add(floor);
  MINIMAP_RECTS.push({ x: 0, z: 0, w: H * 2, d: H * 2, kind: 'floor' });

  // danger-striped perimeter border
  const stripe = new THREE.MeshStandardMaterial({ color: 0x4a3620, roughness: 0.7, metalness: 0.3 });
  for (const [x, z, w, d] of [[0, H - 1.2, H * 2, 2.4], [0, -H + 1.2, H * 2, 2.4], [H - 1.2, 0, 2.4, H * 2], [-H + 1.2, 0, 2.4, H * 2]]) {
    const m = box(w, 0.06, d, stripe, x, 0.03, z);
    m.castShadow = false;
    scene.add(m);
  }
}

/* --------------------------------------------------------------- walls */
function buildOuterWalls() {
  const H = ARENA.half;
  const t = 2;
  const h = ARENA.height;
  const walls = [
    [0, -H - t / 2, H * 2 + t * 2, t],
    [0, H + t / 2, H * 2 + t * 2, t],
    [-H - t / 2, 0, t, H * 2],
    [H + t / 2, 0, t, H * 2],
  ];
  for (const [x, z, w, d] of walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials.wall);
    m.position.set(x, h / 2, z);
    m.receiveShadow = true;
    // material repeats based on size
    m.material = materials.wall.clone();
    m.material.map = m.material.map.clone();
    m.material.map.needsUpdate = true;
    m.material.map.repeat.set(Math.max(1, Math.round(w / 14)), Math.round(h / 5));
    scene.add(m);
    addCollider(x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2);
  }

  // wall trim strips (thin emissive lines, no blobs)
  const H2 = ARENA.half;
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xff9a3c, emissive: 0x9c4a08, emissiveIntensity: 0.6, roughness: 0.35 });
  const trimMat2 = new THREE.MeshStandardMaterial({ color: 0x45a8ff, emissive: 0x1250b0, emissiveIntensity: 0.55, roughness: 0.35 });
  for (const side of [-1, 1]) {
    for (const y of [7.2, 7.34]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(ARENA.half * 2 - 4, 0.12, 0.12), y > 7.3 ? trimMat2 : trimMat);
      bar.position.set(0, y, side * (H2 - 1.05));
      scene.add(bar);
      const bar2 = bar.clone();
      bar2.rotation.y = Math.PI / 2;
      bar2.position.set(side * (H2 - 1.05), y, 0);
      scene.add(bar2);
    }
  }

  // Upper window band. Each unit is a recessed dark housing with a warm glowing
  // pane set INSIDE the wall (never protruding, or its sides catch the key light
  // and read as flat orange blocks) plus mullion bars across the pane.
  const winHousing = new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.75, metalness: 0.3 });
  const winPane = new THREE.MeshStandardMaterial({ color: 0xffb069, emissive: 0xff9a48, emissiveIntensity: 0.62, roughness: 0.5 });
  const mullion = new THREE.MeshStandardMaterial({ color: 0x2b333c, roughness: 0.7, metalness: 0.45 });
  const face = H2 - 0.02;      // recessed just inside the wall plane
  for (const side of [-1, 1]) {
    for (let i = -4; i <= 4; i++) {
      for (const rot of [0, Math.PI / 2]) {
        const cx = rot === 0 ? side * face : i * 9.4;
        const cz = rot === 0 ? i * 9.4 : side * face;
        const group = new THREE.Group();
        group.position.set(cx, 10.2, cz);
        group.rotation.y = rot;

        const frame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.8, 0.12), winHousing);
        frame.position.z = -0.06;
        group.add(frame);
        const pane = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4, 0.05), winPane);
        pane.position.z = 0.01;
        group.add(pane);
        // mullions
        for (const mx of [-1.05, 0, 1.05]) {
          const mm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.4, 0.09), mullion);
          mm.position.set(mx, 0, 0.05);
          group.add(mm);
        }
        const mh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.09), mullion);
        mh.position.set(0, 0, 0.05);
        group.add(mh);
        scene.add(group);
      }
    }
  }
}

/* --------------------------------------------------------------- center */
function buildCenter() {
  // A square plaza keeps the collision surface honest: no hidden cylindrical
  // corners or stacked ring colliders around the reactor.
  const platformY = 1.6;
  const plat = box(16, platformY, 16, materials.tread, 0, platformY / 2, 0);
  plat.castShadow = true;
  plat.receiveShadow = true;
  scene.add(plat);
  addCollider(-8, 0, -8, 8, platformY, 8);
  MINIMAP_RECTS.push({ x: 0, z: 0, w: 16, d: 16, kind: 'platform' });

  // Inset deck plates and a hazard border retain the foundry look without
  // adding colliders for cosmetic details.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const plate = box(2.6, 0.04, 1.2, materials.lightSteel,
      Math.cos(a) * 5.6, platformY + 0.02, Math.sin(a) * 5.6, -a);
    scene.add(plate);
  }
  const hazMat = new THREE.MeshStandardMaterial({
    color: 0xffb347, emissive: 0xd06a10, emissiveIntensity: 0.5, roughness: 0.8,
  });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const seg = box(0.32, 0.012, 1.5, hazMat,
      Math.cos(a) * 9.6, 0.012, Math.sin(a) * 9.6, -a + Math.PI / 2);
    seg.castShadow = false;
    scene.add(seg);
  }

  // Reactor column and its emissive rings are visual landmarks; only the
  // column itself has a collision volume.
  const col = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 14, 20), materials.dark);
  col.position.y = 8.6;
  col.castShadow = true;
  scene.add(col);
  addCollider(-2.8, platformY, -2.8, 2.8, 16, 2.8);

  for (let i = 0; i < 5; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.45 - i * 0.06, 0.12, 8, 32), materials.accent);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 3.4 + i * 2.4;
    scene.add(ring);
  }
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffcf9a, emissive: 0xff7a20, emissiveIntensity: 2.1, roughness: 0.25,
  });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 9, 16), coreMat);
  core.position.y = 10;
  scene.add(core);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const rib = box(0.16, 8, 0.16, coreMat, Math.cos(a) * 1.3, 10, Math.sin(a) * 1.3);
    scene.add(rib);
  }

  const cableMat = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.7, metalness: 0.3 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 12, 5), cableMat);
    cable.position.set(Math.cos(a) * 4.2, 12, Math.sin(a) * 4.2);
    cable.rotation.z = Math.cos(a) * 0.28;
    cable.rotation.x = Math.sin(a) * 0.28;
    scene.add(cable);
  }
  const coreLight = new THREE.PointLight(0xff8a30, 26, 44, 2);
  coreLight.position.set(0, 10, 0);
  scene.add(coreLight);
}

/* --------------------------------------------------------------- ramps helper */
/** Builds a sloped ramp from (x1,z1)@y1 to (x2,z2)@y2 with the given width. */
function addRamp(x1, z1, x2, z2, width, y1, y2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.001) return;
  // The collision world is AABB-based. Keep every route axis-aligned so two
  // neighbouring ramp slices can never become overlapping diagonal boxes.
  if (Math.abs(dx) > 0.001 && Math.abs(dz) > 0.001) {
    throw new Error('Arena ramps must be axis-aligned for reliable collision.');
  }
  const alongX = Math.abs(dx) > Math.abs(dz);
  const rise = y2 - y1;
  const slope = Math.atan2(rise, len);
  const deckLen = Math.hypot(len, rise);
  const yaw = Math.atan2(dx, dz);

  // The visual deck is a real sloped mesh. Its centre is offset by half the
  // deck thickness so the walking surface meets y1/y2 at the endpoints.
  const ramp = new THREE.Group();
  // Compensate for the top face's thickness offset along the slope so the
  // visible walking surface meets both endpoint coordinates exactly.
  const thicknessOffset = 0.15 * Math.sin(slope);
  ramp.position.set(
    (x1 + x2) / 2 + (dx / len) * thicknessOffset,
    (y1 + y2) / 2 - 0.15 * Math.cos(slope),
    (z1 + z2) / 2 + (dz / len) * thicknessOffset,
  );
  // Yaw must be applied before the local slope rotation; XYZ would leave
  // X-axis ramps visually horizontal even though their colliders are correct.
  ramp.rotation.order = 'YXZ';
  ramp.rotation.y = yaw;
  ramp.rotation.x = -slope;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.3, deckLen), materials.tread);
  deck.castShadow = true;
  deck.receiveShadow = true;
  ramp.add(deck);

  for (const side of [-1, 1]) {
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, deckLen), materials.rampSide);
    stringer.position.set(side * (width / 2 - 0.14), -0.45, 0);
    stringer.castShadow = true;
    ramp.add(stringer);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, deckLen * 0.9), materials.accent);
    strip.position.set(side * (width / 2 - 0.1), 0.18, 0);
    ramp.add(strip);
  }
  const ribCount = Math.max(3, Math.round(len / 2.6));
  for (let i = 1; i < ribCount; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(width - 0.2, 0.16, 0.16), materials.rampSide);
    rib.position.set(0, -0.32, -deckLen / 2 + (i / ribCount) * deckLen);
    ramp.add(rib);
  }
  scene.add(ramp);

  // Collision is a set of exact, non-overlapping slices. Each slice is solid
  // below its own top, but adjacent slices never overlap in X or Z. Small rise
  // increments (<= 0.28m) stay comfortably below the player's step height.
  const steps = Math.max(1, Math.ceil(Math.abs(rise) / 0.28));
  const minY = Math.min(y1, y2) - 0.6;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const top = y1 + rise * t1;
    if (alongX) {
      const a = x1 + dx * t0;
      const b = x1 + dx * t1;
      addCollider(Math.min(a, b), minY, z1 - width / 2,
        Math.max(a, b), top, z1 + width / 2);
    } else {
      const a = z1 + dz * t0;
      const b = z1 + dz * t1;
      addCollider(x1 - width / 2, minY, Math.min(a, b),
        x1 + width / 2, top, Math.max(a, b));
    }
  }
  MINIMAP_RECTS.push({
    x: (x1 + x2) / 2, z: (z1 + z2) / 2,
    w: alongX ? len : width, d: alongX ? width : len, kind: 'ramp',
  });
}

/** Short, solid stair flights used for the central plaza entrances. */
function addStairFlight(x1, z1, x2, z2, width, y1, y2, steps = 6) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.001 || (Math.abs(dx) > 0.001 && Math.abs(dz) > 0.001)) return;
  const alongX = Math.abs(dx) > Math.abs(dz);
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const top = y1 + (y2 - y1) * t1;
    const a = (alongX ? x1 + dx * t0 : z1 + dz * t0);
    const b = (alongX ? x1 + dx * t1 : z1 + dz * t1);
    const cx = alongX ? (a + b) / 2 : x1;
    const cz = alongX ? z1 : (a + b) / 2;
    const w = alongX ? Math.abs(b - a) : width;
    const d = alongX ? width : Math.abs(b - a);
    const step = box(w, top, d, materials.tread, cx, top / 2, cz);
    step.castShadow = true;
    step.receiveShadow = true;
    scene.add(step);
    addCollider(cx - w / 2, 0, cz - d / 2, cx + w / 2, top, cz + d / 2);
    // A thin nosing makes each tread readable without adding a collider.
    const nose = box(alongX ? 0.08 : width, 0.035, alongX ? width : 0.08,
      materials.accent, alongX ? b : cx, top + 0.02, alongX ? cz : b);
    nose.castShadow = false;
    scene.add(nose);
  }
  MINIMAP_RECTS.push({
    x: (x1 + x2) / 2, z: (z1 + z2) / 2,
    w: alongX ? len : width, d: alongX ? width : len, kind: 'ramp',
  });
}

/* --------------------------------------------------------------- catwalks */
function buildCatwalks() {
  const y = 5.2;

  function deck(x, z, w, d, kind = 'catwalk') {
    const base = box(w, 0.34, d, materials.rampSide, x, y - 0.23, z);
    base.castShadow = true;
    base.receiveShadow = true;
    scene.add(base);
    // The tread overlay ends exactly at the collider's walking height (y).
    const top = box(w - 0.3, 0.06, d - 0.3, materials.tread, x, y - 0.03, z);
    top.receiveShadow = true;
    scene.add(top);
    addCollider(x - w / 2, y - 0.4, z - d / 2, x + w / 2, y, z + d / 2);
    MINIMAP_RECTS.push({ x, z, w, d, kind });

    const glow = box(w > d ? w - 1 : 0.07, 0.06, w > d ? 0.07 : d - 1,
      materials.accent, x, y - 0.42, z);
    glow.castShadow = false;
    scene.add(glow);
  }

  // Outer rectangular loop. North/south decks run through the corners; the
  // east/west decks meet them at the same height, forming a continuous route.
  deck(0, -24, 52, 4);
  deck(0, 24, 52, 4);
  deck(-24, 0, 4, 44);
  deck(24, 0, 4, 44);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    deck(sx * 24, sz * 24, 6, 6);
  }

  // A square inner reactor ring replaces the old approximate torus colliders.
  // Four rectangular decks overlap only at equal-height corners.
  deck(0, 6.5, 16, 3, 'ring');
  deck(0, -6.5, 16, 3, 'ring');
  deck(6.5, 0, 3, 16, 'ring');
  deck(-6.5, 0, 3, 16, 'ring');

  // Four straight radial bridges join the inner ring to the outer loop. They
  // terminate exactly at deck edges, so there are no floating or jump-only gaps.
  deck(0, 15, 3.2, 14, 'bridge');
  deck(0, -15, 3.2, 14, 'bridge');
  deck(15, 0, 14, 3.2, 'bridge');
  deck(-15, 0, 14, 3.2, 'bridge');

  // Supports stop below the walking surface. They remain solid on the floor,
  // but cannot become invisible walls across the catwalk itself.
  for (const [x, z] of [[-20, -24], [20, -24], [-20, 24], [20, 24],
    [-24, -18], [-24, 18], [24, -18], [24, 18]]) {
    const h = y - 0.4;
    const pillar = box(0.6, h, 0.6, materials.dark, x, h / 2, z);
    pillar.castShadow = true;
    scene.add(pillar);
    addCollider(x - 0.3, 0, z - 0.3, x + 0.3, h, z + 0.3);
  }

  // Outer guard rails have real collision, but stop well before the corners
  // and radial bridges so they never close a traversal route.
  const railMat = materials.rail;
  for (const [x, z, w, d] of [
    [0, -26, 36, 0.12], [0, 26, 36, 0.12],
    [-26, 0, 0.12, 36], [26, 0, 0.12, 36],
  ]) {
    const horizontal = w > d;
    const length = horizontal ? w : d;
    const lower = box(w, 0.1, d, railMat, x, y + 0.5, z);
    const upper = box(w, 0.06, d, railMat, x, y + 0.95, z);
    lower.castShadow = false;
    upper.castShadow = false;
    scene.add(lower, upper);
    addCollider(x - w / 2, y, z - d / 2, x + w / 2, y + 1, z + d / 2);
    for (let t = -length / 2 + 2; t < length / 2; t += 4) {
      const post = box(0.1, 0.95, 0.1, railMat,
        horizontal ? x + t : x, y + 0.475, horizontal ? z : z + t);
      post.castShadow = false;
      scene.add(post);
    }
  }
}

/* --------------------------------------------------------------- containers / cover */
function buildContainers() {
  // Axis-aligned cover keeps the visual box and collision box identical.
  const layout = [
    [-34, -12, 8, 3, 4], [-34, 12, 8, 3, 4],
    [34, -12, 8, 3, 4], [34, 12, 8, 3, 4],
    [-12, -34, 4, 5.5, 4], [12, -34, 4, 5.5, 4],
    [-12, 34, 4, 5.5, 4], [12, 34, 4, 5.5, 4],
    [-32, -20, 4, 4.5, 4], [32, 20, 4, 4.5, 4],
    [32, -20, 4, 4.5, 4], [-32, 20, 4, 4.5, 4],
  ];
  for (const [x, z, w, h, d] of layout) {
    const m = box(w, h, d, materials.crate, x, h / 2, z);
    scene.add(m);
    addBoxCollider(m);
    MINIMAP_RECTS.push({ x, z, w, d, kind: 'cover' });
    const strip = box(w * 0.9, 0.08, 0.12, materials.accent, x, h - 0.2, z + d / 2);
    strip.castShadow = false;
    scene.add(strip);
  }

  // Low cover leaves the cardinal stair entrances and all ramp lanes open.
  const barrelGeo = new THREE.CylinderGeometry(0.75, 0.85, 1.6, 12);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0xa4521a, roughness: 0.6, metalness: 0.4 });
  for (const [x, z] of [[-14, 0], [14, 0], [0, -14], [0, 14], [-6, 22], [6, -22], [-22, 6], [22, -6]]) {
    const b = new THREE.Mesh(barrelGeo, barrelMat);
    b.position.set(x, 0.8, z);
    b.castShadow = true;
    scene.add(b);
    addCollider(x - 0.85, 0, z - 0.85, x + 0.85, 1.6, z + 0.85);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.05, 6, 16), materials.accent);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, 1.3, z);
    scene.add(ring);
  }
}

/* ------------------------------------------------------- stairs & ramps */
function buildRampsAndSteps() {
  // Four wide, straight approaches terminate at the corner platforms. The
  // endpoints meet the 6m corner decks exactly; no jump or invisible gap.
  addRamp(-24, -40, -24, -27, 5, 0.02, 5.2);  // south-west
  addRamp(24, 40, 24, 27, 5, 0.02, 5.2);      // north-east
  addRamp(40, -24, 27, -24, 5, 0.02, 5.2);    // south-east
  addRamp(-40, 24, -27, 24, 5, 0.02, 5.2);    // north-west

  // Four short stair flights provide a second, gentle route onto the central
  // plaza. Six 0.27m rises keep both ascent and descent grounded.
  addStairFlight(0, 11.2, 0, 8, 4, 0.02, 1.6, 6);
  addStairFlight(0, -11.2, 0, -8, 4, 0.02, 1.6, 6);
  addStairFlight(11.2, 0, 8, 0, 4, 0.02, 1.6, 6);
  addStairFlight(-11.2, 0, -8, 0, 4, 0.02, 1.6, 6);
}

/* --------------------------------------------------------------- ceiling */
function buildCeiling() {
  const H = ARENA.half;
  const top = ARENA.height;
  const ceilTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#1a1e23'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      const v = 26 + Math.random() * 8;
      g.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
      g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 4;
      g.strokeRect(x * 128 + 2, y * 128 + 2, 124, 124);
      g.strokeStyle = 'rgba(255,200,150,.07)'; g.lineWidth = 2;
      g.strokeRect(x * 128 + 9, y * 128 + 9, 110, 110);
    }
    // grime streaks
    for (let i = 0; i < 14; i++) {
      g.fillStyle = `rgba(0,0,0,${0.06 + Math.random() * 0.1})`;
      g.fillRect(Math.random() * 256, 0, 3 + Math.random() * 8, 256);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(10, 10);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const ceilMat = new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 0.9, metalness: 0.1, color: 0x8a939e, side: THREE.DoubleSide, emissive: 0x2a3138, emissiveIntensity: 1.5 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(H * 2 + 14, H * 2 + 14), ceilMat);
  ceil.rotation.x = -Math.PI / 2;
  ceil.position.y = top;
  ceil.receiveShadow = true;
  scene.add(ceil);

  // structural I-beams across the ceiling
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.6, metalness: 0.5 });
  for (let i = -2; i <= 2; i++) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(H * 2, 0.9, 0.55), beamMat);
    beam.position.set(0, top - 0.55, i * 17);
    scene.add(beam);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.9, H * 2), beamMat);
    beam2.position.set(i * 17, top - 0.55, 0);
    scene.add(beam2);
    // longitudinal ribs
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.35, H * 2), beamMat);
    rib.position.set(i * 8.5, top - 0.2, 0);
    scene.add(rib);
  }

  // long glowing light strips along the ceiling (industrial fluorescent)
  const stripMat = new THREE.MeshStandardMaterial({ color: 0xf5c98c, emissive: 0xffa952, emissiveIntensity: 0.62, roughness: 0.45 });
  for (let i = -2; i <= 2; i++) {
    for (const dz of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(H * 2 - 14, 0.16, 0.85), stripMat);
      strip.position.set(0, top - 0.95, i * 17 + dz * 0.4);
      scene.add(strip);
    }
  }
  for (let i = -2; i <= 2; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, H * 2 - 14), stripMat);
    strip.position.set(i * 17, top - 0.95, 0);
    scene.add(strip);
  }

  // hanging lamp housings with warm bulbs
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x2a2723, roughness: 0.5, metalness: 0.6 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xffe0b0, emissive: 0xffbe7a, emissiveIntensity: 1.25, roughness: 0.2 });
  for (const [x, z] of [[-16, -16], [16, 16], [16, -16], [-16, 16], [0, 0]]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.2, 5), housingMat);
    cord.position.set(x, top - 1.9, z);
    scene.add(cord);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.9, 14, 1, true), housingMat);
    shade.position.set(x, top - 3.5, z);
    scene.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), bulbMat);
    bulb.position.set(x, top - 3.9, z);
    scene.add(bulb);
  }
}

/* --------------------------------------------------------------- detail props */
function buildDetails() {
  const H = ARENA.half;
  // hanging holo signs near walls
  const signs = [
    { pos: [0, 9, -H + 1], lines: ['SECTOR 07', 'FOUNDRY · AUTHORIZED ONLY'], color: '#ff9a3c', w: 22 },
    { pos: [0, 9, H - 1], lines: ['DUSK PROTOCOL', 'STAY SHARP. STAY ALIVE.'], color: '#38e1c6', w: 22, rot: Math.PI },
    { pos: [-H + 1, 9, 0], lines: ['REACTOR', 'CORE · DO NOT BREACH'], color: '#ff9a3c', w: 20, rot: Math.PI / 2 },
    { pos: [H - 1, 9, 0], lines: ['EXIT →', 'HOSTILES INBOUND'], color: '#45a8ff', w: 20, rot: -Math.PI / 2 },
  ];
  for (const s of signs) {
    const t = holoTexture(s.lines, s.color);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.w * 0.25), new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(...s.pos);
    m.rotation.y = s.rot ?? 0;
    scene.add(m);
  }

  // ceiling is built in buildCeiling()
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffdcb4, emissive: 0xffc488, emissiveIntensity: 1.05, roughness: 0.4 });
  // Recessed ceiling panels: a dark housing with a soft glowing inset, so they
  // read as fixtures rather than floating orange squares.
  const housingDark = new THREE.MeshStandardMaterial({ color: 0x232a31, roughness: 0.7, metalness: 0.4 });
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    if (i * i + j * j > 6) continue;
    const px = i * 15, pz = j * 15, py = ARENA.height - 1.15;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.34, 3.1), housingDark);
    frame.position.set(px, py, pz);
    scene.add(frame);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.1, 2.5), lampMat);
    lamp.position.set(px, py - 0.2, pz);
    scene.add(lamp);
    // four hangers up to the ceiling deck
    for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) {
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.9, 0.07), housingDark);
      rod.position.set(px + dx, py + 0.62, pz + dz);
      scene.add(rod);
    }
  }

  // (no transparent volumetric props — they cost fillrate on every frame)
  // pipes along walls
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.5, metalness: 0.5 });
  for (const side of [-1, 1]) {
    for (const y of [4.2, 4.9]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, H * 2 - 8, 8), pipeMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, y, side * (H - 0.55));
      scene.add(pipe);
      const pipe2 = pipe.clone(); pipe2.rotation.set(Math.PI / 2, 0, 0); pipe2.position.set(side * (H - 0.55), y, 0);
      scene.add(pipe2);
      for (let bi = -3; bi <= 3; bi++) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 0.14), pipeMat);
        bracket.position.set(bi * 12, y, side * (H - 0.92));
        scene.add(bracket);
        const bracket2 = bracket.clone();
        bracket2.rotation.y = Math.PI / 2;
        bracket2.position.set(side * (H - 0.92), y, bi * 12);
        scene.add(bracket2);
      }
    }
  }

  // floor emissive rune strips (navigation guides)
  const stripMat = new THREE.MeshStandardMaterial({ color: 0xff9a3c, emissive: 0xff7a10, emissiveIntensity: 1.0, roughness: 0.3 });
  for (const [x, z, w, d] of [[0, -12, 0.2, 8], [0, 12, 0.2, 8], [-12, 0, 8, 0.2], [12, 0, 8, 0.2]]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), stripMat);
    s.position.set(x, 0.012, z);
    scene.add(s);
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(6.4, 6.55, 64), stripMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.013;
  scene.add(ring);
}

/* --------------------------------------------------------------- lighting */
function buildLighting() {
  // Low light count on purpose: each PointLight costs a full pass per material.
  const hemi = new THREE.HemisphereLight(0xdfeaf7, 0x6a5240, 1.35);
  scene.add(hemi);
  const amb = new THREE.AmbientLight(0x6a7c92, 0.55);
  scene.add(amb);

  // Key light chosen so the huge catwalk decks don't black out the floor:
  // a steep, slightly offset sun gives short readable shadows.
  const sun = new THREE.DirectionalLight(0xfff2e0, 1.95);
  sun.position.set(9, 40, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  const d = ARENA.half + 8;
  Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 1, far: 130 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  // fill from the opposite side, no shadows → lifts all the dark zones
  const fill = new THREE.DirectionalLight(0xbfd8ff, 0.7);
  fill.position.set(-24, 26, -20);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xff9a5c, 0.5);
  rim.position.set(30, 8, -34);
  scene.add(rim);

  // single warm key light above the reactor (no shadows = cheap)
  const key = new THREE.PointLight(0xffb060, 52, 70, 2);
  key.position.set(0, 14, 0);
  scene.add(key);

  // low-intensity upward bounce so ceiling + overhangs are not pitch black
  const bounce = new THREE.DirectionalLight(0xffd9b0, 0.3);
  bounce.position.set(0, -8, 0);
  bounce.target.position.set(0, 20, 0);
  scene.add(bounce, bounce.target);

  scene.fog = new THREE.FogExp2(0x1a2430, 0.005);
}

/* --------------------------------------------------------------- spawns & spots */
function buildSpawns() {
  // Keep spawn points in open floor lanes, away from cover and ramp entries.
  const ring = [
    [-36, -36], [0, -38], [36, -36],
    [40, -18], [40, 12], [34, 36],
    [0, 38], [-34, 36],
    [-40, 12], [-40, -18],
    [-16, -30], [16, 30], [-30, 16], [28, -16],
    [-38, 0], [38, 0],
  ];
  for (const [x, z] of ring) {
    // Face the arena centre so the player always deploys looking at the action.
    const yaw = Math.atan2(x, z);
    SPAWNS.push({ x, z, ry: yaw });
  }
}

function buildPickupSpots() {
  PICKUP_SPOTS.push(
    { pos: [-41, 0, 0], kind: 'titap' },
    { pos: [41, 0, 0], kind: 'titap' },
    { pos: [0, 0, -41], kind: 'armor' },
    { pos: [0, 0, 41], kind: 'armor' },
    { pos: [-24, 5.2, 13], kind: 'saqe' },
    { pos: [24, 5.2, -13], kind: 'saqe' },
    { pos: [13, 5.2, 24], kind: 'armor' },
    { pos: [-13, 5.2, -24], kind: 'armor' },
    { pos: [-24, 5.2, -13], kind: 'titap' },
    { pos: [24, 5.2, 13], kind: 'health' },
    { pos: [-13, 5.2, 24], kind: 'armor' },
    { pos: [13, 5.2, -24], kind: 'armor' },
    { pos: [-16, 0, -16], kind: 'health' },
    { pos: [16, 0, 16], kind: 'health' },
    { pos: [-16, 0, 16], kind: 'armor' },
    { pos: [16, 0, -16], kind: 'armor' },
  );
}

function buildPowers() {
  POWERUP_SPOTS.push(
    { pos: [5, 1.65, 0], kind: 'amp' },
    { pos: [-38, 0, -38], kind: 'speed' },
    { pos: [38, 0, 38], kind: 'speed' },
    { pos: [38, 0, -38], kind: 'vision' },
    { pos: [-38, 0, 38], kind: 'vision' },
    { pos: [0, 5.25, 24], kind: 'amp' },
    { pos: [0, 5.25, -24], kind: 'shield' },
    { pos: [-24, 5.25, 24], kind: 'shield' },
  );
}

/**
 * Bake all opaque, non-instanced static geometry into one mesh per material.
 * Draw calls drop from ~400 to ~15 which is the single biggest perf win on web.
 */
function mergeStaticMeshes() {
  const buckets = new Map();
  const toRemove = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o === scene) return;
    if (o.userData.dynamic) return;
    // tag for debug: keep the source name on the merged mesh
    o.userData.mergeSource = o.userData.mergeSource || o.name || '';
    // Planes (floor/ceiling) keep their own mesh: merging them with boxes can flip normals
    if (o.geometry.type === 'PlaneGeometry') return;
    const m = o.material;
    if (!m || Array.isArray(m) || m.transparent) return;
    if (o.geometry.index === null && m.vertexColors) return;
    const key = m.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: m, geos: [] });
    const geo = o.geometry.clone();
    // normalise attributes (all our geos have position/normal/uv)
    if (!geo.attributes.uv) {
      const count = geo.attributes.position.count;
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    geo.applyMatrix4(o.matrixWorld);
    buckets.get(key).geos.push(geo);
    toRemove.push(o);
  });
  for (const o of toRemove) o.parent?.remove(o);
  for (const { mat, geos } of buckets.values()) {
    if (!geos.length) continue;
    // split into chunks to avoid 65k index limits
    const CHUNK = 500;
    for (let i = 0; i < geos.length; i += CHUNK) {
      const part = geos.slice(i, i + CHUNK);
      const merged = part.length === 1 ? part[0] : mergeGeometries(part, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.userData.baked = true;
      scene.add(mesh);
      part.forEach((g) => { if (merged !== g) g.dispose(); });
    }
  }
}

/* --------------------------------------------------------------- sky & beams */
function buildSky() {
  // gradient sky dome
  const geo = new THREE.SphereGeometry(220, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x04060a) }, bottom: { value: new THREE.Color(0x0d141c) }, horizon: { value: new THREE.Color(0x8a4a22) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 top; uniform vec3 bottom; uniform vec3 horizon; varying vec3 vP;
      void main(){
        float h = clamp(vP.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 c = mix(bottom, top, smoothstep(0.52, 0.95, h));
        c += horizon * pow(1.0 - abs(vP.y), 14.0) * 0.85;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  scene.add(sky);

}

export function disposeArena() {
  // traverse and free geometries/materials on teardown
  scene?.traverse((o) => {
    if (o.isMesh || o.isSprite) {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) { m?.map?.dispose?.(); m?.dispose?.(); }
    }
  });
}
