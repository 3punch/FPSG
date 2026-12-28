/* DUSK PROTOCOL — Arena: "SECTOR 07 — FOUNDRY"
 * A symmetrical industrial arena: raised catwalks, a central reactor tower,
 * container yards, jump pads, ramps, bridges and pickups. Everything is
 * built from box colliders so the whole map is ray/collide friendly.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  box, plane, floorTexture, wallTexture, crateTexture, treadTexture, armorTexture, holoTexture, TAU,
} from '../core/utils.js';

export const ARENA = { half: 46, height: 22 };

// colliders: { minX,minY,minZ,maxX,maxY,maxZ }
export const colliders = [];

export function clearColliders() { colliders.length = 0; }

export function addCollider(minX, minY, minZ, maxX, maxY, maxZ) {
  colliders.push({ minX, minY, minZ, maxX, maxY, maxZ });
}

export function addBoxCollider(mesh, pad = 0) {
  mesh.updateWorldMatrix(true, false);
  const b = new THREE.Box3().setFromObject(mesh);
  addCollider(b.min.x - pad, b.min.y, b.min.z - pad, b.max.x + pad, b.max.y, b.max.z + pad);
}

export const SPAWNS = [];
export const PICKUP_SPOTS = [];
export const POWERUP_SPOTS = [];
export const JUMP_PADS = [];
export const MINIMAP_RECTS = []; // { x, z, w, d, kind }

let scene = null;
let materials = null;

function mat(name, color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.35, ...opts });
}

export function buildArena(root) {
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
  buildRampsAndPads();
  buildCeiling();
  buildDetails();
  buildLighting();
  buildSky();
  buildSpawns();
  buildPickupSpots();
  buildPowers();
  mergeStaticMeshes();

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
  // central reactor base with 4 corner pillars
  const baseMat = materials.tread;
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(8, 9, 1.6, 32), baseMat);
  plat.position.y = 0.8;
  plat.castShadow = true; plat.receiveShadow = true;
  scene.add(plat);
  addCollider(-8, 0, -8, 8, 1.6, 8);
  MINIMAP_RECTS.push({ x: 0, z: 0, w: 16, d: 16, kind: 'platform' });

  // stair ring around base (4 short steps so it's trivially climbable)
  for (let i = 0; i < 3; i++) {
    const r = 10.4 - i * 0.8;
    const h = 0.4 + i * 0.4;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.8, h, 32, 1, false), materials.tread);
    ring.position.y = h / 2;
    ring.receiveShadow = true; ring.castShadow = true;
    scene.add(ring);
    addCollider(-r, 0, -r, r, h, r);
  }

  // reactor column with emissive rings
  const col = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 14, 20), materials.dark);
  col.position.y = 8.6;
  col.castShadow = true;
  scene.add(col);
  addCollider(-2.8, 1.6, -2.8, 2.8, 16, 2.8);

  for (let i = 0; i < 5; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.45 - i * 0.06, 0.12, 8, 32), materials.accent);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 3.4 + i * 2.4;
    scene.add(ring);
  }
  const coreMat = new THREE.MeshStandardMaterial({ color: 0xffcf9a, emissive: 0xff7a20, emissiveIntensity: 2.1, roughness: 0.25 });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 9, 16), coreMat);
  core.position.y = 10;
  scene.add(core);
  // glowing core ribs
  for (let i = 0; i < 8; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.16, 8, 0.16), coreMat);
    const a = (i / 8) * TAU;
    rib.position.set(Math.cos(a) * 1.3, 10, Math.sin(a) * 1.3);
    scene.add(rib);
  }
  // hazard markings around the platform
  const hazMat = new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xd06a10, emissiveIntensity: 0.5, roughness: 0.8 });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.012, 1.5), hazMat);
    seg.position.set(Math.cos(a) * 9.6, 0.012, Math.sin(a) * 9.6);
    seg.rotation.y = -a + Math.PI / 2;
    scene.add(seg);
  }
  // reactor gantry cables
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.7, metalness: 0.3 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 12, 5), cableMat);
    cable.position.set(Math.cos(a) * 4.2, 12, Math.sin(a) * 4.2);
    cable.rotation.z = Math.cos(a) * 0.28;
    cable.rotation.x = Math.sin(a) * 0.28;
    scene.add(cable);
  }
  // platform deck plating detail
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.04, 1.2), materials.lightSteel);
    plate.position.set(Math.cos(a) * 5.6, 1.62, Math.sin(a) * 5.6);
    plate.rotation.y = -a;
    scene.add(plate);
  }
  const coreLight = new THREE.PointLight(0xff8a30, 26, 44, 2);
  coreLight.position.set(0, 10, 0);
  scene.add(coreLight);

  // inner walkway ring around the reactor at catwalk height (y = 5.2)
  const y = 5.2;
  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(6.7, 1.6, 6, 40), materials.steel);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.scale.set(1, 1, 0.13);
  ringMesh.position.y = y - 0.16;
  ringMesh.receiveShadow = true;
  ringMesh.castShadow = true;
  scene.add(ringMesh);
  // approximate ring collider with 16 boxes
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const r = 6.7;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    addCollider(cx - 1.4, y - 0.3, cz - 1.4, cx + 1.4, y, cz + 1.4);
  }
  const railRing = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.05, 6, 64), materials.cyan);
  railRing.rotation.x = Math.PI / 2; railRing.position.y = y + 0.9;
  scene.add(railRing);
  MINIMAP_RECTS.push({ x: 0, z: 0, w: 16, d: 16, kind: 'ring' });

  // 4 support arms from the ring walkway down to the platform
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.6, 0.6), materials.dark);
    arm.position.set(Math.cos(a) * 6, 3.4, Math.sin(a) * 6);
    arm.castShadow = true;
    scene.add(arm);
  }
}

/* --------------------------------------------------------------- ramps helper */
/** Builds a sloped ramp from (x1,z1)@y1 to (x2,z2)@y2 with the given width. */
function addRamp(x1, z1, x2, z2, width, y1, y2) {
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const rise = y2 - y1;
  const slope = Math.atan2(rise, len);
  const deckMat = materials.tread;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.35, Math.hypot(len, rise)), deckMat);
  deck.position.set((x1 + x2) / 2, (y1 + y2) / 2 - 0.14, (z1 + z2) / 2);
  deck.rotation.y = Math.atan2(dx, dz);
  deck.rotation.x = -slope;
  deck.castShadow = true; deck.receiveShadow = true;
  scene.add(deck);

  // Closed stringer walls under the deck: they follow the SAME slope as the
  // deck, so the ramp reads as a solid steel structure instead of a floating
  // wedge (and never pokes out as a stray dark plane).
  const deckLen = Math.hypot(len, rise);
  for (const sgn of [-1, 1]) {
    const stringer = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.9, deckLen),
      materials.rampSide
    );
    stringer.position.set(
      (x1 + x2) / 2 + Math.cos(Math.atan2(dx, dz)) * sgn * (width / 2 - 0.14),
      (y1 + y2) / 2 - 0.6,
      (z1 + z2) / 2 - Math.sin(Math.atan2(dx, dz)) * sgn * (width / 2 - 0.14)
    );
    stringer.rotation.y = Math.atan2(dx, dz);
    stringer.rotation.x = -slope;
    stringer.castShadow = true;
    scene.add(stringer);
  }
  // cross ribs at intervals under the deck
  const ribCount = Math.max(3, Math.round(len / 2.6));
  for (let i = 1; i < ribCount; i++) {
    const t = i / ribCount;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(width - 0.2, 0.16, 0.16), materials.rampSide);
    rib.position.set(x1 + dx * t, y1 + rise * t - 0.42, z1 + dz * t);
    rib.rotation.y = Math.atan2(dx, dz);
    scene.add(rib);
  }

  // Stepped colliders: each step collider is a thin vertical slab whose TOP
  // is the ramp surface at that slice, sitting on the ground (not floating),
  // so it can be walked up and never forms an invisible full-height wall.
  const steps = Math.max(4, Math.ceil(Math.abs(rise) / 0.42));
  const ux = dx / len, uz = dz / len;
  const ax = Math.abs(ux), az = Math.abs(uz);
  const hw = width / 2, hl = len / steps / 2 + 0.05;
  for (let s = 0; s < steps; s++) {
    const t0 = s / steps, t1 = (s + 1) / steps;
    const tm = (t0 + t1) / 2;
    const cx = x1 + dx * tm, cz = z1 + dz * tm;
    const hTop = y1 + rise * t1 + 0.02;
    const ex = hw * az + hl * ax;
    const ez = hw * ax + hl * az;
    addCollider(cx - ex, Math.min(y1, y2) - 0.6, cz - ez, cx + ex, hTop, cz + ez);
  }

  // side lights (small emissive strips)
  const lightMat = materials.accent;
  for (const s of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, Math.hypot(len, rise) * 0.9), lightMat);
    const px = (x1 + x2) / 2 + Math.cos(Math.atan2(dx, dz)) * s * (width / 2 - 0.1);
    const pz = (z1 + z2) / 2 - Math.sin(Math.atan2(dx, dz)) * s * (width / 2 - 0.1);
    strip.position.set(px, (y1 + y2) / 2 + 0.08, pz);
    strip.rotation.y = Math.atan2(dx, dz);
    strip.rotation.x = -slope;
    scene.add(strip);
  }
}

