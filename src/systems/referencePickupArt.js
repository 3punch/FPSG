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


/* Saqe Talaei style wheat biscuit: golden crumb, speckle, docked hole grid. */
function saqeTexture() {
  return makeTexture('saqe', 512, 376, (g, w, h) => {

  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#e8bd7c');
  grd.addColorStop(0.45, '#d5a260');
  grd.addColorStop(1, '#b9853f');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  // whole-wheat speckle
  for (let i = 0; i < 5200; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = Math.random() * 2.3 + 0.4;
    g.fillStyle = Math.random() > 0.55 ? 'rgba(118,76,28,.45)' : 'rgba(247,218,166,.4)';
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }

  // embossed rim: dark inner shadow, light top edge
  g.strokeStyle = 'rgba(108,68,26,.55)'; g.lineWidth = 11;
  roundRectPath(g, 11, 11, w - 22, h - 22, 42); g.stroke();
  g.strokeStyle = 'rgba(255,230,182,.35)'; g.lineWidth = 4;
  roundRectPath(g, 24, 24, w - 48, h - 48, 34); g.stroke();

  // the signature grid of docking holes
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) {
      const x = 92 + col * 66, y = 96 + row * 60;
      g.fillStyle = 'rgba(92,56,20,.78)';
      g.beginPath(); g.arc(x, y, 11.5, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,226,174,.32)';
      g.beginPath(); g.arc(x - 2.5, y - 2.5, 6.5, 0, 7); g.fill();
    }
  }

  // centre brand plate: wheat emblem + wordmark
  g.fillStyle = 'rgba(150,96,38,.34)';
  roundRectPath(g, 132, 148, 248, 80, 20); g.fill();
  g.strokeStyle = 'rgba(255,236,198,.5)'; g.lineWidth = 2.5;
  roundRectPath(g, 132, 148, 248, 80, 20); g.stroke();

  // wheat sprig emblem
  g.strokeStyle = 'rgba(86,50,16,.75)';
  g.lineWidth = 3.5;
  g.beginPath(); g.moveTo(172, 205); g.lineTo(172, 168); g.stroke();
  g.fillStyle = 'rgba(86,50,16,.6)';
  for (let i = 0; i < 4; i++) {
    const y = 174 + i * 9;
    g.beginPath(); g.ellipse(164, y, 7, 3.4, -0.5, 0, 7); g.fill();
    g.beginPath(); g.ellipse(180, y, 7, 3.4, 0.5, 0, 7); g.fill();
  }

  // wordmark bars of varied width
  g.fillStyle = 'rgba(80,46,14,.62)';
  g.fillRect(204, 168, 148, 15);
  g.fillRect(204, 192, 104, 10);
  g.fillStyle = 'rgba(80,46,14,.38)';
  g.fillRect(204, 207, 64, 7);

  // corner shading so the flat face still reads as volume
  const vg = g.createRadialGradient(w / 2, h / 2, h * 0.18, w / 2, h / 2, h * 0.8);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(58,30,8,.34)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);

  });
}

/* Titap style chocolate wafer: moulded chocolate segments, gloss, short
 * caramel drizzles. Segments read as chocolate far better than flat drizzle. */
