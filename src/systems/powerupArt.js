/* DUSK PROTOCOL — original product-style armor and power-up models.
 * The models use the same visual language as the restored snack, can, visor
 * and sneaker pickups: printed surfaces, brushed metal, layered housings and
 * small mechanical details. They are procedural originals; no external product
 * asset or trademark is implied. Gameplay values stay in pickupConfig.js.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { POWER_COLORS } from './pickupConfig.js';

const TAU = Math.PI * 2;
const _textures = {};
const _materials = {};
const _geometries = {};
const _slabs = {};
const _drawJobs = [];
let _fontsReady = false;

/* --------------------------------------------------------------- 2D helpers */
function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, g: canvas.getContext('2d') };
}

function canvasTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function roundedRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function slabParts(shape, w, h, thickness, bevel) {
  const key = `${w}:${h}:${thickness}:${bevel}`;
  if (_slabs[key]) return _slabs[key];
  const body = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, thickness - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 20,
  });
  body.center();
  const face = new THREE.ShapeGeometry(shape, 24);
  const pos = face.attributes.position;
  const uv = face.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + w / 2) / w, (pos.getY(i) + h / 2) / h);
  }
  uv.needsUpdate = true;
  _slabs[key] = { body, face };
  return _slabs[key];
}

function cachedGeometry(key, build) {
  if (!_geometries[key]) _geometries[key] = build();
  return _geometries[key];
}

function boxGeometry(size) {
  const key = `box:${size.join(':')}`;
  return cachedGeometry(key, () => new THREE.BoxGeometry(...size));
}

function cylinderGeometry(radius, height, segments = 24, open = false) {
  const key = `cylinder:${radius}:${height}:${segments}:${open}`;
  return cachedGeometry(key, () => new THREE.CylinderGeometry(radius, radius, height, segments, 1, open));
}

function torusGeometry(radius, tube, segments = 32) {
  const key = `torus:${radius}:${tube}:${segments}`;
  return cachedGeometry(key, () => new THREE.TorusGeometry(radius, tube, 8, segments));
}

/* ------------------------------------------------------------- texture cache */
function refreshTextures() {
  for (const job of _drawJobs) {
    job.canvas.width = job.w;
    job.canvas.height = job.h;
    job.draw(job.canvas.getContext('2d'), job.w, job.h);
    const texture = _textures[job.key];
    if (texture) texture.needsUpdate = true;
  }
}

if (typeof document !== 'undefined' && document.fonts?.load) {
  Promise.all([
    document.fonts.load('700 64px Rajdhani'),
    document.fonts.load('600 64px Rajdhani'),
  ]).then(() => {
    if (_fontsReady) return;
    _fontsReady = true;
    refreshTextures();
  }).catch(() => { /* system fonts remain a valid fallback */ });
}

function makeTexture(key, w, h, draw, { linear = false, repeat = false } = {}) {
  if (_textures[key]) return _textures[key];
  const { canvas, g } = makeCanvas(w, h);
  draw(g, w, h);
  const texture = canvasTexture(canvas);
  if (linear) texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  _textures[key] = texture;
  _drawJobs.push({ key, canvas, w, h, draw });
  return texture;
}

/* Deterministic surface noise keeps artwork from consuming the game's RNG. */
function hash2(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function fbm(x, y, octaves = 3) {
  let sum = 0, amplitude = 0.5, frequency = 1;
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x * frequency, y * frequency) * amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return sum;
}

