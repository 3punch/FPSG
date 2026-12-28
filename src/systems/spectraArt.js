/* DUSK PROTOCOL — SPECTRA visor art.
 * The existing vision power-up remains unchanged while the reference pickup
 * models are restored separately.
 */
import * as THREE from 'three';

const TAU = Math.PI * 2;
const _tex = {};
const _mat = {};
const _drawJobs = [];
let _fontsReady = false;

/* --------------------------------------------------------------- canvas */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') };
}

function canvasTex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function roundRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  s.moveTo(x + radius, y);
  s.lineTo(x + w - radius, y);
  s.quadraticCurveTo(x + w, y, x + w, y + radius);
  s.lineTo(x + w, y + h - radius);
  s.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  s.lineTo(x + radius, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - radius);
  s.lineTo(x, y + radius);
  s.quadraticCurveTo(x, y, x + radius, y);
  s.closePath();
  return s;
}

/* Rounded, bevelled slab. The top face has normalised UVs, which makes a
 * printed front/back panel sit exactly on the extruded body. */
function slabParts(w, h, thickness, radius, bevel) {
  const shape = roundRectShape(w, h, radius);
  const body = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, thickness - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 18,
  });
  body.center();

  const iw = w - bevel * 2;
  const ih = h - bevel * 2;
  const top = new THREE.ShapeGeometry(roundRectShape(iw, ih, Math.max(radius - bevel, 0.01)), 18);
  const pos = top.attributes.position;
  const uv = top.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + iw / 2) / iw, (pos.getY(i) + ih / 2) / ih);
  }
  uv.needsUpdate = true;
  return { body, top };
}
/* ------------------------------------------------------------- texture cache */
function refreshTextures() {
  for (const job of _drawJobs) {
    job.canvas.width = job.w;
    job.canvas.height = job.h;
    job.draw(job.canvas.getContext('2d'), job.w, job.h);
    const t = _tex[job.key];
    if (t) t.needsUpdate = true;
  }
}

/* Printed marks are redrawn once the bundled webfonts resolve. This avoids a
 * permanent fallback font on the first frame of a match. */
if (typeof document !== 'undefined' && document.fonts?.load) {
  Promise.all([
    document.fonts.load('700 64px Rajdhani'),
    document.fonts.load('700 64px Vazirmatn'),
  ]).then(() => {
    if (_fontsReady) return;
    _fontsReady = true;
    refreshTextures();
  }).catch(() => { /* system fonts remain a valid fallback */ });
}

function makeTexture(key, w, h, draw, { linear = false, repeat = false } = {}) {
  if (_tex[key]) return _tex[key];
  const { c, g } = makeCanvas(w, h);
  draw(g, w, h);
  const t = canvasTex(c);
  if (linear) t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  _tex[key] = t;
  _drawJobs.push({ key, canvas: c, w, h, draw });
  return t;
}
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function vnoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function fbm(x, y, oct = 3) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    sum += vnoise(x * f, y * f) * amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum;
}