/* --------------------------------------------------------------- catwalks */
function buildCatwalks() {
  const y = 5.2;
  const mat = materials.rampSide;

  const segments = [
    [0, -24, 52, 4],
    [0, 24, 52, 4],
    [-24, 0, 4, 44],
    [24, 0, 4, 44],
  ];
  for (const [x, z, w, d] of segments) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), mat);
    deck.position.set(x, y - 0.2, z);
    deck.castShadow = true; deck.receiveShadow = true;
    scene.add(deck);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w - 0.3, 0.06, d - 0.3), materials.tread);
    top.position.set(x, y + 0.01, z);
    top.receiveShadow = true;
    scene.add(top);

    // underside truss: cross bracing so the deck is not a plain black slab from below
    const span = w > d ? w : d;
    const depth = w > d ? d : w;
    const along = w > d ? 'x' : 'z';
    const bays = Math.max(4, Math.round(span / 5));
    for (let b = 0; b <= bays; b++) {
      const t = -span / 2 + (b / bays) * span;
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(along === 'x' ? 0.16 : depth - 0.4, 0.5, along === 'x' ? depth - 0.4 : 0.16),
        materials.rampSide
      );
      rib.position.set(along === 'x' ? x + t : x, y - 0.62, along === 'x' ? z : z + t);
      rib.castShadow = true;
      scene.add(rib);
    }
    // two longitudinal stringers + hazard light
    for (const sgn of [-1, 1]) {
      const str = new THREE.Mesh(
        new THREE.BoxGeometry(along === 'x' ? span : 0.14, 0.22, along === 'x' ? 0.14 : span),
        materials.rampSide
      );
      str.position.set(along === 'x' ? x : x + sgn * (depth / 2 - 0.3), y - 0.5, along === 'x' ? z + sgn * (depth / 2 - 0.3) : z);
      scene.add(str);
    }
    const underGlow = new THREE.Mesh(
      new THREE.BoxGeometry(along === 'x' ? span - 1 : 0.07, 0.06, along === 'x' ? 0.07 : span - 1),
      materials.accent
    );
    underGlow.position.set(x, y - 0.42, z);
    scene.add(underGlow);
    addCollider(x - w / 2, y - 0.4, z - d / 2, x + w / 2, y, z + d / 2);
    MINIMAP_RECTS.push({ x, z, w, d, kind: 'catwalk' });

    // support pillars
    for (const s of [-1, 1]) {
      const px = w > d ? x + s * (w / 2 - 2) : x;
      const pz = w > d ? z : z + s * (d / 2 - 2);
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.7, y, 0.7), materials.dark);
      pillar.position.set(px, y / 2, pz);
      pillar.castShadow = true;
      scene.add(pillar);
      addCollider(px - 0.35, 0, pz - 0.35, px + 0.35, y, pz + 0.35);
    }

    // inner guard rail + glow strip
    const rx = w > d ? x : x > 0 ? x - w / 2 + 0.12 : x + w / 2 - 0.12;
    const rz = w > d ? (z > 0 ? z - d / 2 + 0.12 : z + d / 2 - 0.12) : z;
    const rw = w > d ? w : 0.2, rd = w > d ? 0.2 : d;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.9, rd), new THREE.MeshStandardMaterial({ color: 0x1c232c, roughness: 0.5, metalness: 0.6 }));
    bar.position.set(rx, y + 0.45, rz);
    scene.add(bar);
    const rail2 = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.05, rd), materials.accent);
    rail2.position.set(rx, y + 0.92, rz);
    scene.add(rail2);
    addCollider(rx - rw / 2, y, rz - rd / 2, rx + rw / 2, y + 1.0, rz + rd / 2);
  }

  // corner platforms joining the ring segments
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.4, 6.2), mat);
    deck.position.set(sx * 24, y - 0.2, sz * 24);
    deck.castShadow = true; deck.receiveShadow = true;
    scene.add(deck);
    const ctop = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.06, 5.9), materials.tread);
    ctop.position.set(sx * 24, y + 0.01, sz * 24);
    ctop.receiveShadow = true;
    scene.add(ctop);
    addCollider(sx * 24 - 3.1, y - 0.4, sz * 24 - 3.1, sx * 24 + 3.1, y, sz * 24 + 3.1);
    const glow = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.35, 24), materials.cyan);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(sx * 24, y + 0.01, sz * 24);
    scene.add(glow);
    MINIMAP_RECTS.push({ x: sx * 24, z: sz * 24, w: 6.2, d: 6.2, kind: 'catwalk' });
  }

  // 4 bridges from catwalk ring to inner reactor ring
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const cx = Math.cos(a) * 15.6, cz = Math.sin(a) * 15.6;
    const alongX = i % 2 === 1;
    const w = alongX ? 13.6 : 2.6;
    const d = alongX ? 2.6 : 13.6;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), mat);
    bridge.position.set(cx, y - 0.15, cz);
    bridge.castShadow = true; bridge.receiveShadow = true;
    scene.add(bridge);
    addCollider(cx - w / 2, y - 0.3, cz - d / 2, cx + w / 2, y, cz + d / 2);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.03, d + 0.1), materials.cyan);
    glow.position.set(cx, y - 0.005, cz);
    scene.add(glow);
    MINIMAP_RECTS.push({ x: cx, z: cz, w, d, kind: 'bridge' });
  }
}