function normalFromHeight(key, w, h, heightFn, strength = 1.5) {
  if (_textures[key]) return _textures[key];
  const { canvas, g } = makeCanvas(w, h);
  const image = g.createImageData(w, h);
  const data = image.data;
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) heights[y * w + x] = heightFn(x / w, y / h);
  }
  const at = (x, y) => heights[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = -dy;
      const length = Math.hypot(nx, ny, 1) || 1;
      nx /= length; ny /= length;
      const nz = 1 / length;
      const i = (y * w + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * 0.5 + 0.5) * 255;
      data[i + 2] = (nz * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  const texture = canvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  _textures[key] = texture;
  return texture;
}

function trackedText(g, text, x, y, tracking = 0) {
  const chars = Array.from(text);
  const widths = chars.map((char) => g.measureText(char).width);
  const total = widths.reduce((sum, width) => sum + width, 0) + tracking * Math.max(0, chars.length - 1);
  let cursor = x - total / 2;
  const oldAlign = g.textAlign;
  g.textAlign = 'left';
  chars.forEach((char, i) => {
    g.fillText(char, cursor, y);
    cursor += widths[i] + tracking;
  });
  g.textAlign = oldAlign;
}

function drawBarcode(g, x, y, width, height, seed = 1) {
  g.fillStyle = 'rgba(220,240,255,.72)';
  let cursor = x;
  let i = 0;
  while (cursor < x + width) {
    const bar = 1 + hash2(seed, i) * 3;
    g.fillRect(cursor, y, bar, height);
    cursor += bar + 1.5 + hash2(seed + 4, i) * 2;
    i++;
  }
}

function drawShieldMark(g, x, y, scale, color) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, -28);
  g.lineTo(24, -18);
  g.lineTo(20, 8);
  g.quadraticCurveTo(14, 25, 0, 34);
  g.quadraticCurveTo(-14, 25, -20, 8);
  g.lineTo(-24, -18);
  g.closePath();
  g.stroke();
  g.beginPath();
  g.moveTo(0, -17); g.lineTo(0, 22);
  g.moveTo(-12, -5); g.lineTo(12, -5);
  g.stroke();
  g.restore();
}

/* ------------------------------------------------------------- printed art */
function armorLabelTexture() {
  return makeTexture('aegis-armor-label', 512, 640, (g, w, h) => {
    const background = g.createLinearGradient(0, 0, w, h);
    background.addColorStop(0, '#285b7c');
    background.addColorStop(0.45, '#102e49');
    background.addColorStop(1, '#071827');
    g.fillStyle = background;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 180; i++) {
      const x = hash2(i, 8) * w;
      g.fillStyle = i % 2 ? 'rgba(190,230,255,.035)' : 'rgba(0,10,20,.06)';
      g.fillRect(x, 0, 1 + hash2(i, 9) * 3, h);
    }
    g.strokeStyle = '#69c7ec'; g.lineWidth = 6;
    roundedRect(g, 14, 14, w - 28, h - 28, 28); g.stroke();
    g.strokeStyle = 'rgba(160,220,255,.28)'; g.lineWidth = 2;
    roundedRect(g, 28, 28, w - 56, h - 56, 20); g.stroke();
    drawBarcode(g, 42, 42, 112, 28, 7);
    g.textAlign = 'right';
    g.fillStyle = '#8dc9e5'; g.font = '500 15px Rajdhani, Arial, sans-serif';
    g.fillText('BALISTIC / 07', w - 42, 62);
    g.textAlign = 'center';
    drawShieldMark(g, w / 2, 142, 1.15, '#8ee7ff');
    g.fillStyle = '#c4efff'; g.font = '700 58px Rajdhani, Arial, sans-serif';
    trackedText(g, 'AEGIS', w / 2, 200, 5);
    g.fillStyle = '#75b9d9'; g.font = '600 20px Rajdhani, Arial, sans-serif';
    trackedText(g, 'TACTICAL ARMOR', w / 2, 226, 3);
    g.strokeStyle = 'rgba(105,199,236,.55)'; g.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(74, 326 + i * 25); g.lineTo(w / 2, 350 + i * 25); g.lineTo(w - 74, 326 + i * 25);
      g.stroke();
    }
    g.fillStyle = 'rgba(4,18,30,.62)';
    roundedRect(g, 54, 410, w - 108, 82, 12); g.fill();
    g.strokeStyle = 'rgba(105,199,236,.42)'; g.lineWidth = 2;
    roundedRect(g, 54, 410, w - 108, 82, 12); g.stroke();
    g.fillStyle = '#d5f3ff'; g.font = '700 19px Rajdhani, Arial, sans-serif';
    g.fillText('CERAMIC PLATE', w / 2, 442);
    g.fillStyle = '#78b9dc'; g.font = '500 15px Rajdhani, Arial, sans-serif';
    g.fillText('SECTOR 07  //  DEFENSE SYSTEM', w / 2, 470);
    g.fillStyle = '#f2b84b'; g.fillRect(54, h - 70, w - 108, 8);
    g.fillStyle = '#d8f3ff'; g.font = '700 18px Rajdhani, Arial, sans-serif';
    trackedText(g, 'PLATE  /  07', w / 2, h - 30, 2);
    const sheen = g.createLinearGradient(0, h, w, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.46, 'rgba(255,255,255,.10)');
    sheen.addColorStop(0.56, 'rgba(255,255,255,0)');
    g.fillStyle = sheen; g.fillRect(0, 0, w, h);
  });
}