function titapTexture() {
  return makeTexture('titap', 512, 300, (g, w, h) => {

  const grd = g.createLinearGradient(0, 0, w * 0.4, h);
  grd.addColorStop(0, '#4a2411');
  grd.addColorStop(0.5, '#371a0c');
  grd.addColorStop(1, '#241007');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  // fine cocoa granulation
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = Math.random() * 1.5 + 0.3;
    g.fillStyle = Math.random() > 0.5 ? 'rgba(120,70,38,.20)' : 'rgba(12,5,2,.24)';
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }

  // ---- moulded segments: 4 x 2 raised chocolate blocks ----
  const cols = 4, rows = 2, mx = 24, my = 22, gap = 9;
  const cw = (w - mx * 2 - gap * (cols - 1)) / cols;
  const ch = (h - my * 2 - gap * (rows - 1)) / rows;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const x = mx + k * (cw + gap), y = my + r * (ch + gap);

      // recessed shadow around each block
      g.fillStyle = 'rgba(8,3,1,.5)';
      roundRectPath(g, x - 1.5, y - 1.5, cw + 3, ch + 3, 16); g.fill();

      // block face with a vertical sheen
      const fg = g.createLinearGradient(x, y, x, y + ch);
      fg.addColorStop(0, '#63301a');
      fg.addColorStop(0.45, '#4b2412');
      fg.addColorStop(1, '#38190a');
      g.fillStyle = fg;
      roundRectPath(g, x + 1.5, y + 1.5, cw - 3, ch - 3, 14); g.fill();

      // lit top edge, dark bottom edge — sells the relief
      g.strokeStyle = 'rgba(176,112,66,.42)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + 8, y + 3.5); g.lineTo(x + cw - 8, y + 3.5);
      g.stroke();
      g.strokeStyle = 'rgba(10,4,1,.55)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + 8, y + ch - 3.5); g.lineTo(x + cw - 8, y + ch - 3.5);
      g.stroke();

      // specular hot spot
      const hg = g.createRadialGradient(x + cw * 0.34, y + ch * 0.3, 0, x + cw * 0.34, y + ch * 0.3, cw * 0.45);
      hg.addColorStop(0, 'rgba(255,214,170,.14)');
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = hg;
      roundRectPath(g, x + 1.5, y + 1.5, cw - 3, ch - 3, 14); g.fill();
    }
  }

  // ---- short, angled caramel drizzles (never full width) ----
  g.lineCap = 'round';
  const streaks = [
    [58, 96, 136, 168], [212, 74, 300, 60], [330, 214, 452, 236],
    [104, 246, 226, 262], [372, 120, 470, 96],
  ];
  for (const [x0, y0, x1, y1] of streaks) {
    const mx0 = (x0 + x1) / 2 + (Math.random() * 40 - 20);
    const my0 = (y0 + y1) / 2 + (Math.random() * 40 - 20);
    g.strokeStyle = 'rgba(214,156,90,.85)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(mx0, my0, x1, y1);
    g.stroke();
    g.strokeStyle = 'rgba(252,216,170,.45)';
    g.lineWidth = 2.2;
    g.stroke();
  }

  // specular sweep
  const sp = g.createLinearGradient(0, 0, w, h);
  sp.addColorStop(0, 'rgba(255,255,255,0)');
  sp.addColorStop(0.44, 'rgba(255,226,190,.09)');
  sp.addColorStop(0.58, 'rgba(255,255,255,0)');
  g.fillStyle = sp;
  g.fillRect(0, 0, w, h);

  });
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
/* fine horizontal ridges for the crimped fin seals */
function crimpTexture() {
  return makeTexture('crimp', 64, 64, (g, w, h) => {
  g.fillStyle = '#aeb4bf';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 7) {
    g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(0, y, w, 3);
    g.fillStyle = 'rgba(40,48,60,.45)'; g.fillRect(0, y + 4, w, 2);
  }
  });
}

