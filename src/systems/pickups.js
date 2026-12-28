/* DUSK PROTOCOL — health/armor pickups and rotating powerups */
import * as THREE from 'three';
import { PICKUP_SPOTS, POWERUP_SPOTS } from '../world/arena.js';
import { glowTexture, rand, TAU } from '../core/utils.js';

/* ---------------------------------------------------------------- palette */
const HEALTH_COLOR = 0x2fd8c0;
const ARMOR_COLOR = 0x45a8ff;
const POWER_COLORS = { amp: 0xff9a3c, speed: 0xf2f5fa, vision: 0x36f0ff, shield: 0x45a8ff };
/* how long each power lasts, in seconds */
const POWER_DURATION = { amp: 8, shield: 8, speed: 15, vision: 15 };

/* Health comes in three "products", each with its own heal size and tint:
 *   health -> energy can      +35
 *   titap  -> chocolate wafer +50
 *   saqe   -> wheat biscuit   full restore
 */
const HEALTH_ITEMS = {
  health: { color: 0x2fd8c0, label: '+35 HEALTH', heal: 35 },
  titap: { color: 0xd08a3c, label: '+50 HEALTH', heal: 50 },
  saqe: { color: 0xf5b942, label: 'FULL RESTORE', heal: Infinity },
};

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