function ampWrapTexture() {
  return makeTexture('dmg-amp-wrap', 512, 256, (g, w, h) => {
    const metal = g.createLinearGradient(0, 0, w, 0);
    metal.addColorStop(0, '#171b22'); metal.addColorStop(0.28, '#3b3028');
    metal.addColorStop(0.52, '#11151b'); metal.addColorStop(0.78, '#3b3028'); metal.addColorStop(1, '#171b22');
    g.fillStyle = metal; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 100; i++) {
      const x = hash2(i, 22) * w;
      g.fillStyle = i % 2 ? 'rgba(255,190,110,.045)' : 'rgba(0,0,0,.10)';
      g.fillRect(x, 0, 1 + hash2(i, 23) * 3, h);
    }
    g.fillStyle = '#ff9a3c';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(70, 0); g.lineTo(28, h); g.lineTo(0, h); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(w - 70, 0); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(w - 28, h); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,220,170,.65)'; g.font = '700 18px Rajdhani, Arial, sans-serif';
    g.textAlign = 'center';
    for (let x = 128; x < w - 80; x += 128) trackedText(g, 'DMG // AMP', x, 32, 2);
    g.fillStyle = 'rgba(255,154,60,.55)'; g.fillRect(0, h - 18, w, 4);
  }, { repeat: true });
}

function ampLabelTexture() {
  return makeTexture('dmg-amp-label', 512, 256, (g, w, h) => {
    g.fillStyle = '#12161c'; g.fillRect(0, 0, w, h);
    const glow = g.createRadialGradient(110, 120, 4, 110, 120, 150);
    glow.addColorStop(0, 'rgba(255,154,60,.28)'); glow.addColorStop(1, 'rgba(255,154,60,0)');
    g.fillStyle = glow; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ff9a3c'; g.lineWidth = 6;
    roundedRect(g, 10, 10, w - 20, h - 20, 18); g.stroke();
    g.strokeStyle = 'rgba(255,210,150,.28)'; g.lineWidth = 2;
    roundedRect(g, 24, 24, w - 48, h - 48, 12); g.stroke();
    g.fillStyle = '#ff9a3c';
    g.beginPath();
    g.moveTo(92, 40); g.lineTo(150, 40); g.lineTo(116, 108); g.lineTo(174, 108);
    g.lineTo(126, 210); g.lineTo(60, 132); g.lineTo(104, 132); g.closePath(); g.fill();
    g.textAlign = 'left'; g.fillStyle = '#fff0d8'; g.font = '700 50px Rajdhani, Arial, sans-serif';
    g.fillText('DMG', 210, 90); g.fillText('AMP', 210, 145);
    g.fillStyle = '#d5b28c'; g.font = '600 18px Rajdhani, Arial, sans-serif';
    trackedText(g, 'OVERCHARGE', 214, 184, 2);
    g.fillStyle = '#ff9a3c'; g.font = '500 14px Rajdhani, Arial, sans-serif';
    g.fillText('POWER SURGE  //  08', 214, 214);
  });
}

