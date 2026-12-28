/* Regenerate the server-safe layout snapshot from the visual arena builder.
 * No canvas package is needed: Three.js only needs canvas metadata while the
 * procedural textures are constructed, and collision data is geometry-only. */
import fs from 'node:fs';
import * as THREE from 'three';

const gradient = { addColorStop() {} };
const context = new Proxy({
  createRadialGradient: () => gradient,
  createLinearGradient: () => gradient,
  measureText: (text) => ({ width: String(text).length * 12 }),
}, {
  get(target, property) {
    if (property in target) return target[property];
    return () => {};
  },
  set(target, property, value) { target[property] = value; return true; },
});

function canvas() {
  return { width: 300, height: 150, getContext: () => context, toDataURL: () => '' };
}

globalThis.document = {
  createElement(tag) { return String(tag).toLowerCase() === 'canvas' ? canvas() : { style: {} }; },
};

const { buildArena } = await import('../src/world/arena.js');
buildArena(new THREE.Scene(), { restoreCanonical: false });
const { colliders, SPAWNS, PICKUP_SPOTS, POWERUP_SPOTS } = await import('../src/world/arena.js');
const data = {
  colliders: colliders.map((item) => ({ ...item })),
  spawns: SPAWNS.map((item) => ({ ...item })),
  pickups: PICKUP_SPOTS.map((item) => ({ ...item, pos: [...item.pos] })),
  powers: POWERUP_SPOTS.map((item) => ({ ...item, pos: [...item.pos] })),
};
const output = `/* Generated from buildArena(). Run tools/extract-arena-data.mjs after layout changes. */\nexport const ARENA_DATA = ${JSON.stringify(data, null, 2)};\n\nexport const colliders = ARENA_DATA.colliders.map((c) => ({ ...c }));\nexport const SPAWNS = ARENA_DATA.spawns.map((s) => ({ ...s }));\nexport const PICKUP_SPOTS = ARENA_DATA.pickups.map((p) => ({ ...p, pos: [...p.pos] }));\nexport const POWERUP_SPOTS = ARENA_DATA.powers.map((p) => ({ ...p, pos: [...p.pos] }));\n`;
fs.writeFileSync(new URL('../src/world/arenaData.js', import.meta.url), output);
console.log(`Extracted ${data.colliders.length} colliders, ${data.spawns.length} spawns, ${data.pickups.length + data.powers.length} pickups.`);
