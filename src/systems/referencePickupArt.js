/* DUSK PROTOCOL — reference pickup art.
 * Saqe Talaei and Titap retain the original in-game packaging. The energy
 * can is Red Bull–inspired. The sneaker uses the credited Air Force 1 Low–inspired
 * GLB in public/models; the packaging and can surfaces are procedural. Gameplay
 * balance stays in pickupConfig.js so artwork never changes pickup values.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/* ------------------------------------------------------------ 2D helpers */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}

function canvasTex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function roundRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  s.closePath();
  return s;
}

/* Rounded, bevelled slab. `body` is the solid, `top` is a flat face whose UVs
 * are normalised 0..1 so a printed texture lands correctly on it. */
function slabParts(w, h, thickness, radius, bevel) {
  const shape = roundRectShape(w, h, radius);
  const body = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, thickness - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 14,
  });
  body.center();

  const iw = w - bevel * 2, ih = h - bevel * 2;
  const top = new THREE.ShapeGeometry(roundRectShape(iw, ih, Math.max(radius - bevel, 0.012)), 14);
  const pos = top.attributes.position, uv = top.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + iw / 2) / iw, (pos.getY(i) + ih / 2) / ih);
  }
  uv.needsUpdate = true;
  return { body, top };
}

/* --------------------------------------------------------------- textures */
const _tex = {};
const _drawJobs = [];   // canvases re-drawn once the webfonts land

/* Printed brand names must not be stuck in a fallback face, so the same art is
 * re-drawn when the fonts resolve and the texture re-uploaded. */
function refreshTextures() {
  for (const job of _drawJobs) {
    job.canvas.width = job.w;
    job.canvas.height = job.h;
    job.draw(job.canvas.getContext('2d'), job.w, job.h);
    const t = _tex[job.key];
    if (t) t.needsUpdate = true;
  }
}

let _fontsReady = false;
if (typeof document !== 'undefined' && document.fonts && document.fonts.load) {
  Promise.all([
    document.fonts.load('700 64px Vazirmatn'),
    document.fonts.load('600 64px Rajdhani'),
  ]).then(() => {
    if (_fontsReady) return;
    _fontsReady = true;
    refreshTextures();
  }).catch(() => { /* fall back to the system face */ });
}

const FA_BOLD = '700 58px Vazirmatn, Rajdhani, system-ui, sans-serif';
const FA_SMALL = '500 26px Vazirmatn, Rajdhani, system-ui, sans-serif';
const LAT_BOLD = '700 30px Rajdhani, system-ui, sans-serif';

/* Builds a canvas texture once, remembering how to redraw it. */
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

/* ---- procedural surface detail ---- */
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c2 = hash2(xi, yi + 1), d2 = hash2(xi + 1, yi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c2 * (1 - u) * v + d2 * u * v;
}

function fbm(x, y, oct = 3) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { sum += vnoise(x * f, y * f) * amp; amp *= 0.5; f *= 2; }
  return sum;
}

/* Sobel a height field into a tangent-space normal map. This is the piece that
 * was missing: without surface relief, lighting has nothing to catch and every
 * item reads as flat painted cardboard. */
