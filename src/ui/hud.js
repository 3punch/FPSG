/* DUSK PROTOCOL — HUD: reticle, health/ammo, minimap, killfeed, messages */
import { formatTime, clamp } from '../core/utils.js';

const $ = (sel) => document.querySelector(sel);

export class HUD {
  constructor({ settings, player }) {
    this.settings = settings;
    this.player = player;
    this.root = $('#hud');
    this.el = {
      healthNum: $('#health-num'), healthFill: $('#health-fill'), healthGhost: $('#health-ghost'),
      armorNum: $('#armor-num'), weaponName: $('#weapon-name'), weaponMode: $('#weapon-mode'),
      ammoMag: $('#ammo-mag'), ammoReserve: $('#ammo-reserve'), ammoPips: $('#ammo-pips'),
      scoreBlue: $('#score-blue'), scoreRed: $('#score-red'), roundTimer: $('#round-timer'),
      roundLabel: $('#round-label'), matchLabel: $('#match-label'),
      killfeed: $('#killfeed'), centerMsg: $('#center-msg'), subMsg: $('#sub-msg'),
      banner: $('#banner'), bannerTitle: $('#banner-title'), bannerKicker: $('#banner-kicker'), bannerSub: $('#banner-sub'),
      dmgFlash: $('#dmg-flash'), healFlash: $('#heal-flash'), lowhp: $('#lowhp'), powerFx: $('#power-fx'),
      hitmarker: $('#hitmarker'), dmgDirs: $('#dmg-dirs'), reticle: $('#reticle'),
      minimap: $('#minimap'), fps: $('#fps'), netlabel: $('#netlabel'),
      streak: $('#streak-badge'), streakN: $('#streak-n'),
      rewardToast: $('#reward-toast'), pickupMsg: $('#pickup-msg'),
      powers: {
        amp: $('#pw-amp'), speed: $('#pw-speed'), vision: $('#pw-vision'), shield: $('#pw-shield'),
        saqe: $('#pw-saqe'), titap: $('#pw-titap'),
      },
      powerTimers: {
        amp: $('#amp-timer'), speed: $('#speed-timer'), vision: $('#vision-timer'), shield: $('#shield-timer'),
        saqe: $('#saqe-timer'), titap: $('#titap-timer'),
      },
      interact: $('#interact-hint'), scope: $('#scope'),
      scoreboard: $('#scoreboard'), sbBody: $('#sb-body'), sbTimer: $('#sb-timer'),
      pause: $('#pause'), pauseStats: $('#pause-stats'), results: $('#results'),
    };

    this.reticleCtx = this.el.reticle.getContext('2d');
    this.minimapCtx = this.el.minimap.getContext('2d');
    this.reticleSize = 150;
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.el.reticle.width = this.reticleSize * dpr;
    this.el.reticle.height = this.reticleSize * dpr;
    this.reticleCtx.scale(dpr, dpr);
    this.el.minimap.width = 220; this.el.minimap.height = 220;

    this.ammoPips = [];
    for (let i = 0; i < 10; i++) { const p = document.createElement('i'); this.el.ammoPips.appendChild(p); this.ammoPips.push(p); }

    this.spread = 0;
    this.sparkAmp = 0;
    this.recoilVis = 0;
    this.crosshairHidden = false;
    this.hitmarkT = 0;
    this.centerT = 0;
    this.subT = 0;
    this.maxAmmo = 30;
    this.bannerT = 0;
    this.lastHealth = 100;
    this.ghostT = 0;
    this.streakT = 0;
    this._minimapAcc = 0;
    this._feed = [];
    this.dmgDirs = [];
    this.fpsAcc = 0; this.fpsCount = 0; this.fpsVal = 60;

    this.drawReticle();
    this.applySettings();
    settings.onChange((key) => { if (!key || key === 'showFps' || key === 'callsign' || key === 'bloom') this.applySettings(); });
  }

  applySettings() {
    this.el.fps.style.display = this.settings.get('showFps') ? 'block' : 'none';
  }

  show(v) { this.root.classList.toggle('hidden', !v); }

  setMode(mode) {
    this.el.matchLabel.textContent = mode;
  }

  setNetlabel(text) {
    this.el.netlabel.textContent = text;
  }