function shieldLabelTexture() {
  return makeTexture('aegis-shield-clothing-label', 512, 640, (g, w, h) => {
    const fabric = g.createLinearGradient(0, 0, w, h);
    fabric.addColorStop(0, '#285b7c');
    fabric.addColorStop(0.45, '#102e49');
    fabric.addColorStop(1, '#071827');
    g.fillStyle = fabric;
    g.fillRect(0, 0, w, h);

    // Crossed threads and stitched seams read as woven clothing at close range.
    for (let i = 0; i < 220; i++) {
      const x = hash2(i, 8) * w;
      g.fillStyle = i % 2 ? 'rgba(190,230,255,.045)' : 'rgba(0,10,20,.075)';
      g.fillRect(x, 0, 1 + hash2(i, 9) * 2, h);
    }
    for (let y = 0; y < h; y += 7) {
      g.fillStyle = 'rgba(190,230,255,.025)';
      g.fillRect(0, y, w, 1);
    }
    g.setLineDash([8, 8]);
    g.strokeStyle = 'rgba(160,220,255,.42)';
    g.lineWidth = 2;
    roundedRect(g, 24, 24, w - 48, h - 48, 24); g.stroke();
    g.setLineDash([]);

    // A centre placket and chest patches leave the zipper unobstructed.
    g.fillStyle = 'rgba(3,15,26,.48)';
    g.fillRect(w / 2 - 13, 0, 26, h);
    g.strokeStyle = 'rgba(105,199,236,.38)';
    g.setLineDash([5, 9]);
    for (const x of [w / 2 - 18, w / 2 + 18]) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
    g.setLineDash([]);

    g.fillStyle = 'rgba(4,18,30,.68)';
    roundedRect(g, 48, 78, 172, 126, 14); g.fill();
    g.strokeStyle = 'rgba(105,199,236,.65)'; g.lineWidth = 3;
    roundedRect(g, 48, 78, 172, 126, 14); g.stroke();
    drawShieldMark(g, 94, 137, 0.58, '#8ee7ff');
    g.textAlign = 'left';
    g.fillStyle = '#c4efff'; g.font = '700 32px Rajdhani, Arial, sans-serif';
    g.fillText('AEGIS', 130, 137);
    g.fillStyle = '#75b9d9'; g.font = '600 14px Rajdhani, Arial, sans-serif';
    g.fillText('DEFENSE', 132, 166);

    g.fillStyle = 'rgba(4,18,30,.68)';
    roundedRect(g, 292, 78, 172, 126, 14); g.fill();
    g.strokeStyle = 'rgba(105,199,236,.65)';
    roundedRect(g, 292, 78, 172, 126, 14); g.stroke();
    g.textAlign = 'center';
    g.fillStyle = '#c4efff'; g.font = '700 62px Rajdhani, Arial, sans-serif';
    g.fillText('07', 378, 158);
    g.fillStyle = '#75b9d9'; g.font = '600 15px Rajdhani, Arial, sans-serif';
    trackedText(g, 'TACTICAL', 378, 184, 2);

    // Printed pocket outlines reinforce the shallow 3D pockets on the vest.
    for (const x of [48, 288]) {
      g.strokeStyle = 'rgba(105,199,236,.52)'; g.lineWidth = 3;
      roundedRect(g, x, 408, 176, 154, 16); g.stroke();
      g.beginPath(); g.moveTo(x + 4, 452); g.lineTo(x + 172, 452); g.stroke();
      g.fillStyle = '#8dc9e5';
      g.beginPath(); g.arc(x + 88, 452, 5, 0, TAU); g.fill();
    }
    g.fillStyle = '#75b9d9'; g.font = '500 14px Rajdhani, Arial, sans-serif';
    trackedText(g, 'REINFORCED FABRIC', w / 2, 606, 2);
  });
}