function normalFromHeight(key, w, h, heightFn, strength = 2.0) {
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
      let nx = -dx, ny = -dy;
      const len = Math.hypot(nx, ny, 1) || 1;
      nx /= len; ny /= len;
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


/* Red Bull–inspired can label: silver aluminium, blue diagonals, red
 * wordmark and two charging bulls over a yellow sun. */
function canLabelTexture() {
  return makeTexture('redbull-can', 512, 512, (g, w, h) => {
    const silver = g.createLinearGradient(0, 0, w, 0);
    silver.addColorStop(0, '#f4f6f8');
    silver.addColorStop(0.28, '#c9d0d8');
    silver.addColorStop(0.52, '#eef1f4');
    silver.addColorStop(0.78, '#aeb8c4');
    silver.addColorStop(1, '#e5e9ed');
    g.fillStyle = silver;
    g.fillRect(0, 0, w, h);

    // Fine brushed-metal streaks keep the aluminium readable at pickup size.
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * w;
      g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.08)' : 'rgba(40,55,75,.045)';
      g.fillRect(x, 0, Math.random() * 5 + 1, h);
    }

    const blue = g.createLinearGradient(0, 0, w, h);
    blue.addColorStop(0, '#0758a6');
    blue.addColorStop(0.48, '#073b83');
    blue.addColorStop(1, '#031d50');
    g.fillStyle = blue;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(286, 0); g.lineTo(154, h); g.lineTo(0, h);
    g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(390, 0); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(258, h);
    g.closePath(); g.fill();

    // The silver diagonal is the signature Red Bull wrap.
    g.strokeStyle = 'rgba(255,255,255,.42)';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(286, 0); g.lineTo(154, h); g.stroke();
    g.beginPath(); g.moveTo(390, 0); g.lineTo(258, h); g.stroke();

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const halo = g.createRadialGradient(256, 142, 10, 256, 142, 175);
    halo.addColorStop(0, 'rgba(255,255,255,.32)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = halo;
    g.fillRect(70, 45, 372, 190);

    g.font = '700 44px Rajdhani, Arial, sans-serif';
    g.fillStyle = '#c8102e';
    g.fillText('Red Bull', 256, 142);

    // Yellow sun and the two red charging bulls.
    const sun = g.createRadialGradient(246, 211, 4, 256, 224, 48);
    sun.addColorStop(0, '#fff39a');
    sun.addColorStop(0.55, '#f5d30a');
    sun.addColorStop(1, '#d9a900');
    g.fillStyle = sun;
    g.beginPath(); g.arc(256, 224, 45, 0, Math.PI * 2); g.fill();
    drawRedBull(g, 214, 224, 0.82, 1);
    drawRedBull(g, 298, 224, 0.82, -1);

    g.font = '700 20px Rajdhani, Arial, sans-serif';
    g.fillStyle = '#c8102e';
    g.fillText('ENERGY DRINK', 256, 307);
    g.font = '500 15px Rajdhani, Arial, sans-serif';
    g.fillStyle = 'rgba(255,255,255,.88)';
    g.fillText('Vitalizes body and mind', 256, 350);

    g.font = '700 18px Rajdhani, Arial, sans-serif';
    g.fillStyle = '#ffffff';
    g.fillText('250 ml', 256, 454);
    g.font = '500 12px Rajdhani, Arial, sans-serif';
    g.fillText('8.4 FL OZ', 256, 476);

    // Metallic end bands.
    g.fillStyle = 'rgba(255,255,255,.62)'; g.fillRect(0, 0, w, 12);
    g.fillStyle = 'rgba(20,35,55,.28)'; g.fillRect(0, h - 16, w, 16);
  });
}