/* --------------------------------------------------------------- containers / cover */
function buildContainers() {
  const layout = [
    // x, z, w, h, d, ry
    [-31, -10, 9, 3, 4, 0],
    [-31, 10, 9, 3, 4, 0],
    [31, -10, 9, 3, 4, 0],
    [31, 10, 9, 3, 4, 0],
    [-14, -33, 4, 5.5, 4, 0],
    [14, -33, 4, 5.5, 4, 0],
    [-14, 33, 4, 5.5, 4, 0],
    [14, 33, 4, 5.5, 4, 0],
    [-30, -30, 5, 2.6, 5, Math.PI / 4],
    [30, 30, 5, 2.6, 5, Math.PI / 4],
    [-30, 30, 5, 2.6, 5, -Math.PI / 4],
    [30, -30, 5, 2.6, 5, -Math.PI / 4],
    [-8, -14, 4.2, 2.2, 4.2, 0],
    [8, 14, 4.2, 2.2, 4.2, 0],
  ];
  for (const [x, z, w, h, d, ry] of layout) {
    const m = box(w, h, d, materials.crate, x, h / 2, z, ry);
    scene.add(m);
    addBoxCollider(m);
    MINIMAP_RECTS.push({ x, z, w: Math.abs(w * Math.cos(ry)) + Math.abs(d * Math.sin(ry)), d: Math.abs(w * Math.sin(ry)) + Math.abs(d * Math.cos(ry)), kind: 'cover' });
    // hazard light strip
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.08, 0.12), materials.accent);
    strip.position.set(x, h - 0.2, z + (d / 2) * Math.cos(ry));
    strip.rotation.y = ry;
    scene.add(strip);
  }

  // tall sniper towers in mid lanes (N/S)
  for (const [x, z] of [[-22, -18], [22, 18], [22, -18], [-22, 18]]) {
    const tower = box(4.4, 6.2, 4.4, materials.armor, x, 3.1, z);
    scene.add(tower);
    addBoxCollider(tower);
    MINIMAP_RECTS.push({ x, z, w: 4.4, d: 4.4, kind: 'cover' });
    const cap = box(5.2, 0.4, 5.2, materials.steel, x, 6.4, z);
    scene.add(cap);
    addBoxCollider(cap);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.1, 4.5), materials.cyan);
    glow.position.set(x, 6.65, z);
    scene.add(glow);
  }

  // low waist-high cover barrels near center
  const barrelGeo = new THREE.CylinderGeometry(0.75, 0.85, 1.6, 12);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0xa4521a, roughness: 0.6, metalness: 0.4 });
  for (const [x, z] of [[-13, 0], [13, 0], [0, -13], [0, 13], [-6, 22], [6, -22], [-22, 6], [22, -6]]) {
    const b = new THREE.Mesh(barrelGeo, barrelMat);
    b.position.set(x, 0.8, z);
    b.castShadow = true;
    scene.add(b);
    addCollider(x - 0.85, 0, z - 0.85, x + 0.85, 1.6, z + 0.85);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.05, 6, 16), materials.accent);
    ring.rotation.x = Math.PI / 2; ring.position.set(x, 1.3, z);
    scene.add(ring);
  }
}