/* --------------------------------------------------------------- materials */
function getMaterials() {
  if (_materials.ready) return _materials;
  const armorNormal = normalFromHeight('aegis-armor-normal', 128, 128, (u, v) => (
    fbm(u * 18, v * 18, 2) * 0.35 + (hash2(Math.floor(u * 128), Math.floor(v * 128)) - 0.5) * 0.12
  ), 0.7);
  const ampNormal = normalFromHeight('dmg-amp-normal', 128, 128, (u, v) => (
    Math.sin(u * TAU * 18) * 0.22 + fbm(u * 12, v * 8, 2) * 0.18
  ), 0.8);
  const shieldNormal = normalFromHeight('aegis-shield-cloth-normal', 128, 128, (u, v) => (
    Math.sin(u * TAU * 48) * 0.09 + Math.sin(v * TAU * 48) * 0.09 + fbm(u * 20, v * 20, 2) * 0.08
  ), 0.45);
  const armorLabel = armorLabelTexture();
  const ampLabel = ampLabelTexture();
  const shieldLabel = shieldLabelTexture();
  _materials.armorBody = new THREE.MeshStandardMaterial({
    color: 0x173b5c, normalMap: armorNormal, normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.30, metalness: 0.72, envMapIntensity: 1.35, emissive: 0x071522, emissiveIntensity: 0.25,
  });
  _materials.armorFace = new THREE.MeshStandardMaterial({
    map: armorLabel, normalMap: armorNormal, normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.32, metalness: 0.52, emissiveMap: armorLabel, emissive: 0x0b2338, emissiveIntensity: 0.25,
  });
  _materials.armorEdge = new THREE.MeshStandardMaterial({
    color: POWER_COLORS.shield, emissive: 0x1677aa, emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.65,
  });
  _materials.darkMetal = new THREE.MeshStandardMaterial({ color: 0x111a24, roughness: 0.34, metalness: 0.78, envMapIntensity: 1.3 });
  _materials.steel = new THREE.MeshStandardMaterial({ color: 0x9aaab8, roughness: 0.24, metalness: 0.9, envMapIntensity: 1.5 });
  _materials.rubber = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.92, metalness: 0.05 });
  _materials.ampBody = new THREE.MeshStandardMaterial({
    map: ampWrapTexture(), normalMap: ampNormal, normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.28, metalness: 0.72, envMapIntensity: 1.35, emissive: 0x1a0d04, emissiveIntensity: 0.25,
  });
  _materials.ampMetal = new THREE.MeshStandardMaterial({ color: 0x3b3028, roughness: 0.26, metalness: 0.82, envMapIntensity: 1.4 });
  _materials.ampFace = new THREE.MeshStandardMaterial({
    map: ampLabel, roughness: 0.30, metalness: 0.48, emissiveMap: ampLabel, emissive: 0x3a1804, emissiveIntensity: 0.30,
  });
  _materials.ampCore = new THREE.MeshStandardMaterial({ color: POWER_COLORS.amp, emissive: 0xff6a00, emissiveIntensity: 1.25, roughness: 0.22, metalness: 0.28 });
  _materials.shieldBody = new THREE.MeshStandardMaterial({
    color: 0x285b7c, normalMap: shieldNormal, normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.88, metalness: 0.04, envMapIntensity: 0.45, emissive: 0x061522, emissiveIntensity: 0.16,
  });
  _materials.shieldFace = new THREE.MeshStandardMaterial({
    map: shieldLabel, normalMap: shieldNormal, normalScale: new THREE.Vector2(0.16, 0.16),
    roughness: 0.84, metalness: 0.06, emissiveMap: shieldLabel, emissive: 0x07384a, emissiveIntensity: 0.16,
  });
  _materials.shieldGlow = new THREE.MeshStandardMaterial({ color: POWER_COLORS.vision, emissive: POWER_COLORS.vision, emissiveIntensity: 1.1, roughness: 0.18, metalness: 0.25 });
  _materials.shieldEdge = new THREE.MeshStandardMaterial({ color: 0x45a8ff, emissive: 0x1677aa, emissiveIntensity: 0.45, roughness: 0.24, metalness: 0.72 });
  _materials.shieldRing = new THREE.MeshBasicMaterial({ color: POWER_COLORS.vision, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false });
  _materials.ready = true;
  return _materials;
}