function drawRedBull(g, x, y, scale, flip) {
  g.save();
  g.translate(x, y);
  g.scale(scale * flip, scale);
  g.fillStyle = '#c8102e';
  g.strokeStyle = '#c8102e';
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // Tail and four legs make the silhouette read as a bull, not a generic blob.
  g.lineWidth = 4;
  g.beginPath(); g.moveTo(-25, -4); g.quadraticCurveTo(-43, -12, -38, -29); g.stroke();
  g.lineWidth = 5;
  for (const [x0, x1] of [[-17, -21], [-5, -2], [10, 14], [20, 25]]) {
    g.beginPath(); g.moveTo(x0, 7); g.lineTo(x1, 27); g.stroke();
  }
  g.beginPath(); g.ellipse(-2, 0, 28, 14, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(23, -8, 14, 11, -0.2, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(35, -5, 9, 6, 0, 0, Math.PI * 2); g.fill();

  // Horns and ear.
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(20, -17); g.quadraticCurveTo(15, -31, 6, -27); g.stroke();
  g.beginPath(); g.moveTo(29, -17); g.quadraticCurveTo(35, -29, 43, -24); g.stroke();
  g.beginPath(); g.ellipse(15, -15, 6, 3, -0.5, 0, Math.PI * 2); g.fill();
  g.restore();
}

/* --------------------------------------------------------- packaging art */
/* Saqe Talaei wrapper: the original red label is framed by golden biscuits,
 * wheat and a steaming tea cup. These are drawn procedurally so the pickup
 * does not depend on a copyrighted product photograph. */
function drawSaqeBiscuit(g, x, y, radius) {
  const biscuit = g.createRadialGradient(x - radius * 0.25, y - radius * 0.3, 2, x, y, radius);
  biscuit.addColorStop(0, '#f7d58e');
  biscuit.addColorStop(0.55, '#dca554');
  biscuit.addColorStop(1, '#a96c28');
  g.fillStyle = biscuit;
  g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(116,65,20,.65)'; g.lineWidth = 3;
  g.beginPath(); g.arc(x, y, radius - 2, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 90; i++) {
    const a = hash2(i, x) * Math.PI * 2;
    const r = Math.sqrt(hash2(i + 9, y)) * radius * 0.88;
    g.fillStyle = i % 3 ? 'rgba(112,65,22,.28)' : 'rgba(255,239,184,.35)';
    g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.8 + hash2(i, 4) * 1.5, 0, 7); g.fill();
  }
  for (let row = -1; row <= 1; row++) {
    for (let col = -2; col <= 2; col++) {
      const hx = x + col * radius * 0.29 + (row % 2) * radius * 0.08;
      const hy = y + row * radius * 0.30;
      if (Math.hypot(hx - x, hy - y) > radius * 0.72) continue;
      g.fillStyle = 'rgba(102,57,19,.72)';
      g.beginPath(); g.arc(hx, hy, radius * 0.045, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,226,166,.38)';
      g.beginPath(); g.arc(hx - 1.5, hy - 1.5, radius * 0.022, 0, 7); g.fill();
    }
  }
}

function drawSaqeTea(g, x, y, scale = 1) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  g.lineCap = 'round';
  // Steam and the red tea surface are the distinctive Saqe pack-shot cue.
  g.strokeStyle = 'rgba(255,245,220,.72)'; g.lineWidth = 4;
  for (const dx of [-18, 0, 18]) {
    g.beginPath(); g.moveTo(dx, -42);
    g.bezierCurveTo(dx - 12, -62, dx + 14, -76, dx, -98); g.stroke();
  }
  g.fillStyle = '#f7f1df';
  g.beginPath(); g.moveTo(-48, -30); g.lineTo(48, -30); g.lineTo(36, 30);
  g.quadraticCurveTo(0, 48, -36, 30); g.closePath(); g.fill();
  g.strokeStyle = '#d7c9a9'; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#a82925';
  g.beginPath(); g.ellipse(0, -29, 43, 10, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#f7f1df'; g.lineWidth = 8;
  g.beginPath(); g.arc(52, -2, 22, -Math.PI / 2, Math.PI / 2); g.stroke();
  g.fillStyle = '#e7dcc4';
  g.beginPath(); g.ellipse(0, 39, 62, 10, 0, 0, Math.PI * 2); g.fill();
  // Small flowers and wheat around the cup.
  for (const [fx, fy, color] of [[-60, 22, '#ef8b32'], [60, 18, '#e84c78']]) {
    g.fillStyle = color;
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      g.beginPath(); g.ellipse(fx + Math.cos(a) * 10, fy + Math.sin(a) * 10, 8, 4, a, 0, 7); g.fill();
    }
    g.fillStyle = '#ffd66e'; g.beginPath(); g.arc(fx, fy, 6, 0, 7); g.fill();
  }
  g.strokeStyle = '#7c9b38'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(58, 32); g.lineTo(82, -48); g.stroke();
  g.fillStyle = '#a8bd4c';
  for (let i = 0; i < 5; i++) {
    g.beginPath(); g.ellipse(66 + i * 3, 12 - i * 12, 6, 13, -0.5, 0, 7); g.fill();
    g.beginPath(); g.ellipse(78 + i * 2, 8 - i * 12, 6, 13, 0.5, 0, 7); g.fill();
  }
  g.restore();
}