/* --------------------------------------------------------------- ramps & jump pads */
function buildRampsAndPads() {
  // Ramps up to the catwalk ring. They hug the side walls so the four main
  // approach lanes stay open, and they are narrow (5m) to keep sightlines.
  addRamp(-41, -34, -41, -22, 5, 0.02, 5.2);      // west wall → south catwalk
  addRamp(41, 34, 41, 22, 5, 0.02, 5.2);          // east wall → north catwalk
  addRamp(-34, 41, -22, 41, 5, 0.02, 5.2);        // south wall → west catwalk
  addRamp(34, -41, 22, -41, 5, 0.02, 5.2);        // north wall → east catwalk

  // helical steps from the platform (y=1.6) up to the reactor walkway ring (y=5.2)
  const steps = 14;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const ang = -Math.PI * 0.95 + t * Math.PI * 1.4;
    const r = 10.3 - t * 1.1;
    const h = 1.6 + (i + 1) * 0.26;
    const cx = Math.cos(ang) * r, cz = Math.sin(ang) * r;
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.4, 2.5), materials.steel);
    step.position.set(cx, h, cz);
    step.rotation.y = -ang;
    step.castShadow = true; step.receiveShadow = true;
    scene.add(step);
    addCollider(cx - 1.55, h - 0.4, cz - 1.55, cx + 1.55, h, cz + 1.55);
  }

  // launch pads: throw players up to catwalk height
  const pads = [
    [-20, -10, 13.5], [20, 10, 13.5], [-20, 10, 13.5], [20, -10, 13.5],
  ];
  for (const [x, z, power] of pads) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.9, 0.3, 20), materials.dark);
    base.position.set(x, 0.15, z);
    scene.add(base);
    const padTop = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.12, 20), new THREE.MeshStandardMaterial({ color: 0x2bffd9, emissive: 0x14ffd0, emissiveIntensity: 1.3, roughness: 0.2 }));
    padTop.position.set(x, 0.33, z);
    scene.add(padTop);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.9, 4), materials.accent);
    arrow.position.set(x, 1.0, z);
    scene.add(arrow);
    JUMP_PADS.push({ x, z, power, mesh: arrow });
  }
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
  const ring = [
    [-32, -38], [0, -39], [32, -38],
    [39, 0], [32, 38], [0, 39],
    [-32, 38], [-39, 0],
    [-38, -38], [38, 38], [38, -38], [-38, 38],
    [-14, -28], [14, 28], [-28, 14], [28, -14],
  ];
  for (const [x, z] of ring) {
    // face the arena centre so the player always deploys looking at the action
    const yaw = Math.atan2(x, z); // faces the arena centre
    SPAWNS.push({ x, z, ry: yaw });
  }
}