/* A rounded bar lying in XY, extruded along Z — used for ticks and straps. */
function barGeometry(len, thick, depth) {
  const g = new THREE.ExtrudeGeometry(roundRectShape(len, thick, thick * 0.45), {
    depth: depth - 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002,
    bevelSegments: 1, curveSegments: 8,
  });
  g.center();
  return g;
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

/* Energy can label: brushed aluminium, twin blue diagonals, gold bolt. */
function canLabelTexture() {
  return makeTexture('can', 512, 512, (g, w, h) => {

  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#f0f3f8');
  grd.addColorStop(0.34, '#ccd2da');
  grd.addColorStop(0.62, '#aab2bd');
  grd.addColorStop(1, '#e6ebf2');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  // vertical brushed-metal streaks — few and low-contrast, otherwise they
  // alias into moire at the size a pickup is actually drawn on screen
  for (let i = 0; i < 80; i++) {
    const x = Math.random() * w;
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(70,80,96,.04)';
    g.fillRect(x, 0, Math.random() * 6 + 2, h);
  }

  // brand lockup — real type, not placeholder bars
  g.textAlign = 'center';
  const halo = g.createRadialGradient(256, 128, 12, 256, 128, 150);
  halo.addColorStop(0, 'rgba(255,255,255,.6)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo;
  g.fillRect(96, 34, 320, 190);

  g.font = '700 92px Vazirmatn, Rajdhani, system-ui, sans-serif';
  g.fillStyle = 'rgba(15,25,43,.94)';
  g.fillText('رعد', 256, 140);

  // Latin sub-mark, letter-spaced by hand so it centres on the wrap
  g.font = '700 28px Rajdhani, system-ui, sans-serif';
  g.fillStyle = 'rgba(18,58,143,.95)';
  const mark = 'RAD ENERGY';
  const track = 5;
  let total = -track;
  for (const ch of mark) total += g.measureText(ch).width + track;
  let mx = 256 - total / 2;
  for (const ch of mark) {
    g.fillText(ch, mx, 182);
    mx += g.measureText(ch).width + track;
  }

  // chevron sweep, symmetric about the centre so it tiles around the can
  g.save();
  g.lineJoin = 'miter';
  g.strokeStyle = '#123a8f';
  g.lineWidth = 78;
  g.beginPath();
  g.moveTo(-8, 322); g.lineTo(256, 230); g.lineTo(520, 322);
  g.stroke();
  g.strokeStyle = 'rgba(13,44,110,.5)';
  g.lineWidth = 24;
  g.beginPath();
  g.moveTo(-8, 394); g.lineTo(256, 324); g.lineTo(520, 394);
  g.stroke();
  g.restore();

  // gold lightning bolt, centred so it stays visible as the can spins
  g.beginPath();
  g.moveTo(282, 190);
  g.lineTo(214, 308);
  g.lineTo(252, 308);
  g.lineTo(228, 394);
  g.lineTo(302, 270);
  g.lineTo(262, 270);
  g.closePath();
  const bolt = g.createLinearGradient(220, 190, 300, 394);
  bolt.addColorStop(0, '#fff2b0');
  bolt.addColorStop(0.45, '#f5c93f');
  bolt.addColorStop(1, '#cf9a14');
  g.fillStyle = bolt;
  g.fill();
  g.strokeStyle = 'rgba(90,58,4,.55)';
  g.lineWidth = 2.5;
  g.stroke();

  // weight micro-print along the base
  g.fillStyle = 'rgba(18,58,143,.85)';
  g.fillRect(176, 436, 160, 9);
  g.fillStyle = 'rgba(30,42,60,.5)';
  g.font = '700 17px Rajdhani, system-ui, sans-serif';
  g.fillText('350 ML', 256, 472);

  // metal rims
  g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(0, 0, w, 12);
  g.fillStyle = 'rgba(0,0,0,.32)'; g.fillRect(0, h - 16, w, 16);

  });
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

/* woven mesh for the sneaker upper */
function sneakerNormalTexture() {
  return normalFromHeight('sneakerNormal', 128, 128, (u, v) => {
    const wx = Math.sin(u * Math.PI * 2 * 22) * 0.5 + 0.5;
    const wy = Math.sin(v * Math.PI * 2 * 22) * 0.5 + 0.5;
    return wx * wy * 0.55 + fbm(u * 14, v * 14, 2) * 0.45;
  }, 2.4);
}

/* --------------------------------------------------------------- materials */
const _mat = {};

/* --------------------------------------------------------------- the can */
function buildEnergyCan() {
  if (!_mat.canBody) {
    _mat.canBody = new THREE.MeshStandardMaterial({ map: canLabelTexture(), normalMap: canNormalTexture(), normalScale: new THREE.Vector2(0.05, 0.05), envMapIntensity: 1.25, roughness: 0.26, metalness: 0.74, emissive: 0x1a2030, emissiveIntensity: 0.55 });
    _mat.canMetal = new THREE.MeshStandardMaterial({ color: 0xd3d8e0, normalMap: canNormalTexture(), normalScale: new THREE.Vector2(0.06, 0.06), envMapIntensity: 1.4, roughness: 0.20, metalness: 0.92, emissive: 0x1c222c, emissiveIntensity: 0.5 });
    _mat.canGold = new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.24, metalness: 0.85, emissive: 0x6b4a08, emissiveIntensity: 0.9 });
  }
  const g = new THREE.Group();

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.40, 28, 1, false), _mat.canBody);
  g.add(body);

  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.175, 0.075, 28), _mat.canMetal);
  shoulder.position.y = 0.238;
  g.add(shoulder);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.035, 28), _mat.canMetal);
  neck.position.y = 0.292;
  g.add(neck);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.014, 8, 28), _mat.canGold);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.308;
  g.add(rim);

  const lid = new THREE.Mesh(new THREE.CircleGeometry(0.108, 28), _mat.canMetal);
  lid.rotation.x = -Math.PI / 2;
  lid.position.y = 0.307;
  g.add(lid);

  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.042), _mat.canGold);
  tab.position.set(0.028, 0.315, 0);
  g.add(tab);

  const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.014, 10), _mat.canMetal);
  rivet.position.set(-0.009, 0.314, 0);
  g.add(rivet);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.145, 0.03, 28), _mat.canMetal);
  base.position.y = -0.212;
  g.add(base);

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

function buildShieldShape() {
  const m = new THREE.MeshStandardMaterial({ color: 0x45a8ff, emissive: 0x2288ff, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.4 });
  const g = new THREE.Group();
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.1, 6), m);
  sh.rotation.z = Math.PI / 2;
  const sh2 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.1, 6), m);
  sh2.rotation.z = Math.PI / 2;
  sh2.position.x = 0.16;
  g.add(sh, sh2);
  return g;
}