  update(dt, ctx) {
    const p = this.player;
    // ---------- health ----------
    const hp = Math.ceil(p.health);
    if (hp !== this.lastHealth) {
      if (hp < this.lastHealth) { this.el.healthGhost.style.transform = `scaleX(${this.lastHealth / 100})`; this.ghostT = 0.35; }
      this.lastHealth = hp;
      this.el.healthFill.style.transform = `scaleX(${hp / 100})`;
      this.el.healthNum.textContent = hp;
    }
    this.el.healthFill.style.background = hp < 35 ? 'linear-gradient(90deg,#ff2d3d,#ff6a5a)' : 'linear-gradient(90deg,#23c7ae,#38e1c6)';
    this.el.armorNum.textContent = Math.ceil(p.armor);
    if (this.ghostT > 0) { this.ghostT -= dt; if (this.ghostT <= 0) this.el.healthGhost.style.transform = `scaleX(${hp / 100})`; }
    const lowHp = hp <= 30 && p.alive;
    this.el.lowhp.style.opacity = lowHp ? '' : '0';
    if (lowHp) this.el.lowhp.style.display = 'block'; else this.el.lowhp.style.display = 'none';

    // ---------- damage flashes ----------
    if (p.hurtFlash > 0) {
      p.hurtFlash = Math.max(0, p.hurtFlash - dt * 3);
      this.el.dmgFlash.style.opacity = p.hurtFlash * 0.9;
      if (p.hurtFlash > 0.7 && ctx?.hurtFrom !== undefined) this.addDamageDirection(p.hurtDirection);
    }
    this.el.dmgDirs.childNodes.forEach((n) => {
      const t = parseFloat(n.dataset.t) + dt;
      n.dataset.t = t;
      if (t > 1) n.remove();
    });

    // healing flash when health increased
    if (hp > this.lastHealthDisplay) {
      this.el.healFlash.style.opacity = 0.8;
      setTimeout(() => { this.el.healFlash.style.opacity = 0; }, 60);
    }
    this.lastHealthDisplay = hp;

    // ---------- reticle / spread ----------
    const speedK = clamp(ctx?.speedXZ / 10, 0, 1);
    const targetSpread = (ctx?.spreadBase || 8) + speedK * 10 + (ctx?.aiming ? -5 : 0);
    this.spread += (targetSpread - this.spread) * Math.min(1, dt * 12);
    this.recoilVis *= Math.exp(-8 * dt);
    this.crosshairHidden = !!ctx?.aiming || p.powers.shield > 0 && false;
    if (this.sparkAmp > 0) { this.sparkAmp = Math.max(0, this.sparkAmp - dt * 6); }
    this.drawReticle();

    // ---------- scope overlay ----------
    this.el.scope.classList.toggle('hidden', !(ctx?.aiming && ctx?.zoom > 0.2));
    if (ctx?.aiming && ctx?.zoom > 0.2) this.el.scope.style.opacity = clamp((ctx.zoom - 0.2) * 5, 0, 1);

    // ---------- minimap ----------
    this._minimapAcc += dt;
    if (this._minimapAcc > 0.06) { this._minimapAcc = 0; this.drawMinimap(ctx?.entities); }

    // ---------- powers ----------
    for (const k of Object.keys(this.el.powers)) {
      const pw = this.el.powers[k];
      const active = p.powers[k] > 0;
      pw.classList.toggle('hidden', !active);
      if (active) this.el.powerTimers[k].textContent = Math.ceil(p.powers[k]);
    }
    // A restrained screen-edge aura makes timed effects visible even when the
    // player is looking away from the pickup or the HUD timers.
    const auraPower = p.powers.saqe > 0 ? 'saqe'
      : p.powers.titap > 0 ? 'titap'
        : p.powers.shield > 0 ? 'shield'
          : p.powers.speed > 0 ? 'speed'
            : p.powers.vision > 0 ? 'vision'
              : p.powers.amp > 0 ? 'amp' : '';
    this.root.dataset.power = auraPower;

    // ---------- streak badge ----------
    if (this.streakT > 0) {
      this.streakT -= dt;
      if (this.streakT <= 0) this.el.streak.classList.add('hidden');
    }

    // ---------- fps counter ----------
    this.fpsAcc += dt; this.fpsCount++;
    if (this.fpsAcc > 0.5) {
      this.fpsVal = Math.round(this.fpsCount / this.fpsAcc);
      this.el.fps.textContent = `${this.fpsVal} FPS`;
      this.fpsAcc = 0; this.fpsCount = 0;
    }

    // ---------- banner ----------
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.el.banner.classList.add('hidden');
    }
    if (this.centerT > 0) { this.centerT -= dt; if (this.centerT <= 0) this.el.centerMsg.classList.remove('show'); }
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) this.el.subMsg.classList.remove('show'); }
    if (this.hitmarkT > 0) { this.hitmarkT -= dt; if (this.hitmarkT <= 0) this.el.hitmarker.classList.remove('show'); }
    if (this.pickupT > 0) { this.pickupT -= dt; if (this.pickupT <= 0) this.el.pickupMsg.style.opacity = 0; }
    if (this.ammoFlashT > 0) { this.ammoFlashT -= dt; if (this.ammoFlashT <= 0) this.el.ammoMag.classList.remove('empty'); }
  }

  drawReticle() {
    const g = this.reticleCtx;
    const s = this.reticleSize;
    const c = s / 2;
    g.clearRect(0, 0, s, s);
    if (this.crosshairHidden) return;
    const gap = 5 + this.spread * 0.65 + this.recoilVis * 8;
    const len = 7;
    const w = 2;
    g.fillStyle = 'rgba(232,241,255,0.92)';
    g.shadowColor = 'rgba(0,0,0,0.9)';
    g.shadowBlur = 3;
    // 4 arms
    g.fillRect(c - gap - len, c - w / 2, len, w);
    g.fillRect(c + gap, c - w / 2, len, w);
    g.fillRect(c - w / 2, c - gap - len, w, len);
    g.fillRect(c - w / 2, c + gap, w, len);
    // hit spark
    if (this.sparkAmp > 0) {
      g.globalAlpha = this.sparkAmp;
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.beginPath(); g.arc(c, c, 2 + this.sparkAmp * 10, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
    // dot
    g.fillStyle = 'rgba(255,154,60,0.95)';
    g.fillRect(c - 1, c - 1, 2, 2);
    g.shadowBlur = 0;
  }

  drawMinimap(entities) {
    const g = this.minimapCtx;
    const W = 220, H = 220;
    const p = this.player;
    g.clearRect(0, 0, W, H);
    g.save();
    // circular clip
    g.beginPath(); g.arc(W / 2, H / 2, W / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(6,10,14,0.9)';
    g.fillRect(0, 0, W, H);

    const scale = (W / 2) / 50; // shows ±50m
    const cx = W / 2, cy = H / 2;
    g.translate(cx, cy);
    g.rotate(p.yaw);
    g.translate(-p.position.x * scale, -p.position.z * scale);
    // wait: with rotation direction, use proper transform
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(6,10,14,0.88)';
    g.beginPath(); g.arc(cx, cy, cx, 0, Math.PI * 2); g.fill();

    g.save();
    g.beginPath(); g.arc(cx, cy, cx - 1, 0, Math.PI * 2); g.clip();
    g.translate(cx, cy);
    g.rotate(p.yaw);
    g.scale(scale, scale);
    g.translate(-p.position.x, -p.position.z);

    // map rectangles
    if (entities?.rects) {
      for (const r of entities.rects) {
        g.fillStyle = r.kind === 'catwalk' || r.kind === 'bridge' ? 'rgba(56,225,198,0.16)'
          : r.kind === 'platform' || r.kind === 'ring' ? 'rgba(255,154,60,0.18)'
          : r.kind === 'ramp' ? 'rgba(120,160,220,0.14)'
          : 'rgba(140,165,190,0.22)';
        g.fillRect(r.x - r.w / 2, r.z - r.d / 2, r.w, r.d);
      }
    }
    g.restore();

    // entities in rotated space
    g.save();
    g.beginPath(); g.arc(cx, cy, cx - 1, 0, Math.PI * 2); g.clip();
    g.translate(cx, cy);
    g.rotate(p.yaw);
    const rotatePoint = (x, z) => ({ x: (x - p.position.x) * scale, y: (z - p.position.z) * scale });

    // pickups
    if (entities?.pickups) {
      for (const pk of entities.pickups) {
        const pt = rotatePoint(pk.x, pk.z);
        if (Math.hypot(pt.x, pt.y) > cx - 6) continue;
        g.fillStyle = pk.kind === 'amp' ? '#ff9a3c' : pk.kind === 'speed' ? '#f2f5fa' : pk.kind === 'vision' ? '#36f0ff' : pk.kind === 'shield' || pk.kind === 'armor' ? '#45a8ff' : pk.kind === 'saqe' ? '#ffd27a' : pk.kind === 'titap' ? '#e8b06a' : '#2fd8c0';
        g.beginPath(); g.arc(pt.x, pt.y, 2.4, 0, Math.PI * 2); g.fill();
      }
    }
    // bots
    if (entities?.bots) {
      for (const b of entities.bots) {
        if (b.dead) continue;
        const pt = rotatePoint(b.x, b.z);
        if (Math.hypot(pt.x, pt.y) > cx - 6) continue;
        const d = Math.hypot(b.x - p.position.x, b.z - p.position.z);
        const alpha = d < 22 ? 1 : d < 36 ? 0.6 : 0.3;
        g.fillStyle = b.team === 'red' ? `rgba(255,75,92,${alpha})` : `rgba(69,168,255,${alpha})`;
        g.beginPath(); g.arc(pt.x, pt.y, 3.4, 0, Math.PI * 2); g.fill();
        g.strokeStyle = `rgba(255,255,255,${alpha * 0.4})`; g.lineWidth = 1; g.stroke();
      }
    }
    g.restore();

    // player arrow
    g.save();
    g.translate(cx, cy);
    g.fillStyle = '#e8f1ff';
    g.beginPath();
    g.moveTo(0, -6); g.lineTo(4.6, 5); g.lineTo(0, 2.6); g.lineTo(-4.6, 5);
    g.closePath(); g.fill();
    g.restore();

    // ring detail
    g.strokeStyle = 'rgba(120,180,255,0.18)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, cx - 1, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx, cy, cx * 0.5, 0, Math.PI * 2); g.stroke();
    // cardinal tick
    g.fillStyle = 'rgba(255,154,60,0.85)';
    g.fillRect(cx - 1, 4, 2, 5);
  }

  updateWeapon() {
    const ws = this.weaponSystem;
    if (!ws) return;
    const def = ws.def;
    const st = ws.ammoState;
    this.el.weaponName.textContent = def.name;
    this.el.weaponMode.textContent = def.mode === 'AUTO' ? 'AUTO' : def.mode === 'PUMP' ? 'PUMP ACTION' : 'CHARGE / PIERCE';
    this.el.ammoMag.textContent = st.mag;
    this.el.ammoReserve.textContent = st.reserve;
    this.el.ammoMag.classList.toggle('low', st.mag <= Math.ceil(def.mag * 0.3));
    this.el.ammoMag.classList.toggle('empty', st.mag === 0);
    this.el.weaponName.classList.remove('flash');
    void this.el.weaponName.offsetWidth;
    this.el.weaponName.classList.add('flash');
    this.maxAmmo = def.mag;
    // pips
    for (let i = 0; i < this.ammoPips.length; i++) {
      this.ammoPips[i].style.display = i < Math.min(10, def.mag) ? 'block' : 'none';
      this.ammoPips[i].classList.toggle('off', i >= Math.ceil((st.mag / def.mag) * Math.min(10, def.mag)));
    }
  }

  weaponSwitching() { this.el.weaponName.textContent = 'SWITCHING'; }
  flashAmmo() { this.el.ammoMag.classList.add('empty'); this.ammoFlashT = 0.4; }
  reloadStart() { this.el.weaponMode.textContent = 'RELOADING'; }
  reloadProgress(k) { if (k < 1) this.el.weaponMode.textContent = `RELOADING ${Math.round(k * 100)}%`; }
  reloadEnd() { this.updateWeapon(); }
  reloadSpeedBoost() { this.reloadBoost = 1; }

  muzzleFlash() { this.recoilVis = Math.min(1, this.recoilVis + 0.45); }
  recoilFromWeapon() {}
  addRecoil() {}
  meleeSwing() { this.recoilVis = 1; }

  hitmarker(kind) {
    const hm = this.el.hitmarker;
    hm.classList.remove('headshot', 'kill');
    if (kind === 'head') hm.classList.add('headshot');
    if (kind === 'kill') hm.classList.add('kill');
    hm.classList.remove('show');
    void hm.offsetWidth;
    hm.classList.add('show');
    this.hitmarkT = 0.24;
  }

  killConfirm() { this.hitmarker('kill'); }

  hitspark() {
    this.sparkAmp = 0.5;
  }

  addDamageDirection(worldAngle) {
    const p = this.player;
    // relative angle: rotate world angle into player local space
    let rel = worldAngle + p.yaw;
    const div = document.createElement('div');
    div.className = 'dmg-dir';
    div.dataset.t = '0';
    div.style.transform = `rotate(${rel}rad)`;
    this.el.dmgDirs.appendChild(div);
    if (this.el.dmgDirs.childNodes.length > 8) this.el.dmgDirs.firstChild.remove();
  }

  centerMsg(text, kind = 'info', dur = 1.4, sub = '') {
    this.el.centerMsg.textContent = text;
    this.el.centerMsg.className = `show ${kind}`;
    this.centerT = dur;
    if (sub) this.subMsg(sub);
  }

  subMsg(text, dur = 2) {
    this.el.subMsg.textContent = text;
    this.el.subMsg.classList.add('show');
    this.subT = dur;
  }

  banner(kicker, title, sub = '', dur = 2.4) {
    this.el.bannerKicker.textContent = kicker;
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub;
    this.el.banner.classList.remove('hidden');
    this.el.banner.style.animation = 'none';
    void this.el.banner.offsetWidth;
    this.el.banner.style.animation = '';
    this.bannerT = dur;
  }

  streakBadge(n) {
    this.el.streakN.textContent = n;
    this.el.streak.classList.remove('hidden');
    this.streakT = 2.6;
  }

  reward(text) {
    const d = document.createElement('div');
    d.className = 'toast';
    d.textContent = text;
    this.el.rewardToast.appendChild(d);
    setTimeout(() => d.remove(), 2300);
  }

  pickup(text, kind = 'health') {
    this.el.pickupMsg.textContent = text;
    this.el.pickupMsg.style.color = kind === 'armor' ? '#9fd8ff' : kind === 'saqe' ? '#ffd27a' : kind === 'titap' ? '#e8b06a' : '#7dffe8';
    this.el.pickupMsg.style.opacity = 1;
    this.pickupT = 1.4;
  }

  powerup(kind) {
    const names = {
      amp: 'DAMAGE AMPLIFIED · 30s',
      speed: 'VELOCITY SURGE · 30s',
      vision: 'X-RAY ONLINE · 30s',
      shield: 'AEGIS SHIELD ONLINE · 30s',
      saqe: 'SAQE · INVULNERABLE · 30s',
      titap: 'TITAP · BULLET DAMAGE +50% · 30s',
    };
    this.reward(names[kind] || 'ITEM EFFECT ONLINE');
    this.el.healFlash.style.opacity = 0.5;
    setTimeout(() => { this.el.healFlash.style.opacity = 0; }, 80);
  }

  setScores(blue, red) {
    this.el.scoreBlue.textContent = blue;
    this.el.scoreRed.textContent = red;
  }

  setTimer(sec) {
    this.el.roundTimer.textContent = formatTime(sec);
    this.el.roundTimer.classList.toggle('urgent', sec <= 30);
    this.el.sbTimer.textContent = formatTime(sec);
  }

  setRound(n) { this.el.roundLabel.textContent = `ROUND ${n}`; }

  killfeed(killer, victim, killerTeam, victimTeam, headshot, weapon = 'AR') {
    const d = document.createElement('div');
    d.className = 'kf';
    const me = this.settings.get('callsign');
    const cls = (name) => name === me ? 'kf-me' : '';
    d.innerHTML = `<span class="${cls(killer)}">${killer}</span>
      <span class="kf-v">${headshot ? '<b class="kf-hs">HS</b> ' : ''}${weapon}</span>
      <span class="${cls(victim)}">${victim}</span>`;
    this.el.killfeed.prepend(d);
    const kids = this.el.killfeed.childNodes;
    while (kids.length > 6) kids[kids.length - 1].remove();
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 450); }, 4200);
  }

  showScoreboard(rows, timeLeft) {
    this.el.sbBody.innerHTML = rows.map((r) => `
      <tr class="${r.me ? 'me' : ''} ${r.dead ? 'sb-dead' : ''}">
        <td>${r.me ? '▸' : ''}</td>
        <td>${r.name}${r.tierLabel ? `<em class="sb-tier">${r.tierLabel}</em>` : ''}<span class="sb-tag ${r.team === 'blue' ? 'b' : 'r'}">${r.team === 'blue' ? 'ALPHA' : 'VANGUARD'}</span></td>
        <td>${r.kills}</td><td>${r.deaths}</td><td>${r.streak}</td><td>${r.ping}</td>
      </tr>`).join('');
    this.el.sbTimer.textContent = formatTime(timeLeft);
    this.el.scoreboard.classList.remove('hidden');
  }

  hideScoreboard() { this.el.scoreboard.classList.add('hidden'); }

  setInteract(show, label = 'E — PICK UP') {
    this.el.interact.classList.toggle('hidden', !show);
    if (show && label) this.el.interact.textContent = label;
  }
}