function buildPickupSpots() {
  PICKUP_SPOTS.push(
    { pos: [-41, 0, 0], kind: 'health' },
    { pos: [41, 0, 0], kind: 'health' },
    { pos: [0, 0, -41], kind: 'armor' },
    { pos: [0, 0, 41], kind: 'armor' },
    { pos: [-24, 5.2, 13], kind: 'health' },
    { pos: [24, 5.2, -13], kind: 'health' },
    { pos: [13, 5.2, 24], kind: 'armor' },
    { pos: [-13, 5.2, -24], kind: 'armor' },
    { pos: [-24, 5.2, -13], kind: 'health' },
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
    { pos: [0, 1.65, 0], kind: 'amp' },         // on the center platform
    { pos: [-38, 0, -38], kind: 'speed' },      // sneaker — 15s
    { pos: [38, 0, 38], kind: 'speed' },        // sneaker — 15s
    { pos: [38, 0, -38], kind: 'vision' },      // VR goggles — 15s
    { pos: [-38, 0, 38], kind: 'vision' },      // VR goggles — 15s
    { pos: [0, 5.25, 24], kind: 'amp' },        // north catwalk
    { pos: [0, 5.25, -24], kind: 'shield' },    // south catwalk
    { pos: [-24, 5.25, 24], kind: 'shield' },   // corner catwalk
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