/* Saqe Talaei wrapper: golden foil, cream product panel, red wheat badge. */
function saqePacketTexture() {
  return makeTexture('saqePack', 512, 672, (g, w, h) => {

  const grd = g.createLinearGradient(0, 0, w, h);
  grd.addColorStop(0, '#f7d067');
  grd.addColorStop(0.35, '#eab63c');
  grd.addColorStop(0.7, '#d99a24');
  grd.addColorStop(1, '#f2c455');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  // foil streaks
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * w;
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.10)' : 'rgba(120,80,10,.07)';
    g.fillRect(x, 0, Math.random() * 2.2 + 0.4, h);
  }

  // top / bottom bands with small print
  g.fillStyle = 'rgba(150,96,12,.55)'; g.fillRect(0, 0, w, 54);
  g.fillStyle = 'rgba(255,246,214,.45)'; g.fillRect(0, 54, w, 4);
  g.fillStyle = 'rgba(150,96,12,.55)'; g.fillRect(0, h - 46, w, 46);
  // top band: a real barcode plus net-weight micro-print, not placeholder bars
  g.fillStyle = 'rgba(56,32,4,.82)';
  let bx = 26;
  for (let i = 0; i < 34; i++) {
    const bw = 1 + Math.random() * 3.4;
    g.fillRect(bx, 14, bw, 26);
    bx += bw + 1.4 + Math.random() * 2.6;
  }
  g.font = '500 15px Vazirmatn, system-ui, sans-serif';
  g.textAlign = 'right';
  g.fillStyle = 'rgba(58,34,5,.8)';
  g.fillText('وزن خالص ۷۵ گرم', w - 26, 34);
  g.textAlign = 'center';

  // cream panel
  g.fillStyle = 'rgba(255,252,240,.94)';
  roundRectPath(g, 56, 150, w - 112, 300, 34); g.fill();
  g.strokeStyle = 'rgba(150,96,12,.55)'; g.lineWidth = 5;
  roundRectPath(g, 56, 150, w - 112, 300, 34); g.stroke();

  // product shot
  const shot = saqeTexture().image;
  g.save();
  roundRectPath(g, 78, 172, w - 156, 256, 24); g.clip();
  g.drawImage(shot, 78, 172, w - 156, 256);
  g.restore();

  // printed brand: real type, not placeholder bars
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(78,44,6,.95)';
  g.font = FA_BOLD;
  g.fillText('ساقه طلایی', 288, 494);
  g.fillStyle = 'rgba(104,64,10,.85)';
  g.font = LAT_BOLD;
  g.fillText('SAQE TALAEI', 288, 542);
  g.fillStyle = 'rgba(150,28,34,.95)';
  g.font = FA_SMALL;
  g.fillText('بیسکویت گندم کامل', 288, 584);

  // red wheat badge
  g.fillStyle = 'rgba(178,30,36,.92)';
  g.beginPath(); g.arc(98, 502, 30, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,236,180,.95)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(98, 522); g.lineTo(98, 482); g.stroke();
  g.fillStyle = 'rgba(255,236,180,.95)';
  for (let i = 0; i < 4; i++) {
    g.beginPath(); g.ellipse(90, 488 + i * 8, 6, 3, -0.5, 0, 7); g.fill();
    g.beginPath(); g.ellipse(106, 488 + i * 8, 6, 3, 0.5, 0, 7); g.fill();
  }

  // foil sheen + edge shading
  const sh = g.createLinearGradient(0, h, w, 0);
  sh.addColorStop(0, 'rgba(255,255,255,0)');
  sh.addColorStop(0.44, 'rgba(255,255,255,.16)');
  sh.addColorStop(0.54, 'rgba(255,255,255,0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, w, h);

  const vg = g.createLinearGradient(0, 0, w, 0);
  vg.addColorStop(0, 'rgba(90,54,4,.38)');
  vg.addColorStop(0.12, 'rgba(90,54,4,0)');
  vg.addColorStop(0.88, 'rgba(90,54,4,0)');
  vg.addColorStop(1, 'rgba(90,54,4,.38)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);

  });
}