function saqePacketTexture() {
  return makeTexture('saqePack', 512, 672, (g, w, h) => {
    const foil = g.createLinearGradient(0, 0, w, h);
    foil.addColorStop(0, '#f8d66f'); foil.addColorStop(0.35, '#e8b43e');
    foil.addColorStop(0.72, '#c88822'); foil.addColorStop(1, '#f4ca58');
    g.fillStyle = foil; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) {
      const x = hash2(i, 2) * w;
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.12)' : 'rgba(112,65,8,.08)';
      g.fillRect(x, 0, 1 + hash2(i, 3) * 3, h);
    }

    // Golden biscuit borders above and below the red central label.
    for (const [x, y, r] of [[72, 100, 60], [256, 94, 72], [440, 100, 60], [72, 578, 60], [256, 586, 72], [440, 578, 60]]) {
      drawSaqeBiscuit(g, x, y, r);
    }
    g.strokeStyle = '#f9dc82'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(0, 158); g.lineTo(w, 158); g.moveTo(0, 520); g.lineTo(w, 520); g.stroke();
    g.strokeStyle = '#a83a24'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, 166); g.lineTo(w, 166); g.moveTo(0, 512); g.lineTo(w, 512); g.stroke();

    const red = g.createLinearGradient(0, 170, 0, 510);
    red.addColorStop(0, '#e52b32'); red.addColorStop(0.55, '#c91625'); red.addColorStop(1, '#a80e1c');
    g.fillStyle = red;
    roundRectPath(g, 40, 174, w - 80, 326, 28); g.fill();
    g.strokeStyle = '#f7cf67'; g.lineWidth = 5;
    roundRectPath(g, 40, 174, w - 80, 326, 28); g.stroke();

    // Barcode and net weight remain small print on the gold foil.
    g.fillStyle = 'rgba(74,42,8,.82)';
    let bx = 26;
    for (let i = 0; i < 28; i++) {
      const bw = 1 + hash2(i, 8) * 3;
      g.fillRect(bx, 18, bw, 25); bx += bw + 1.5 + hash2(i, 9) * 2;
    }
    g.font = '500 14px Vazirmatn, system-ui, sans-serif'; g.textAlign = 'right';
    g.fillText('وزن خالص ۷۵ گرم', w - 24, 32); g.textAlign = 'center';

    g.textBaseline = 'middle';
    g.fillStyle = '#fff8e8'; g.font = FA_BOLD;
    g.fillText('ساقه طلایی', 256, 236);
    g.fillStyle = '#ffe6a6'; g.font = FA_SMALL;
    g.fillText('بیسکویت گندم کامل', 256, 282);
    drawSaqeTea(g, 256, 390, 0.88);
    g.fillStyle = '#fff3cf'; g.font = LAT_BOLD;
    g.fillText('SAQE TALAEI', 256, 458);
    g.fillStyle = '#ffd77a'; g.font = '500 16px Vazirmatn, system-ui, sans-serif';
    g.fillText('بیسکویت سبوسدار', 256, 486);

    // Red wheat badge on the lower-left of the label.
    g.fillStyle = '#f4c34f'; g.beginPath(); g.arc(82, 448, 25, 0, 7); g.fill();
    g.strokeStyle = '#a82925'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(82, 466); g.lineTo(82, 430); g.stroke();
    g.fillStyle = '#a82925';
    for (let i = 0; i < 4; i++) {
      g.beginPath(); g.ellipse(75, 438 + i * 7, 5, 3, -0.5, 0, 7); g.fill();
      g.beginPath(); g.ellipse(89, 438 + i * 7, 5, 3, 0.5, 0, 7); g.fill();
    }

    const sheen = g.createLinearGradient(0, h, w, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)'); sheen.addColorStop(0.44, 'rgba(255,255,255,.20)');
    sheen.addColorStop(0.54, 'rgba(255,255,255,0)'); g.fillStyle = sheen; g.fillRect(0, 0, w, h);
    const edge = g.createLinearGradient(0, 0, w, 0);
    edge.addColorStop(0, 'rgba(80,40,4,.38)'); edge.addColorStop(0.12, 'rgba(80,40,4,0)');
    edge.addColorStop(0.88, 'rgba(80,40,4,0)'); edge.addColorStop(1, 'rgba(80,40,4,.38)');
    g.fillStyle = edge; g.fillRect(0, 0, w, h);
  });
}