/* ---------------------------------------------------------------- sneaker */
function buildSneaker() {
  if (!_mat.shoe) {
    _mat.shoe = {
      sole: new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.62, metalness: 0.04, emissive: 0x2c323c, emissiveIntensity: 0.55 }),
      upper: new THREE.MeshStandardMaterial({ color: 0x191d24, normalMap: sneakerNormalTexture(), normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.72, metalness: 0.08, emissive: 0x0b0e13, emissiveIntensity: 0.8 }),
      accent: new THREE.MeshStandardMaterial({ color: 0xff7a2f, roughness: 0.42, metalness: 0.05, emissive: 0xff5200, emissiveIntensity: 1.5 }),
    };
  }
  const g = new THREE.Group();

  // sole: side silhouette extruded across the width
  const soleGeo = new THREE.ExtrudeGeometry(roundRectShape(0.62, 0.105, 0.04), {
    depth: 0.24, bevelEnabled: true, bevelThickness: 0.016, bevelSize: 0.016, bevelSegments: 2, curveSegments: 10,
  });
  soleGeo.center();
  const sole = new THREE.Mesh(soleGeo, _mat.shoe.sole);
  sole.position.y = -0.15;
  g.add(sole);

  // upper: heel high, toe low
  const up = new THREE.Shape();
  up.moveTo(-0.27, -0.03);
  up.quadraticCurveTo(-0.30, 0.17, -0.20, 0.21);
  up.quadraticCurveTo(-0.06, 0.15, 0.07, 0.10);
  up.quadraticCurveTo(0.23, 0.05, 0.29, -0.03);
  up.lineTo(-0.27, -0.03);
  const upGeo = new THREE.ExtrudeGeometry(up, {
    depth: 0.205, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 10,
  });
  upGeo.center();
  const upper = new THREE.Mesh(upGeo, _mat.shoe.upper);
  upper.position.y = 0.02;
  g.add(upper);

  // collar cuff
  const cuffGeo = new THREE.TorusGeometry(0.075, 0.018, 6, 16);
  const cuff = new THREE.Mesh(cuffGeo, _mat.shoe.upper);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(-0.185, 0.175, 0);
  cuff.scale.set(1, 0.62, 1);
  g.add(cuff);

  // two-stroke tick, both flanks
  for (const z of [0.108, -0.108]) {
    const t1 = new THREE.Mesh(barGeometry(0.105, 0.034, 0.014), _mat.shoe.accent);
    t1.position.set(-0.130, -0.016, z);
    t1.rotation.z = -0.86;
    g.add(t1);
    const t2 = new THREE.Mesh(barGeometry(0.262, 0.034, 0.014), _mat.shoe.accent);
    t2.position.set(0.022, 0.008, z);
    t2.rotation.z = 0.44;
    g.add(t2);
  }

  // laces
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(barGeometry(0.052, 0.014, 0.15), _mat.shoe.sole);
    l.position.set(-0.075 + i * 0.072, 0.115 - i * 0.018, 0);
    g.add(l);
  }

  return g;
}

/* ------------------------------------------------------------- VR goggles */
function buildVR() {
  if (!_mat.vr) {
    _mat.vr = {
      shell: new THREE.MeshStandardMaterial({ color: 0x4c5666, roughness: 0.36, metalness: 0.58, emissive: 0x26303f, emissiveIntensity: 1.4 }),
      lens: new THREE.MeshStandardMaterial({ color: 0x0a3a45, roughness: 0.10, metalness: 0.30, emissive: 0x36f0ff, emissiveIntensity: 3.2 }),
      strap: new THREE.MeshStandardMaterial({ color: 0x2f3742, roughness: 0.8, metalness: 0.15, emissive: 0x1a2029, emissiveIntensity: 1.0 }),
      foam: new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.95, metalness: 0.0, emissive: 0x0a0e14, emissiveIntensity: 0.7 }),
      bezel: new THREE.MeshStandardMaterial({ color: 0x5a6675, roughness: 0.30, metalness: 0.75, emissive: 0x232c38, emissiveIntensity: 1.2 }),
      plate: new THREE.MeshStandardMaterial({ color: 0x0d1015, roughness: 0.55, metalness: 0.35, emissive: 0x0a0d12, emissiveIntensity: 0.8 }),
    };
  }
  const g = new THREE.Group();

  // rounded visor body: 0.46 wide, 0.20 tall, 0.17 deep
  const parts = slabParts(0.46, 0.17, 0.20, 0.05, 0.015);
  const visor = new THREE.Mesh(parts.body, _mat.vr.shell);
  visor.rotation.x = -Math.PI / 2;
  g.add(visor);

  // dark faceplate so the lenses pop
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.155, 0.012), _mat.vr.plate);
  plate.position.z = 0.086;
  g.add(plate);

  // two lenses with bright metal bezels, facing +Z
  for (const x of [-0.105, 0.105]) {
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.010, 8, 22), _mat.vr.bezel);
    bezel.position.set(x, 0, 0.093);
    g.add(bezel);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.057, 22), _mat.vr.lens);
    lens.position.set(x, 0, 0.095);
    g.add(lens);
  }

  // forward-facing tracking cameras
  for (const [cx, cy] of [[-0.168, 0.058], [0.168, 0.058], [-0.168, -0.058], [0.168, -0.058]]) {
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.008, 10), _mat.vr.lens);
    dot.rotation.x = Math.PI / 2;
    dot.position.set(cx, cy, 0.094);
    g.add(dot);
  }

  // slim foam gasket tucked behind the visor
  const gasket = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.017, 6, 22), _mat.vr.foam);
  gasket.position.z = -0.082;
  gasket.scale.set(1.05, 0.56, 1);
  g.add(gasket);

  // strap wrapping the head
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.0135, 6, 28), _mat.vr.strap);
  strap.rotation.x = Math.PI / 2;
  strap.scale.set(1, 1, 0.60);
  g.add(strap);

  // side hinges
  for (const sx of [-1, 1]) {
    const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.05, 0.05), _mat.vr.bezel);
    hinge.position.set(sx * 0.222, 0, 0.0);
    g.add(hinge);
  }

  return g;
}