/* ------------------------------------------------------------- mesh helpers */
function addBox(group, material, size, position, rotation = [0, 0, 0]) {
  const mesh = new THREE.Mesh(boxGeometry(size), material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  group.add(mesh);
  return mesh;
}

function addBolt(group, material, x, y, z, radius = 0.018) {
  const bolt = new THREE.Mesh(cachedGeometry(`bolt:${radius}`, () => new THREE.CylinderGeometry(radius, radius, 0.018, 12)), material);
  bolt.rotation.x = Math.PI / 2;
  bolt.position.set(x, y, z);
  group.add(bolt);
  const slot = new THREE.Mesh(boxGeometry([radius * 1.25, radius * 0.16, 0.004]), material);
  slot.position.set(x, y, z + 0.011);
  group.add(slot);
  return bolt;
}

function addCapBolt(group, material, x, y, z, radius = 0.012) {
  const bolt = new THREE.Mesh(cachedGeometry(`cap-bolt:${radius}`, () => new THREE.CylinderGeometry(radius, radius, 0.012, 12)), material);
  bolt.position.set(x, y, z);
  group.add(bolt);
}

function armorShape() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.19, -0.29);
  shape.lineTo(0.19, -0.29);
  shape.quadraticCurveTo(0.25, -0.29, 0.25, -0.23);
  shape.lineTo(0.25, 0.17);
  shape.quadraticCurveTo(0.25, 0.25, 0.18, 0.28);
  shape.lineTo(0.10, 0.25);
  shape.quadraticCurveTo(0, 0.18, -0.10, 0.25);
  shape.lineTo(-0.18, 0.28);
  shape.quadraticCurveTo(-0.25, 0.25, -0.25, 0.17);
  shape.lineTo(-0.25, -0.23);
  shape.quadraticCurveTo(-0.25, -0.29, -0.19, -0.29);
  shape.closePath();
  return shape;
}

function clothingParts() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.065, 0.25);
  shape.lineTo(-0.20, 0.21);
  shape.lineTo(-0.27, 0.12);
  shape.lineTo(-0.25, -0.18);
  shape.quadraticCurveTo(-0.24, -0.25, -0.17, -0.25);
  shape.lineTo(0.17, -0.25);
  shape.quadraticCurveTo(0.24, -0.25, 0.25, -0.18);
  shape.lineTo(0.27, 0.12);
  shape.lineTo(0.20, 0.21);
  shape.lineTo(0.065, 0.25);
  shape.quadraticCurveTo(0, 0.16, -0.065, 0.25);
  shape.closePath();

  const body = new THREE.ExtrudeGeometry(shape, {
    depth: 0.054,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 20,
  });
  body.center();

  const face = new THREE.ShapeGeometry(shape, 24);
  const pos = face.attributes.position;
  const uv = face.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + 0.29) / 0.58, (pos.getY(i) + 0.25) / 0.50);
  }
  uv.needsUpdate = true;
  return { body, face };
}

/* The pickup rotates as one object, so static opaque parts can be batched by
 * material without changing the silhouette or any animated transforms. */
function mergeStaticParts(group) {
  const buckets = new Map();
  for (const mesh of [...group.children]) {
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.transparent) continue;
    const key = mesh.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { material: mesh.material, meshes: [] });
    buckets.get(key).meshes.push(mesh);
  }
  for (const { material, meshes } of buckets.values()) {
    if (meshes.length < 2) continue;
    const geometries = [];
    for (const mesh of meshes) {
      mesh.updateMatrix();
      let geometry = mesh.geometry.clone();
      if (geometry.index) {
        const nonIndexed = geometry.toNonIndexed();
        geometry.dispose();
        geometry = nonIndexed;
      }
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      if (!geometry.attributes.uv) {
        geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
      }
      for (const name of Object.keys(geometry.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
      }
      geometry.applyMatrix4(mesh.matrix);
      geometries.push(geometry);
    }
    const merged = mergeGeometries(geometries, false);
    if (!merged) {
      for (const geometry of geometries) geometry.dispose();
      continue;
    }
    for (const geometry of geometries) geometry.dispose();
    for (const mesh of meshes) group.remove(mesh);
    const batch = new THREE.Mesh(merged, material);
    batch.castShadow = meshes.some((mesh) => mesh.castShadow);
    group.add(batch);
  }
}