/* Titap's original wrapper uses a red foil field, a large gold oval and a
 * layered wafer pack shot. Draw the sandwich in perspective instead of using
 * a flat chocolate-bar icon. */
function drawTitapWafer(g) {
  const x = 220, width = 280, skew = 55;
  const layers = [
    { y: 302, h: 30, front: '#b97b42', side: '#85502a' },
    { y: 270, h: 32, front: '#f0d49a', side: '#c49a5e' },
    { y: 238, h: 32, front: '#4a2415', side: '#2b140c' },
  ];
  for (const layer of layers) {
    const { y, h } = layer;
    g.fillStyle = layer.side;
    g.beginPath();
    g.moveTo(x + width, y - skew); g.lineTo(x + width + 28, y - skew - 23);
    g.lineTo(x + width + 28, y - skew - 23 + h); g.lineTo(x + width, y - skew + h);
    g.closePath(); g.fill();
    g.fillStyle = layer.front;
    g.beginPath();
    g.moveTo(x, y); g.lineTo(x + width, y - skew);
    g.lineTo(x + width, y - skew + h); g.lineTo(x, y + h);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(70,35,15,.45)'; g.lineWidth = 2; g.stroke();
    g.strokeStyle = 'rgba(255,239,196,.38)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + 5, y + 3); g.lineTo(x + width - 4, y - skew + 3); g.stroke();
  }

  // Chocolate top and its fine swirls.
  const top = g.createLinearGradient(x, 180, x + width, 250);
  top.addColorStop(0, '#6b3520'); top.addColorStop(0.5, '#3b1c10'); top.addColorStop(1, '#241008');
  g.fillStyle = top;
  g.beginPath();
  g.moveTo(x, 238); g.lineTo(x + width, 183); g.lineTo(x + width + 28, 160); g.lineTo(x + 28, 215);
  g.closePath(); g.fill();
  g.strokeStyle = '#8b4a29'; g.lineWidth = 3; g.stroke();
  g.save();
  g.beginPath();
  g.moveTo(x, 238); g.lineTo(x + width, 183); g.lineTo(x + width + 28, 160); g.lineTo(x + 28, 215);
  g.closePath(); g.clip();
  g.strokeStyle = 'rgba(222,157,94,.72)'; g.lineWidth = 5; g.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(245 + i * 48, 225 - i * 8);
    g.bezierCurveTo(270 + i * 48, 190 - i * 5, 310 + i * 48, 205 - i * 8, 330 + i * 48, 174 - i * 5);
    g.stroke();
  }
  g.restore();
}

