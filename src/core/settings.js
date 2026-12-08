/* DUSK PROTOCOL — persistent settings, progression and loadout */

const STORAGE_KEY = 'dusk-protocol.v2';

export const QUALITY_NAMES = ['LOW', 'MEDIUM', 'HIGH'];

export const RANKS = [
  { name: 'RECRUIT', xp: 0 },
  { name: 'PRIVATE', xp: 900 },
  { name: 'CORPORAL', xp: 2100 },
  { name: 'SERGEANT', xp: 3800 },
  { name: 'LIEUTENANT', xp: 6000 },
  { name: 'CAPTAIN', xp: 9000 },
  { name: 'MAJOR', xp: 13000 },
  { name: 'COLONEL', xp: 18000 },
  { name: 'COMMANDER', xp: 25000 },
  { name: 'LEGEND', xp: 35000 },
];

export const WEAPON_ORDER = ['rifle', 'shotgun', 'railgun'];

const DEFAULTS = {
  sens: 1,
  fov: 90,
  invertY: false,
  toggleAim: false,
  quality: 1,
  renderScale: 1,
  bloom: true,
  motionBlur: true,
  showFps: true,
  master: 0.7,
  sfx: 1,
  ambience: 0.8,
  callsign: 'VIPER',
  primary: 'rifle',
  stats: { kills: 0, deaths: 0, bestStreak: 0, matches: 0, wins: 0, headshots: 0, shots: 0, hits: 0 },
  xp: 0,
};

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const key of Object.keys(patch || {})) {
    const v = patch[key];
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof base[key] === 'object') out[key] = deepMerge(base[key], v);
    else if (v !== undefined) out[key] = v;
  }
  return out;
}

function readStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

export class Settings {
  constructor() {
    this.data = deepMerge(DEFAULTS, readStore());
    this.listeners = new Set();
  }

  get(key) { return this.data[key]; }
  set(key, value) {
    this.data[key] = value;
    this.save();
    for (const fn of this.listeners) fn(key, value);
  }
  patch(obj) { Object.assign(this.data, obj); this.save(); for (const fn of this.listeners) fn(null, obj); }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data)); } catch { /* private mode */ } }

  rank() {
    const xp = this.data.xp || 0;
    let idx = 0;
    for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].xp) idx = i;
    const level = idx + 1;
    const start = RANKS[idx].xp;
    const next = RANKS[idx + 1]?.xp ?? start + 10000;
    const progress = Math.min(1, (xp - start) / Math.max(1, next - start));
    return { level, name: RANKS[idx].name, xp, next, start, progress, isMax: idx === RANKS.length - 1 };
  }

  addMatchResult({ kills, deaths, headshots, streak, won }) {
    const s = this.data.stats;
    s.kills += kills; s.deaths += deaths; s.headshots += headshots;
    s.bestStreak = Math.max(s.bestStreak, streak);
    s.matches += 1; if (won) s.wins += 1;
    const xp = Math.round(kills * 40 + headshots * 15 + streak * 12 + (won ? 250 : 60) + 40);
    this.data.xp = Math.min(RANKS[RANKS.length - 1].xp + 9000, (this.data.xp || 0) + xp);
    this.save();
    return xp;
  }
}
