/* DUSK PROTOCOL — fully procedural WebAudio SFX & ambience (no assets) */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class AudioEngine {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.ambBus = null;
    this.ready = false;
    this._noise = null;
    this._ambNodes = [];
    this._started = false;
    this._heartbeatT = 0;
    this.listenerPos = { x: 0, z: 0 };
    this.listenerYaw = 0;
    this._musicTimer = null;
    this._musicStep = 0;
  }

  init() {
    if (this.ready) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = this.settings.get('master');
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 18; comp.ratio.value = 6;
    comp.attack.value = 0.003; comp.release.value = 0.22;
    this.master.connect(comp).connect(this.ctx.destination);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.settings.get('sfx');
    this.sfxBus.connect(this.master);

    this.ambBus = this.ctx.createGain();
    this.ambBus.gain.value = this.settings.get('ambience') * 0.7;
    this.ambBus.connect(this.master);

    this._buildNoise();
    this.ready = true;
    this.settings.onChange((key) => {
      if (!this.ready) return;
      if (key === 'master' || key === null) this.master.gain.value = this.settings.get('master');
      if (key === 'sfx' || key === null) this.sfxBus.gain.value = this.settings.get('sfx');
      if (key === 'ambience' || key === null) this.ambBus.gain.value = this.settings.get('ambience') * 0.7;
    });
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  _buildNoise() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noise = buf;
  }

  _gain(v = 1, bus) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(bus || this.sfxBus);
    return g;
  }

  _noiseBurst({ dur = 0.15, freq = 1400, q = 0.8, type = 'bandpass', gain = 0.5, attack = 0.001, decay = null, pan = 0, sweep = null, bus }) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    src.playbackRate.value = 1;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type; filt.frequency.value = freq; filt.Q.value = q;
    if (sweep) filt.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (decay ?? dur));
    const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (panner) panner.pan.value = clamp(pan, -1, 1);
    src.connect(filt).connect(g);
    if (panner) g.connect(panner).connect(bus || this.sfxBus); else g.connect(bus || this.sfxBus);
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  _tone({ freq = 440, dur = 0.2, type = 'sine', gain = 0.2, attack = 0.005, slide = null, pan = 0, bus, delay = 0 }) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    o.connect(g);
    if (panner) { panner.pan.value = clamp(pan, -1, 1); g.connect(panner).connect(bus || this.sfxBus); }
    else g.connect(bus || this.sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  setListener(pos, yaw) { this.listenerPos.x = pos.x; this.listenerPos.z = pos.z; this.listenerYaw = yaw; }

  _spatial(x, z) {
    const dx = x - this.listenerPos.x;
    const dz = z - this.listenerPos.z;
    const dist = Math.hypot(dx, dz);
    const att = clamp(1 / (1 + dist * 0.12), 0.05, 1);
    // pan relative to facing
    const ang = Math.atan2(dx, dz) - this.listenerYaw;
    return { att, pan: clamp(Math.sin(ang) * 0.85, -1, 1), dist };
  }

  // ---------------- weapons ----------------
  shoot(kind = 'rifle', dist = 0, x, z) {
    let att = 1, pan = 0;
    if (x !== undefined) ({ att, pan } = this._spatial(x, z));
    if (kind === 'rifle') {
      this._noiseBurst({ dur: 0.13, freq: 2200, q: 0.7, gain: 0.34 * att, sweep: 300, pan });
      this._tone({ freq: 130, dur: 0.12, type: 'triangle', gain: 0.32 * att, slide: 46, pan });
      this._tone({ freq: 3200, dur: 0.035, type: 'square', gain: 0.05 * att, pan });
    } else if (kind === 'shotgun') {
      this._noiseBurst({ dur: 0.3, freq: 1200, q: 0.5, gain: 0.55 * att, sweep: 120, pan });
      this._tone({ freq: 88, dur: 0.3, type: 'triangle', gain: 0.5 * att, slide: 30, pan });
      this._tone({ freq: 2000, dur: 0.05, type: 'square', gain: 0.08 * att, pan });
    } else if (kind === 'railgun') {
      this._noiseBurst({ dur: 0.5, freq: 5200, q: 1.6, gain: 0.3 * att, sweep: 500, pan });
      this._tone({ freq: 1500, dur: 0.55, type: 'sawtooth', gain: 0.18 * att, slide: 80, pan });
      this._tone({ freq: 70, dur: 0.5, type: 'sine', gain: 0.4 * att, slide: 35, pan });
    } else if (kind === 'enemy') {
      this._noiseBurst({ dur: 0.12, freq: 1700, q: 0.9, gain: 0.26 * att, sweep: 240, pan });
      this._tone({ freq: 110, dur: 0.1, type: 'triangle', gain: 0.2 * att, slide: 40, pan });
    }
  }

  dryFire() { this._noiseBurst({ dur: 0.03, freq: 3200, q: 4, gain: 0.12 }); this._tone({ freq: 1800, dur: 0.02, type: 'square', gain: 0.03 }); }
  hit(headshot = false) {
    this._tone({ freq: headshot ? 1900 : 1400, dur: 0.05, type: 'square', gain: 0.07 });
    if (headshot) this._tone({ freq: 2600, dur: 0.09, type: 'sine', gain: 0.09, delay: 0.02 });
  }
  kill() {
    this._tone({ freq: 660, dur: 0.08, type: 'square', gain: 0.08 });
    this._tone({ freq: 990, dur: 0.14, type: 'square', gain: 0.07, delay: 0.06 });
  }
  headshotDing() { this._tone({ freq: 2200, dur: 0.16, type: 'sine', gain: 0.1 }); this._tone({ freq: 3300, dur: 0.22, type: 'sine', gain: 0.06, delay: 0.03 }); }
  impact(x, z) { const { att, pan } = x !== undefined ? this._spatial(x, z) : { att: 1, pan: 0 }; this._noiseBurst({ dur: 0.04, freq: 3000, q: 2, gain: 0.09 * att, pan }); }
  reload() {
    this._noiseBurst({ dur: 0.05, freq: 2400, q: 3, gain: 0.13 });
    this._tone({ freq: 420, dur: 0.04, type: 'square', gain: 0.04, delay: 0.04 });
    this._noiseBurst({ dur: 0.06, freq: 1600, q: 3, gain: 0.12, delay: 0.5 });
    this._tone({ freq: 300, dur: 0.05, type: 'square', gain: 0.05, delay: 0.52 });
    this._noiseBurst({ dur: 0.05, freq: 2800, q: 3, gain: 0.1, delay: 0.85 });
  }
  swap() { this._noiseBurst({ dur: 0.06, freq: 2000, q: 2, gain: 0.08 }); this._tone({ freq: 500, dur: 0.05, type: 'square', gain: 0.03, delay: 0.05 }); }
  step(sprint = false) {
    this._noiseBurst({ dur: 0.055, freq: 220 + Math.random() * 90, q: 1.2, gain: sprint ? 0.16 : 0.09, type: 'lowpass' });
    this._noiseBurst({ dur: 0.03, freq: 2400 + Math.random() * 800, q: 3, gain: 0.02 });
  }
  jump() { this._noiseBurst({ dur: 0.09, freq: 500, q: 1, gain: 0.04, type: 'lowpass' }); }
  land(hard = false) { this._noiseBurst({ dur: hard ? 0.16 : 0.09, freq: hard ? 160 : 240, q: 1, gain: hard ? 0.2 : 0.07, type: 'lowpass' }); }
  hurt() {
    this._tone({ freq: 140, dur: 0.16, type: 'sawtooth', gain: 0.16, slide: 70 });
    this._noiseBurst({ dur: 0.18, freq: 700, q: 0.7, gain: 0.18, sweep: 200 });
  }
  shieldHit() { this._tone({ freq: 900, dur: 0.18, type: 'sine', gain: 0.12, slide: 1600 }); }
  death() {
    this._tone({ freq: 220, dur: 1.1, type: 'sawtooth', gain: 0.16, slide: 40 });
    this._noiseBurst({ dur: 0.8, freq: 300, q: 0.6, gain: 0.2, sweep: 60, type: 'lowpass' });
  }
  explode(x, z) {
    const { att, pan } = x !== undefined ? this._spatial(x, z) : { att: 1, pan: 0 };
    this._noiseBurst({ dur: 0.8, freq: 900, q: 0.5, gain: 0.4 * att, sweep: 60, pan, type: 'lowpass' });
    this._tone({ freq: 60, dur: 0.7, type: 'sine', gain: 0.4 * att, slide: 28, pan });
  }
  pickup(kind = 'health') {
    const base = kind === 'health' ? 520 : kind === 'armor' ? 380 : kind === 'titap' ? 470 : kind === 'saqe' ? 620 : 700;
    this._tone({ freq: base, dur: 0.1, type: 'sine', gain: 0.1 });
    this._tone({ freq: base * 1.5, dur: 0.16, type: 'sine', gain: 0.08, delay: 0.07 });
  }
  powerup(kind = 'amp') {
    const f = kind === 'amp' ? 440 : kind === 'speed' ? 660 : kind === 'vision' ? 990 : 330;
    this._tone({ freq: f, dur: 0.18, type: 'sawtooth', gain: 0.09 });
    this._tone({ freq: f * 1.33, dur: 0.2, type: 'sawtooth', gain: 0.07, delay: 0.08 });
    this._tone({ freq: f * 1.5, dur: 0.3, type: 'sine', gain: 0.08, delay: 0.16 });
  }
  uiHover() { this._tone({ freq: 700, dur: 0.03, type: 'square', gain: 0.015 }); }
  uiClick() { this._tone({ freq: 500, dur: 0.05, type: 'square', gain: 0.03 }); this._tone({ freq: 900, dur: 0.05, type: 'square', gain: 0.02, delay: 0.03 }); }
  uiOpen() { this._tone({ freq: 300, dur: 0.12, type: 'triangle', gain: 0.04, slide: 500 }); }
  melee() { this._noiseBurst({ dur: 0.12, freq: 1400, q: 0.8, gain: 0.1, sweep: 500 }); }
  meleeHit() { this._tone({ freq: 160, dur: 0.12, type: 'square', gain: 0.14, slide: 60 }); this._noiseBurst({ dur: 0.1, freq: 600, q: 1, gain: 0.16 }); }
  whoosh() { this._noiseBurst({ dur: 0.18, freq: 900, q: 1.2, gain: 0.06, sweep: 2400 }); }
  lowHealthBeep() { this._tone({ freq: 880, dur: 0.06, type: 'sine', gain: 0.035 }); }

  heartbeat() {
    this._tone({ freq: 60, dur: 0.08, type: 'sine', gain: 0.14, slide: 40 });
    this._tone({ freq: 52, dur: 0.08, type: 'sine', gain: 0.1, slide: 36, delay: 0.16 });
  }

  // ---------------- ambience & music ----------------
  startAmbience() {
    if (!this.ready || this._started) return;
    this._started = true;
    // deep industrial drone
    const drone = this.ctx.createOscillator();
    drone.type = 'sawtooth'; drone.frequency.value = 41;
    const df = this.ctx.createBiquadFilter(); df.type = 'lowpass'; df.frequency.value = 160; df.Q.value = 3;
    const dg = this.ctx.createGain(); dg.gain.value = 0.22;
    drone.connect(df).connect(dg).connect(this.ambBus);
    drone.start();
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lg = this.ctx.createGain(); lg.gain.value = 40;
    lfo.connect(lg).connect(df.frequency); lfo.start();

    const drone2 = this.ctx.createOscillator();
    drone2.type = 'sine'; drone2.frequency.value = 82.4;
    const d2g = this.ctx.createGain(); d2g.gain.value = 0.05;
    drone2.connect(d2g).connect(this.ambBus); drone2.start();

    // airy noise bed
    const src = this.ctx.createBufferSource(); src.buffer = this._noise; src.loop = true;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 480; bp.Q.value = 0.6;
    const ng = this.ctx.createGain(); ng.gain.value = 0.018;
    src.connect(bp).connect(ng).connect(this.ambBus); src.start();

    this._ambNodes.push(drone, lfo, drone2, src);
    this._startMusic();
  }

  _startMusic() {
    // tense pulsing bassline, minor scale — 96 bpm
    const seq = [55, 55, 65.4, 55, 73.4, 55, 82.4, 61.7];
    const step = 60 / 96 / 2;
    const tick = () => {
      if (!this.ready) return;
      const n = seq[this._musicStep % seq.length];
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = n;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + step * 1.8);
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
      o.connect(f).connect(g).connect(this.ambBus);
      o.start(t); o.stop(t + step * 2);
      if (this._musicStep % 8 === 4) this._tone({ freq: 1200, dur: 0.05, type: 'sine', gain: 0.012, bus: this.ambBus });
      this._musicStep++;
    };
    this._musicTimer = setInterval(tick, step * 1000);
  }

  setMusicIntensity(v) {
    // unused stub for future adaptive music
    this._intensity = v;
  }
}