/* Sobel a height field into a tangent-space normal map. */
function normalFromHeight(key, w, h, heightFn, strength = 2) {
  if (_tex[key]) return _tex[key];
  const { c, g } = makeCanvas(w, h);
  const img = g.createImageData(w, h);
  const d = img.data;
  const H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) H[y * w + x] = heightFn(x / w, y / h);
  }
  const at = (x, y) => H[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx;
      let ny = -dy;
      const len = Math.hypot(nx, ny, 1) || 1;
      nx /= len;
      ny /= len;
      const nz = 1 / len;
      const i = (y * w + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = canvasTex(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  _tex[key] = t;
  return t;
}
function trackedText(g, text, x, y, tracking = 0, align = 'center') {
  const chars = Array.from(text);
  const widths = chars.map((ch) => g.measureText(ch).width);
  const total = widths.reduce((sum, width) => sum + width, 0) + tracking * Math.max(0, chars.length - 1);
  let cursor = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const oldAlign = g.textAlign;
  g.textAlign = 'left';
  chars.forEach((ch, i) => {
    g.fillText(ch, cursor, y);
    cursor += widths[i] + tracking;
  });
  g.textAlign = oldAlign;
}
function vrBrandTexture() {
  return makeTexture('spectra-brand', 256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#9df8ff';
    g.font = '700 30px Rajdhani, system-ui, sans-serif';
    trackedText(g, 'SPECTRA', w / 2, 24, 3);
    g.fillStyle = 'rgba(157,248,255,.66)';
    g.font = '500 12px Rajdhani, system-ui, sans-serif';
    trackedText(g, 'OPTICAL SYSTEMS', w / 2, 48, 2);
  });
}

function vrLensTexture() {
  return makeTexture('spectra-lens', 256, 256, (g, w, h) => {
    const glass = g.createRadialGradient(92, 76, 4, 128, 128, 138);
    glass.addColorStop(0, '#3b9eaa');
    glass.addColorStop(0.22, '#0c4c5c');
    glass.addColorStop(0.62, '#062532');
    glass.addColorStop(1, '#01080e');
    g.fillStyle = glass;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(105,244,255,.72)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(128, 128, 116, 0, TAU);
    g.stroke();
    // glass reflection, not a flat emissive disc
    g.strokeStyle = 'rgba(220,255,255,.42)';
    g.lineWidth = 12;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(60, 82);
    g.quadraticCurveTo(108, 40, 174, 54);
    g.stroke();
    g.fillStyle = 'rgba(220,255,255,.52)';
    g.beginPath();
    g.arc(82, 70, 7, 0, TAU);
    g.fill();
  });
}
function fabricNormalTexture() {
  return normalFromHeight('pickup-fabric', 128, 128, (u, v) => {
    const wx = Math.sin(u * Math.PI * 2 * 22) * 0.5 + 0.5;
    const wy = Math.sin(v * Math.PI * 2 * 22) * 0.5 + 0.5;
    return wx * wy * 0.55 + fbm(u * 14, v * 14, 2) * 0.45;
  }, 2.4);
}
/* --------------------------------------------------------------- materials */
function getMaterials() {
  if (_mat.ready) return _mat;
  const fabricNormal = fabricNormalTexture();
  _mat.vrShell = new THREE.MeshStandardMaterial({
    color: 0x28333f, roughness: 0.27, metalness: 0.76, envMapIntensity: 1.5,
    emissive: 0x101820, emissiveIntensity: 0.28,
  });
  _mat.vrBezel = new THREE.MeshStandardMaterial({
    color: 0x8796a5, roughness: 0.20, metalness: 0.90, envMapIntensity: 1.6,
    emissive: 0x18232c, emissiveIntensity: 0.22,
  });
  _mat.vrPlate = new THREE.MeshStandardMaterial({
    color: 0x080d13, roughness: 0.42, metalness: 0.48,
    emissive: 0x05090d, emissiveIntensity: 0.25,
  });
  _mat.vrLens = new THREE.MeshStandardMaterial({
    map: vrLensTexture(), emissiveMap: vrLensTexture(), emissive: 0x36f0ff, emissiveIntensity: 0.82,
    roughness: 0.10, metalness: 0.42, envMapIntensity: 1.7,
  });
  _mat.vrStrap = new THREE.MeshStandardMaterial({
    color: 0x171e27, normalMap: fabricNormal, normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.84, metalness: 0.10,
  });
  _mat.vrFoam = new THREE.MeshStandardMaterial({
    color: 0x080b10, roughness: 0.96, metalness: 0.0,
  });
  _mat.vrAccent = new THREE.MeshStandardMaterial({
    color: 0x36f0ff, emissive: 0x36f0ff, emissiveIntensity: 1.05, roughness: 0.24, metalness: 0.35,
  });
  _mat.vrBrand = new THREE.MeshBasicMaterial({
    map: vrBrandTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  _mat.ready = true;
  return _mat;
}

/* ------------------------------------------------------------- VR goggles */
function buildVR() {
  const m = getMaterials();
  const g = new THREE.Group();

  // The extrusion stays in XY: +Z is the wearer-facing/front display side.
  const parts = slabParts(0.52, 0.22, 0.18, 0.065, 0.018);
  const shell = new THREE.Mesh(parts.body, m.vrShell);
  shell.castShadow = true;
  g.add(shell);
  const plateParts = slabParts(0.48, 0.18, 0.012, 0.050, 0.003);
  const plate = new THREE.Mesh(plateParts.top, m.vrPlate);
  plate.position.z = 0.098;
  g.add(plate);

  for (const x of [-0.12, 0.12]) {
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.071, 0.009, 10, 36), m.vrBezel);
    bezel.scale.set(1.12, 0.78, 1);
    bezel.position.set(x, 0, 0.112);
    g.add(bezel);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.064, 36), m.vrLens);
    lens.scale.set(1.12, 0.78, 1);
    lens.position.set(x, 0, 0.114);
    g.add(lens);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.026, 0.014), m.vrBezel);
  bridge.position.set(0, 0, 0.116);
  g.add(bridge);
  const status = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.008, 0.006), m.vrAccent);
  status.position.set(0, -0.088, 0.116);
  g.add(status);
  const brand = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.0425), m.vrBrand);
  brand.position.set(0, 0.078, 0.117);
  g.add(brand);

  // Forward tracking cameras and their dark bezels.
  for (const [cx, cy] of [[-0.215, 0.068], [0.215, 0.068], [-0.215, -0.068], [0.215, -0.068]]) {
    const sensor = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.008, 14), m.vrPlate);
    sensor.rotation.x = Math.PI / 2;
    sensor.position.set(cx, cy, 0.105);
    g.add(sensor);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.006, 12), m.vrAccent);
    dot.position.set(cx, cy, 0.110);
    g.add(dot);
  }

  // Foam gasket and a real wrap-around head strap.
  const gasket = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 8, 36), m.vrFoam);
  gasket.scale.set(1.25, 0.55, 1);
  gasket.position.z = -0.105;
  g.add(gasket);
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.014, 8, 48), m.vrStrap);
  strap.rotation.x = Math.PI / 2;
  strap.scale.set(1, 0.65, 1);
  // Keep the front arc behind the visor shell; otherwise it crosses the lenses.
  strap.position.z = -0.16;
  g.add(strap);
  for (const sx of [-1, 1]) {
    const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.066, 0.074), m.vrBezel);
    hinge.position.set(sx * 0.267, 0, -0.01);
    g.add(hinge);
    const hingeLight = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.040), m.vrAccent);
    hingeLight.position.set(sx * 0.282, 0, 0.012);
    g.add(hingeLight);
  }
  return g;
}

export { buildVR };