/* ------------------------------------------------------------------ models */
function buildArmor() {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = 'Aegis tactical armor plate';
  const parts = slabParts(armorShape(), 0.50, 0.58, 0.11, 0.014);
  const body = new THREE.Mesh(parts.body, m.armorBody);
  body.castShadow = true;
  group.add(body);
  for (const side of [-1, 1]) {
    const face = new THREE.Mesh(parts.face, m.armorFace);
    face.position.z = side * 0.057;
    if (side < 0) face.rotation.y = Math.PI;
    group.add(face);
  }
  const edges = new THREE.LineSegments(
    cachedGeometry('armor-edges', () => new THREE.EdgesGeometry(parts.body, 28)),
    new THREE.LineBasicMaterial({ color: 0x5db9e8, transparent: true, opacity: 0.55 }),
  );
  group.add(edges);

  // Side rails and shoulder clasps are attached to the plate, not floating.
  for (const side of [-1, 1]) {
    addBox(group, m.darkMetal, [0.065, 0.36, 0.070], [side * 0.255, -0.01, -0.005], [0, 0, side * 0.08]);
    addBox(group, m.armorEdge, [0.016, 0.27, 0.078], [side * 0.238, -0.01, 0.025]);
    addBox(group, m.steel, [0.075, 0.035, 0.080], [side * 0.245, 0.19, -0.005], [0, 0, side * 0.25]);
    addBox(group, m.rubber, [0.045, 0.30, 0.025], [side * 0.17, -0.01, -0.075]);
    for (const y of [-0.19, 0.19]) addBolt(group, m.steel, side * 0.18, y, 0.066);
  }
  addBox(group, m.darkMetal, [0.29, 0.055, 0.035], [0, -0.235, 0.065]);
  addBox(group, m.armorEdge, [0.20, 0.012, 0.038], [0, -0.235, 0.087]);

  // Recessed power/indicator assembly in the center of the plate.
  const coreBase = new THREE.Mesh(cylinderGeometry(0.086, 0.025, 28), m.darkMetal);
  coreBase.rotation.x = Math.PI / 2; coreBase.position.z = 0.073; group.add(coreBase);
  const core = new THREE.Mesh(cylinderGeometry(0.052, 0.028, 24), m.armorEdge);
  core.rotation.x = Math.PI / 2; core.position.z = 0.091; group.add(core);
  const coreRing = new THREE.Mesh(torusGeometry(0.078, 0.008, 28), m.steel);
  coreRing.position.z = 0.098; group.add(coreRing);
  addBox(group, m.steel, [0.11, 0.010, 0.010], [0, 0, 0.108]);
  addBox(group, m.steel, [0.010, 0.11, 0.010], [0, 0, 0.108]);
  for (const x of [-0.15, 0.15]) {
    addBox(group, m.armorEdge, [0.025, 0.012, 0.012], [x, 0.115, 0.064]);
  }
  mergeStaticParts(group);
  return group;
}