function titapPacketTexture() {
  return makeTexture('titapPack', 768, 512, (g, w, h) => {
    const foil = g.createLinearGradient(0, 0, w, h);
    foil.addColorStop(0, '#ed3942'); foil.addColorStop(0.35, '#c71928');
    foil.addColorStop(0.72, '#9e101d'); foil.addColorStop(1, '#df2632');
    g.fillStyle = foil; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 360; i++) {
      const x = hash2(i, 14) * w;
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.11)' : 'rgba(55,0,5,.13)';
      g.fillRect(x, 0, 1 + hash2(i, 15) * 3, h);
    }

    // The signature gold oval sits behind the wafer, not behind a white panel.
    const gold = g.createRadialGradient(340, 190, 20, 384, 256, 250);
    gold.addColorStop(0, '#fff0a6'); gold.addColorStop(0.45, '#f2ce65');
    gold.addColorStop(1, '#c88a27');
    g.fillStyle = gold;
    g.beginPath(); g.ellipse(384, 256, 235, 165, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#9c5c18'; g.lineWidth = 5; g.stroke();
    g.strokeStyle = 'rgba(255,248,190,.7)'; g.lineWidth = 3;
    g.beginPath(); g.ellipse(384, 256, 222, 152, 0, 0, Math.PI * 2); g.stroke();

    drawTitapWafer(g);

    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#4a2415'; g.font = FA_BOLD;
    g.fillText('تی‌تاپ', 384, 82);
    g.fillStyle = '#4a2415'; g.font = '700 48px Rajdhani, system-ui, sans-serif';
    g.fillText('TI-TRAP', 384, 405);
    g.save();
    g.translate(690, 256); g.rotate(-Math.PI / 2);
    g.fillStyle = '#f8d56e'; g.font = '700 30px Rajdhani, system-ui, sans-serif';
    g.fillText('GOLDEN', 0, 0); g.restore();
    g.fillStyle = '#fff0c4'; g.font = FA_SMALL;
    g.fillText('ویفر شکلاتی', 384, 452);

    // Small foil seal and edge shading keep the wrapper readable in the arena.
    g.fillStyle = 'rgba(255,245,190,.75)'; g.fillRect(30, 458, 92, 18);
    g.fillStyle = '#a61925'; g.font = '700 11px Rajdhani, system-ui, sans-serif';
    g.fillText('GOLDEN WAFER', 76, 467);
    const sheen = g.createLinearGradient(0, h, w, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)'); sheen.addColorStop(0.44, 'rgba(255,255,255,.18)');
    sheen.addColorStop(0.54, 'rgba(255,255,255,0)'); g.fillStyle = sheen; g.fillRect(0, 0, w, h);
    const edge = g.createLinearGradient(0, 0, w, 0);
    edge.addColorStop(0, 'rgba(60,4,8,.42)'); edge.addColorStop(0.12, 'rgba(60,4,8,0)');
    edge.addColorStop(0.88, 'rgba(60,4,8,0)'); edge.addColorStop(1, 'rgba(60,4,8,.42)');
    g.fillStyle = edge; g.fillRect(0, 0, w, h);
  });
}

/* ------------------------------------------------------- surface detail maps */
/* crinkled foil: broad pillow folds, fine creases, and vertical crimp ridges
 * near the seals so the bag catches light like a real flow-wrap */
function packetNormalTexture() {
  return normalFromHeight('packetNormal', 256, 336, (u, v) => {
    let h = fbm(u * 9, v * 12, 3) * 0.55;
    h += fbm(u * 27 + 13, v * 31 + 7, 2) * 0.26;
    const edge = Math.min(u, 1 - u);
    if (edge < 0.09) h += Math.sin(u * Math.PI * 2 * 44) * 0.45 * (1 - edge / 0.09);
    return h;
  }, 3.4);
}

/* brushed aluminium: streaking that runs around the can */
function canNormalTexture() {
  return normalFromHeight('canNormal', 256, 256, (u, v) => (
    vnoise(u * 48, 0.5) * 0.55 + vnoise(u * 19, v * 6) * 0.3 + fbm(u * 9, v * 5, 2) * 0.15
  ), 0.85);
}

/* --------------------------------------------------------------- materials */
const _mat = {};

/* --------------------------------------------------------------- the can */
function buildEnergyCan() {
  if (!_mat.canBody) {
    _mat.canBody = new THREE.MeshStandardMaterial({ map: canLabelTexture(), normalMap: canNormalTexture(), normalScale: new THREE.Vector2(0.045, 0.045), envMapIntensity: 1.35, roughness: 0.23, metalness: 0.68, emissive: 0x071426, emissiveIntensity: 0.32 });
    _mat.canMetal = new THREE.MeshStandardMaterial({ color: 0xe1e6eb, normalMap: canNormalTexture(), normalScale: new THREE.Vector2(0.05, 0.05), envMapIntensity: 1.45, roughness: 0.18, metalness: 0.94, emissive: 0x17202c, emissiveIntensity: 0.35 });
    _mat.canGold = new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.24, metalness: 0.85, emissive: 0x6b4a08, emissiveIntensity: 0.9 });
  }
  const g = new THREE.Group();

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.52, 48, 1, false), _mat.canBody);
  // Cylinder UV zero is on the rear; turn the Red Bull lockup toward +Z.
  body.rotation.y = Math.PI;
  body.castShadow = true;
  g.add(body);

  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.145, 0.065, 48), _mat.canMetal);
  shoulder.position.y = 0.2925;
  g.add(shoulder);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.025, 48), _mat.canMetal);
  neck.position.y = 0.3375;
  g.add(neck);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.011, 8, 48), _mat.canMetal);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.354;
  g.add(rim);
  const lid = new THREE.Mesh(new THREE.CircleGeometry(0.094, 48), _mat.canMetal);
  lid.rotation.x = -Math.PI / 2;
  lid.position.y = 0.353;
  g.add(lid);
  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.012, 0.036), _mat.canMetal);
  tab.position.set(0.023, 0.362, 0);
  g.add(tab);
  const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 12), _mat.canMetal);
  rivet.position.set(-0.009, 0.361, 0);
  g.add(rivet);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.125, 0.025, 48), _mat.canMetal);
  base.position.y = -0.2725;
  g.add(base);
  const baseRim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.007, 8, 48), _mat.canMetal);
  baseRim.rotation.x = Math.PI / 2;
  baseRim.position.y = -0.285;
  g.add(baseRim);
  return g;
}

