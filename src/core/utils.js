/* DUSK PROTOCOL — math helpers, procedural textures, misc utilities */
import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const randomInt = randInt;
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const TAU = Math.PI * 2;

export function angleDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export function shortestLerpAngle(a, b, t) { return a + angleDelta(a, b) * t; }

/* ------------------------------ canvas helpers ------------------------------ */
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}

function noiseFill(g, w, h, alpha = 0.05, cells = 64) {
  for (let i = 0; i < w * h / 90; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    g.fillStyle = `rgba(${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},255,${Math.random() * alpha})`;
    g.fillRect(x, y, cells * Math.random(), cells * Math.random() * 0.3);
  }
}

function grime(g, w, h, n = 26) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    const r = 10 + Math.random() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(0,0,0,${0.05 + Math.random() * 0.16})`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function tex(c, repeatX = 1, repeatY = 1) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function floorTexture() {
  const { c, g } = canvas(512, 512);
  g.fillStyle = '#3a3835'; g.fillRect(0, 0, 512, 512);
  // large panels
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const shade = 58 + Math.random() * 14;
    g.fillStyle = `rgb(${shade + 6},${shade},${shade - 6})`;
    g.fillRect(x * 256 + 4, y * 256 + 4, 248, 248);
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 6;
    g.strokeRect(x * 256 + 2, y * 256 + 2, 252, 252);
    // beveled highlight
    g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 2;
    g.strokeRect(x * 256 + 10, y * 256 + 10, 236, 236);
    // rivets
    for (let i = 0; i < 6; i++) {
      const rx = x * 256 + 24 + i * 42;
      g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(rx, y * 256 + 24, 4, 0, TAU); g.fill();
      g.fillStyle = 'rgba(160,180,200,.25)'; g.beginPath(); g.arc(rx - 1, y * 256 + 23, 2.4, 0, TAU); g.fill();
    }
    // worn edge lines
    g.strokeStyle = 'rgba(255,170,80,.16)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x * 256 + 20, y * 256 + 236); g.lineTo(x * 256 + 236, y * 256 + 236); g.stroke();
  }
  // diagonal hazard stripe block
  g.save();
  g.translate(384, 128); g.rotate(-0.6);
  for (let i = -4; i < 4; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,154,60,.30)' : 'rgba(0,0,0,.22)';
    g.fillRect(i * 30, -90, 16, 180);
  }
  g.restore();
  noiseFill(g, 512, 512, 0.08, 3);
  grime(g, 512, 512, 22);
  return tex(c, 10, 10);
}

export function wallTexture() {
  const { c, g } = canvas(512, 512);
  g.fillStyle = '#33302c'; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) {
    const v = 54 + Math.random() * 12;
    g.fillStyle = `rgb(${v + 5},${v + 1},${v - 4})`;
    g.fillRect(x * 256 + 3, y * 128 + 3, 250, 122);
    g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 4;
    g.strokeRect(x * 256 + 2, y * 128 + 2, 252, 124);
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1.5;
    g.strokeRect(x * 256 + 9, y * 128 + 9, 236, 104);
  }
  // vertical ribs
  for (let x = 0; x < 512; x += 64) {
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, 0, 6, 512);
    g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x + 6, 0, 2, 512);
  }
  // stencil markings
  g.fillStyle = 'rgba(255,154,60,.28)';
  g.font = 'bold 26px monospace'; g.fillText('SECTOR-07', 40, 480);
  g.font = 'bold 15px monospace'; g.fillText('FOUNDRY // KEEP OUT', 40, 502);
  grime(g, 512, 512, 30);
  noiseFill(g, 512, 512, 0.06, 2);
  return tex(c, 3, 1);
}

export function crateTexture() {
  const { c, g } = canvas(256, 256);
  g.fillStyle = '#4a443c'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 246);
  g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 3; g.strokeRect(16, 16, 224, 224);
  // X brace
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 14;
  g.beginPath(); g.moveTo(20, 20); g.lineTo(236, 236); g.moveTo(236, 20); g.lineTo(20, 236); g.stroke();
  g.strokeStyle = 'rgba(255,170,90,.22)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(20, 20); g.lineTo(236, 236); g.stroke();
  g.fillStyle = 'rgba(255,154,60,.85)'; g.font = 'bold 20px monospace'; g.fillText('M-41', 26, 60);
  g.fillStyle = 'rgba(140,200,255,.6)'; g.font = '10px monospace'; g.fillText('↑ THIS WAY UP', 26, 82);
  grime(g, 256, 256, 12);
  return tex(c, 1, 1);
}

export function armorTexture() {
  const { c, g } = canvas(512, 512);
  g.fillStyle = '#242a30'; g.fillRect(0, 0, 512, 512);
  // big armour panels
  for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) {
    const v = 40 + Math.random() * 8;
    g.fillStyle = `rgb(${v},${v + 4},${v + 8})`;
    g.fillRect(x * 256 + 4, y * 128 + 4, 248, 120);
    g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineWidth = 5;
    g.strokeRect(x * 256 + 2, y * 128 + 2, 252, 124);
    g.strokeStyle = 'rgba(150,190,220,.10)'; g.lineWidth = 2;
    g.strokeRect(x * 256 + 10, y * 128 + 10, 236, 104);
  }
  // rivets
  for (let x = 20; x < 512; x += 64) for (let y = 20; y < 512; y += 64) {
    g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill();
    g.fillStyle = 'rgba(190,205,220,.22)'; g.beginPath(); g.arc(x - 0.7, y - 0.7, 1.6, 0, 7); g.fill();
  }
  // hazard stripe band at the bottom
  for (let x = -40; x < 512; x += 64) {
    g.save(); g.beginPath(); g.rect(0, 470, 512, 42); g.clip();
    g.fillStyle = '#c87a18'; g.fillRect(x, 470, 32, 42);
    g.fillStyle = '#14181c'; g.fillRect(x + 32, 470, 32, 42);
    g.restore();
  }
  grime(g, 512, 512, 26);
  noiseFill(g, 512, 512, 0.07, 2);
  return tex(c, 2, 2);
}

export function treadTexture() {
  const { c, g } = canvas(256, 256);
  g.fillStyle = '#3a3f44'; g.fillRect(0, 0, 256, 256);
  // diamond tread plate
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 64) {
      const ox = (y / 32) % 2 ? 32 : 0;
      g.save();
      g.translate(x + ox, y + 16);
      g.rotate(Math.PI / 4);
      g.fillStyle = 'rgba(210,220,228,.30)';
      g.fillRect(-13, -4, 26, 8);
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(-13, 5, 26, 3);
      g.restore();
    }
  }
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 8; g.strokeRect(4, 4, 248, 248);
  g.strokeStyle = 'rgba(255,160,70,.5)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  grime(g, 256, 256, 10);
  return tex(c, 1, 1);
}

export function holoTexture(lines, color = '#ff9a3c') {
  const { c, g } = canvas(512, 128);
  g.clearRect(0, 0, 512, 128);
  g.fillStyle = 'rgba(6,10,14,0.0)'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = color; g.lineWidth = 4; g.globalAlpha = 0.9;
  g.strokeRect(6, 6, 500, 116);
  g.globalAlpha = 1;
  g.font = 'bold 46px Rajdhani, monospace'; g.fillStyle = color;
  g.shadowColor = color; g.shadowBlur = 18;
  g.fillText(lines[0], 26, 62);
  g.font = 'bold 20px monospace'; g.globalAlpha = 0.7;
  g.fillText(lines[1] || '', 28, 96);
  g.globalAlpha = 0.25;
  for (let y = 0; y < 128; y += 4) { g.fillStyle = '#000'; g.fillRect(0, y, 512, 1.5); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,120,40,0)') {
  const { c, g } = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.5)'));
  grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function decalTexture() {
  const { c, g } = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, 'rgba(0,0,0,0.85)');
  grd.addColorStop(0.5, 'rgba(8,10,12,0.5)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------ geometry helpers ------------------------------ */
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

export function box(w, h, d, mat, x = 0, y = 0, z = 0, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function plane(w, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  m.receiveShadow = true;
  return m;
}

/* AABB ray intersection; returns t or -1 */
export function rayAABB(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = -Infinity, tmax = Infinity;
  if (Math.abs(dx) < 1e-8) { if (ox < minX || ox > maxX) return -1; }
  else {
    let t1 = (minX - ox) / dx, t2 = (maxX - ox) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  if (Math.abs(dy) < 1e-8) { if (oy < minY || oy > maxY) return -1; }
  else {
    let t1 = (minY - oy) / dy, t2 = (maxY - oy) / dy;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  if (Math.abs(dz) < 1e-8) { if (oz < minZ || oz > maxZ) return -1; }
  else {
    let t1 = (minZ - oz) / dz, t2 = (maxZ - oz) / dz;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  if (tmax < Math.max(0, tmin)) return -1;
  return tmin >= 0 ? tmin : tmax;
}

export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  if (tca < 0) return -1;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = r * r;
  if (d2 > r2) return -1;
  const thc = Math.sqrt(r2 - d2);
  const t0 = tca - thc, t1 = tca + thc;
  return t0 >= 0 ? t0 : t1 >= 0 ? t1 : -1;
}

export function formatTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function todayClock() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