function buildPowerIcon(kind) {
  if (kind === 'speed') return buildSneaker();
  if (kind === 'vision') return buildVR();

  const color = POWER_COLORS[kind];
  const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2, roughness: 0.2, metalness: 0.5 });
  const g = new THREE.Group();
  if (kind === 'amp') {
    for (let i = 0; i < 2; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), m);
      c.position.y = i === 0 ? 0.14 : -0.14;
      c.rotation.z = i === 0 ? 0 : Math.PI;
      g.add(c);
    }
  } else {
    const oct = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), m);
    g.add(oct);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 6, 24), m);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
  }
  return g;
}

/* which mesh represents each health kind */
function buildHealthItem(kind) {
  if (kind === 'saqe') return buildSaqePacket();
  if (kind === 'titap') return buildTitapPacket();
  return buildEnergyCan();
}

export class PickupSystem {
  constructor({ scene, player, bots, audio, effects, hud }) {
    this.scene = scene;
    this.player = player;
    this.bots = bots;
    this.audio = audio;
    this.effects = effects;
    this.hud = hud;

    this.health = [];
    this.powerups = [];
    this.glowTex = glowTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)');
    this.t = 0;
    this.buildHealth();
    this.buildPowers();
  }

  buildHealth() {
    for (const spot of PICKUP_SPOTS) {
      const isArmor = spot.kind === 'armor';
      const mesh = new THREE.Group();
      const inner = isArmor ? buildShieldShape() : buildHealthItem(spot.kind);
      mesh.add(inner);
      const color = isArmor ? ARMOR_COLOR : (HEALTH_ITEMS[spot.kind]?.color ?? HEALTH_COLOR);
      const padMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, transparent: true, opacity: 0.5, roughness: 0.3 });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.04, 20), padMat);
      pad.position.y = -0.86;
      mesh.add(pad);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.scale.set(1.7, 1.7, 1);
      mesh.add(sprite);

      mesh.position.set(spot.pos[0], spot.pos[1] + 1.0, spot.pos[2]);
      this.scene.add(mesh);
      this.health.push({
        mesh, inner, pos: new THREE.Vector3(...spot.pos),
        kind: spot.kind, active: true, respawnT: 0, phase: rand(0, TAU), baseY: spot.pos[1] + 1.0,
      });
    }
  }

  buildPowers() {
    for (const spot of POWERUP_SPOTS) {
      const kind = spot.kind;
      const color = POWER_COLORS[kind];
      const mesh = new THREE.Group();
      const icon = buildPowerIcon(kind);
      mesh.add(icon);
      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.72, 0.24, 6),
        new THREE.MeshStandardMaterial({ color: 0x1a2129, roughness: 0.4, metalness: 0.7 }),
      );
      pedestal.position.y = -1.35;
      mesh.add(pedestal);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.18, 3.2, 12, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.y = -0.1;
      mesh.add(beam);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.scale.set(3.2, 3.2, 1);
      mesh.add(sprite);

      mesh.position.set(spot.pos[0], spot.pos[1] + 1.6, spot.pos[2]);
      this.scene.add(mesh);
      this.powerups.push({ mesh, icon, kind, pos: new THREE.Vector3(...spot.pos), active: true, respawnT: 0, phase: rand(0, TAU), baseY: spot.pos[1] + 1.6 });
    }
  }

  /* bots query nearest available health/armor */
  findNearest(pos, radius = 40) {
    let best = null, bestD = radius * radius;
    for (const p of this.health) {
      if (!p.active) continue;
      const d = (p.pos.x - pos.x) ** 2 + (p.pos.z - pos.z) ** 2;
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  update(dt) {
    this.t += dt;
    const player = this.player;
    const eye = player.eyePosition;

    // ---------- health / armor ----------
    for (const p of this.health) {
      if (p.active) {
        p.inner.rotation.y += dt * 2.2;
        p.inner.position.y = Math.sin(this.t * 2.4 + p.phase) * 0.09;
        // pickup player
        if (player.alive) {
          const d = eye.distanceTo(p.mesh.position);
          if (d < 1.5) this._tryPickupHealth(p);
        }
        // bots pick up
        for (const b of this.bots.list) {
          if (b.dead) continue;
          const d = b.chest.distanceTo(p.mesh.position);
          if (d < 1.3 && (b.health < 90 || b.armor < 40)) {
            if (p.kind === 'armor') b.armor = Math.min(100, b.armor + 40);
            else {
              const gain = p.kind === 'saqe' ? 100 : p.kind === 'titap' ? 50 : 40;
              b.health = Math.min(100, b.health + gain);
            }
            this._consume(p);
          }
        }
      } else {
        p.respawnT -= dt;
        if (p.respawnT <= 0) { p.active = true; p.mesh.visible = true; p.mesh.scale.setScalar(0.01); }
        else p.mesh.visible = false;
      }
      if (p.active && p.mesh.scale.x < 1) {
        p.mesh.scale.setScalar(Math.min(1, p.mesh.scale.x + dt * 4));
      }
      p.mesh.position.y = p.baseY + Math.sin(this.t * 1.8 + p.phase) * 0.05;
    }

    // ---------- powerups ----------
    for (const p of this.powerups) {
      if (p.active) {
        p.icon.rotation.y += dt * 1.6;
        p.icon.position.y = Math.sin(this.t * 1.6 + p.phase) * 0.12;
        p.mesh.children.forEach((c) => { if (c.isSprite) c.material.opacity = 0.5 + Math.sin(this.t * 3 + p.phase) * 0.2; });
        // fade the glow right out when the camera is inside it, otherwise the
        // additive sprite whites out the whole view
        const near = eye.distanceTo(p.mesh.position);
        const fade = Math.max(0, Math.min(1, (near - 1.2) / 1.6));
        p.mesh.children.forEach((c) => { if (c.isSprite) c.material.opacity *= fade; });
        if (player.alive && eye.distanceTo(p.mesh.position) < 1.7) {
          this._applyPower(p.kind);
          this._consume(p, true);
        }
        for (const b of this.bots.list) {
          if (b.dead) continue;
          if (b.chest.distanceTo(p.mesh.position) < 1.5) {
            if (b.armor < 60) { b.armor = Math.min(100, b.armor + 60); this._consume(p, true); }
          }
        }
      } else {
        p.respawnT -= dt;
        if (p.respawnT <= 0) { p.active = true; p.mesh.visible = true; p.mesh.scale.setScalar(0.01); }
        else p.mesh.visible = false;
      }
      if (p.active && p.mesh.scale.x < 1) p.mesh.scale.setScalar(Math.min(1, p.mesh.scale.x + dt * 3));
      p.mesh.position.y = p.baseY + Math.sin(this.t * 1.4 + p.phase) * 0.08;
    }
  }

  _tryPickupHealth(p) {
    const player = this.player;
    if (p.kind === 'armor') {
      if (player.armor >= player.maxArmor) return;
      player.addArmor(50);
      this.hud?.pickup('+50 ARMOR', 'armor');
      this.audio.pickup('armor');
      this.effects.ringPulse(p.mesh.position.clone(), ARMOR_COLOR);
    } else {
      const item = HEALTH_ITEMS[p.kind] ?? HEALTH_ITEMS.health;
      if (player.health >= player.maxHealth) return;
      // heal() clamps to maxHealth, so Infinity simply means "top up fully"
      player.heal(item.heal);
      this.hud?.pickup(item.label, p.kind);
      this.audio.pickup(p.kind);
      this.effects.ringPulse(p.mesh.position.clone(), item.color);
    }
    this._consume(p);
  }

  _applyPower(kind) {
    const p = this.player;
    p.powers[kind] = POWER_DURATION[kind] ?? 8;
    this.audio.powerup(kind);
    this.effects.ringPulse(this.player.position.clone(), POWER_COLORS[kind]);
    this.hud?.powerup(kind);
  }

  _consume(p, power = false) {
    p.active = false;
    p.mesh.visible = false;
    p.respawnT = power ? 22 : 16;
  }
}