/* ------------------------------------------------------------- packaged bag
 * A flow-wrapped snack pack: puffed body, printed front/back, two crimped
 * fin seals. The bag faces +Z so the printed art reads from the front.
 */
function packetGroup(width, height, depth, faceMat, foilMat, sealMat = foilMat) {
  const g = new THREE.Group();
  const parts = slabParts(width, height, depth, 0.05, 0.016);

  const body = new THREE.Mesh(parts.body, foilMat);
  g.add(body);

  const front = new THREE.Mesh(parts.top, faceMat);
  front.position.z = depth / 2 + 0.0015;
  g.add(front);

  const back = new THREE.Mesh(parts.top, faceMat);
  back.rotation.y = Math.PI;
  back.position.z = -depth / 2 - 0.0015;
  g.add(back);

  // Crimped fin seals inherit the wrapper's gold or red foil colour.
  const sealGeo = new THREE.BoxGeometry(0.034, height * 0.88, 0.014);
  for (const sx of [-1, 1]) {
    const seal = new THREE.Mesh(sealGeo, sealMat);
    seal.position.set(sx * (width / 2 + 0.015), 0, 0);
    g.add(seal);
  }

  return g;
}

function saqeCylinderWrapTexture() {
  const source = saqePacketTexture().image;
  return makeTexture('saqeCylinderWrap', 2048, 672, (g, w, h) => {
    const foil = g.createLinearGradient(0, 0, w, h);
    foil.addColorStop(0, '#f8d66f');
    foil.addColorStop(0.35, '#e8b43e');
    foil.addColorStop(0.72, '#c88822');
    foil.addColorStop(1, '#f4ca58');
    g.fillStyle = foil;
    g.fillRect(0, 0, w, h);
    // Four preserved label panels wrap around the cylinder, keeping the
    // branding readable from every side of the rotating pickup.
    for (let i = 0; i < 4; i++) {
      const x = i * 512;
      g.drawImage(source, x, 0, 512, h);
      g.fillStyle = 'rgba(255,231,157,.42)';
      g.fillRect(x + 3, 0, 3, h);
      g.fillStyle = 'rgba(91,52,8,.32)';
      g.fillRect(x + 508, 0, 4, h);
    }
  }, { repeat: true });
}

function buildSaqePacket() {
  if (!_mat.saqePack) {
    _mat.saqePack = new THREE.MeshStandardMaterial({ map: saqePacketTexture(), normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.32, metalness: 0.28, emissive: 0x260306, emissiveIntensity: 0.35 });
    _mat.saqeFoil = new THREE.MeshStandardMaterial({ color: 0xd9a233, normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.33, metalness: 0.62, emissive: 0x3a2606, emissiveIntensity: 0.7 });
    _mat.saqeCylinder = new THREE.MeshStandardMaterial({
      map: saqeCylinderWrapTexture(), normalMap: packetNormalTexture(),
      normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.30, metalness: 0.42,
      emissive: 0x260306, emissiveIntensity: 0.28,
    });
  }

  const group = new THREE.Group();
  group.name = 'Saqe Golden Stem cylindrical package';
  group.userData.artStyle = 'cylindrical';
  const radius = 0.21;
  const height = 0.46;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 64, 1, false),
    [_mat.saqeCylinder, _mat.saqeFoil, _mat.saqeFoil],
  );
  // Match the energy can's UV orientation so a label panel faces +Z.
  body.rotation.y = Math.PI;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  for (const y of [-height / 2, height / 2]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.94, 0.012, 8, 64), _mat.saqeFoil);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = y;
    rim.castShadow = true;
    group.add(rim);
  }
  return group;
}