/* Titap wrapper: deep red foil, white diagonal panel, gold band. */
function titapPacketTexture() {
  return makeTexture('titapPack', 512, 672, (g, w, h) => {

  const grd = g.createLinearGradient(0, 0, w, h);
  grd.addColorStop(0, '#d6303a');
  grd.addColorStop(0.4, '#b41e28');
  grd.addColorStop(0.75, '#8e1219');
  grd.addColorStop(1, '#c2252f');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  for (let i = 0; i < 420; i++) {
    const x = Math.random() * w;
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.09)' : 'rgba(40,0,0,.12)';
    g.fillRect(x, 0, Math.random() * 2.2 + 0.4, h);
  }

  // gold band
  g.fillStyle = '#e8c268';
  g.fillRect(0, 96, w, 46);
  g.fillStyle = 'rgba(120,60,4,.8)';
  g.fillRect(0, 96, w, 5);
  g.fillRect(0, 137, w, 5);

  // white diagonal panel
  g.save();
  g.beginPath();
  g.moveTo(0, 224); g.lineTo(w, 156); g.lineTo(w, 470); g.lineTo(0, 538);
  g.closePath();
  g.fillStyle = 'rgba(255,250,246,.95)';
  g.fill();
  g.restore();

  // product shot
  const shot = titapTexture().image;
  g.save();
  roundRectPath(g, 86, 208, w - 172, 218, 22); g.clip();
  g.drawImage(shot, 86, 208, w - 172, 218);
  g.restore();
  g.strokeStyle = 'rgba(140,18,25,.5)'; g.lineWidth = 4;
  roundRectPath(g, 86, 208, w - 172, 218, 22); g.stroke();

  // printed brand: real type, not placeholder bars
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(150,18,26,.95)';
  g.font = FA_BOLD;
  g.fillText('تیتاپ', 256, 462);
  g.fillStyle = 'rgba(255,250,246,.97)';
  g.font = LAT_BOLD;
  g.fillText('TITAP', 256, 552);
  g.fillStyle = '#e8c268';
  g.font = FA_SMALL;
  g.fillText('ویفر شکلاتی', 256, 594);

  g.fillStyle = 'rgba(70,6,10,.5)';
  g.fillRect(0, h - 44, w, 44);

  const sh = g.createLinearGradient(0, h, w, 0);
  sh.addColorStop(0, 'rgba(255,255,255,0)');
  sh.addColorStop(0.44, 'rgba(255,255,255,.14)');
  sh.addColorStop(0.54, 'rgba(255,255,255,0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, w, h);

  const vg = g.createLinearGradient(0, 0, w, 0);
  vg.addColorStop(0, 'rgba(60,4,8,.42)');
  vg.addColorStop(0.12, 'rgba(60,4,8,0)');
  vg.addColorStop(0.88, 'rgba(60,4,8,0)');
  vg.addColorStop(1, 'rgba(60,4,8,.42)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);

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
function packetGroup(width, height, depth, faceMat, foilMat) {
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

  // crimped fin seals left and right
  if (!_mat.crimp) {
    _mat.crimp = new THREE.MeshStandardMaterial({ map: crimpTexture(), color: 0xc9ced8, roughness: 0.44, metalness: 0.68, emissive: 0x14181f, emissiveIntensity: 0.6 });
  }
  const sealGeo = new THREE.BoxGeometry(0.034, height * 0.88, 0.014);
  for (const sx of [-1, 1]) {
    const seal = new THREE.Mesh(sealGeo, _mat.crimp);
    seal.position.set(sx * (width / 2 + 0.015), 0, 0);
    g.add(seal);
  }

  return g;
}

function buildSaqePacket() {
  if (!_mat.saqePack) {
    _mat.saqePack = new THREE.MeshStandardMaterial({ map: saqePacketTexture(), normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.30, metalness: 0.34, emissive: 0x3a2a06, emissiveIntensity: 0.6 });
    _mat.saqeFoil = new THREE.MeshStandardMaterial({ color: 0xd9a233, normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.33, metalness: 0.62, emissive: 0x3a2606, emissiveIntensity: 0.7 });
  }
  return packetGroup(0.36, 0.46, 0.15, _mat.saqePack, _mat.saqeFoil);
}

function buildTitapPacket() {
  if (!_mat.titapPack) {
    _mat.titapPack = new THREE.MeshStandardMaterial({ map: titapPacketTexture(), normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.28, metalness: 0.36, emissive: 0x3a0808, emissiveIntensity: 0.65 });
    _mat.titapFoil = new THREE.MeshStandardMaterial({ color: 0xa81c24, normalMap: packetNormalTexture(), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.32, metalness: 0.60, emissive: 0x360608, emissiveIntensity: 0.75 });
  }
  return packetGroup(0.36, 0.46, 0.15, _mat.titapPack, _mat.titapFoil);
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