function buildAmp() {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = 'Damage amplifier cell';
  const body = new THREE.Mesh(cylinderGeometry(0.155, 0.30, 32), m.ampBody);
  body.castShadow = true;
  group.add(body);

  // Six longitudinal cage rails and two illuminated conductor strips.
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU;
    addBox(group, m.ampMetal, [0.020, 0.31, 0.020], [Math.cos(a) * 0.166, 0, Math.sin(a) * 0.166], [0, -a, 0]);
  }
  for (const a of [0, Math.PI]) {
    addBox(group, m.ampCore, [0.012, 0.22, 0.012], [Math.cos(a) * 0.172, 0, Math.sin(a) * 0.172], [0, -a, 0]);
  }

  for (const y of [-0.165, 0.165]) {
    const cap = new THREE.Mesh(cylinderGeometry(0.18, 0.050, 32), m.ampMetal);
    cap.position.y = y; group.add(cap);
    const ring = new THREE.Mesh(torusGeometry(0.155, 0.012, 32), m.steel);
    ring.rotation.x = Math.PI / 2; ring.position.y = y + Math.sign(y) * 0.030; group.add(ring);
    const lid = new THREE.Mesh(new THREE.CircleGeometry(0.132, 32), m.darkMetal);
    lid.rotation.x = y > 0 ? -Math.PI / 2 : Math.PI / 2;
    lid.position.y = y + Math.sign(y) * 0.027; group.add(lid);
    const terminal = new THREE.Mesh(cylinderGeometry(0.070, 0.035, 24), m.steel);
    terminal.position.y = y + Math.sign(y) * 0.052; group.add(terminal);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.060, 24), m.ampMetal);
    tip.position.y = y + Math.sign(y) * 0.090;
    if (y < 0) tip.rotation.z = Math.PI;
    group.add(tip);
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * TAU + Math.PI / 4;
      addCapBolt(group, m.steel, Math.cos(a) * 0.115, y + Math.sign(y) * 0.030, Math.sin(a) * 0.115);
    }
  }

  // A readable front/back nameplate sits directly against the cell shell.
  for (const side of [-1, 1]) {
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.145), m.ampFace);
    label.position.set(0, 0.012, side * 0.162);
    if (side < 0) label.rotation.y = Math.PI;
    group.add(label);
  }
  for (const side of [-1, 1]) {
    addBox(group, m.steel, [0.025, 0.24, 0.040], [side * 0.190, 0, 0]);
    addBox(group, m.darkMetal, [0.070, 0.025, 0.070], [side * 0.160, 0.165, 0]);
    addBox(group, m.darkMetal, [0.070, 0.025, 0.070], [side * 0.160, -0.165, 0]);
  }
  mergeStaticParts(group);
  return group;
}

function buildShield() {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = 'Aegis tactical clothing jacket';
  group.userData.artStyle = 'clothing';
  const parts = clothingParts();

  const body = new THREE.Mesh(parts.body, m.shieldBody);
  body.castShadow = true;
  group.add(body);
  for (const side of [-1, 1]) {
    const face = new THREE.Mesh(parts.face, m.shieldFace);
    face.position.z = side * 0.0365;
    if (side < 0) face.rotation.y = Math.PI;
    group.add(face);
  }

  // Short woven sleeves give the pickup a clear jacket silhouette.
  for (const side of [-1, 1]) {
    const angle = side * 0.82;
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.18, 20, 1, true), m.shieldBody);
    sleeve.rotation.z = angle;
    sleeve.scale.z = 0.45;
    sleeve.position.set(side * 0.27, 0.11, -0.035);
    sleeve.castShadow = true;
    group.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.022, 20, 1, true), m.shieldEdge);
    cuff.rotation.z = angle;
    cuff.scale.z = 0.55;
    cuff.position.set(side * 0.336, 0.049, -0.035);
    group.add(cuff);
  }

  // Fabric collar strips, a metal zipper and two shallow pockets complete the
  // garment without reintroducing the old generator crystal or radial ribs.
  for (const side of [-1, 1]) {
    addBox(group, m.shieldBody, [0.13, 0.035, 0.045], [side * 0.065, 0.215, 0.012], [0, 0, -side * 0.48]);
    addBox(group, m.shieldBody, [0.125, 0.085, 0.020], [side * 0.135, -0.135, 0.043]);
    addBox(group, m.shieldEdge, [0.135, 0.025, 0.026], [side * 0.135, -0.087, 0.052]);
  }
  addBox(group, m.steel, [0.012, 0.40, 0.012], [0, -0.045, 0.044]);
  addBox(group, m.shieldGlow, [0.030, 0.042, 0.016], [0, 0.095, 0.054]);
  addBox(group, m.shieldBody, [0.43, 0.035, 0.065], [0, -0.225, 0]);
  addBox(group, m.steel, [0.060, 0.045, 0.022], [0, -0.225, 0.041]);

  const halo = new THREE.Mesh(torusGeometry(0.36, 0.006, 48), m.shieldRing);
  halo.rotation.x = Math.PI / 2;
  halo.position.y = -0.30;
  group.add(halo);
  mergeStaticParts(group);
  return group;
}

export function buildArmorItem() { return buildArmor(); }
export function buildAmpItem() { return buildAmp(); }
export function buildShieldItem() { return buildShield(); }