function buildTitapPacket() {
  if (!_mat.titapPack) {
    _mat.titapPack = new THREE.MeshStandardMaterial({ map: titapPacketTexture(), normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.30, metalness: 0.30, emissive: 0x260306, emissiveIntensity: 0.35 });
    _mat.titapFoil = new THREE.MeshStandardMaterial({ color: 0xa81c24, normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.32, metalness: 0.60, emissive: 0x360608, emissiveIntensity: 0.75 });
  }
  return packetGroup(0.54, 0.30, 0.12, _mat.titapPack, _mat.titapFoil);
}


/* ---------------------------------------------------------------- sneaker */
/* A credited Air Force 1 Low model is much more faithful than a procedural
 * approximation. It is loaded once and cloned for each speed pickup so the
 * existing synchronous buildPowerIcon API and pickup rotation stay intact. */
const SNEAKER_ASSET_URL = '/models/af1.glb';
const SNEAKER_PARTS = new Set(['sole', 'lining', 'overlay', 'upper', 'laces', 'tongue', 'swoosh', 'heelTab']);
let sneakerSourcePromise = null;

function sneakerPartName(object) {
  let current = object;
  while (current) {
    if (SNEAKER_PARTS.has(current.name)) return current.name;
    current = current.parent;
  }
  return 'upper';
}

function prepareSneakerMaterials(root) {
  const materials = new Map();
  root.traverse((object) => {
    if (!object.isMesh) return;
    const part = sneakerPartName(object);
    const sourceMaterial = object.material;
    const key = `${part}:${sourceMaterial.uuid}`;
    if (!materials.has(key)) {
      const material = sourceMaterial.clone();
      const isSwoosh = part === 'swoosh';
      material.color.set(isSwoosh ? 0x111318 : 0xf4f4f1);
      material.roughness = part === 'sole' ? 0.62 : isSwoosh ? 0.42 : 0.68;
      material.metalness = 0.02;
      material.envMapIntensity = 0.8;
      if (isSwoosh) material.map = null;
      material.needsUpdate = true;
      materials.set(key, material);
    }
    object.material = materials.get(key);
    object.castShadow = true;
    object.receiveShadow = true;
  });
}

async function loadSneakerSource() {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(SNEAKER_ASSET_URL);
  const source = gltf.scene;
  prepareSneakerMaterials(source);
  source.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(source);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const normalized = new THREE.Group();
  normalized.name = 'AirForce1Pickup';
  source.position.sub(center);
  normalized.add(source);
  normalized.scale.setScalar(0.72 / size.x);
  normalized.updateMatrixWorld(true);
  return normalized;
}

function loadSneakerSourceOnce() {
  if (!sneakerSourcePromise) {
    sneakerSourcePromise = loadSneakerSource().catch((error) => {
      sneakerSourcePromise = null;
      throw error;
    });
  }
  return sneakerSourcePromise;
}

export function buildSneaker() {
  const group = new THREE.Group();
  group.name = 'Speed pickup sneaker';
  group.userData.ready = loadSneakerSourceOnce().then((source) => {
    group.add(source.clone(true));
    return group;
  }).catch((error) => {
    group.userData.error = error;
    console.error('Unable to load sneaker pickup art', error);
  });
  return group;
}


export function buildHealthItem(kind) {
  if (kind === 'saqe') return buildSaqePacket();
  if (kind === 'titap') return buildTitapPacket();
  return buildEnergyCan();
}
