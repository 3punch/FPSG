/* DUSK PROTOCOL — persistent settings, progression and loadout */

import { DEFAULT_TEAM, normalizeTeam } from './teams.js';

const STORAGE_KEY = 'dusk-protocol.v2';
const DIFFICULTY_SCHEMA_VERSION = 2;

export const QUALITY_NAMES = ['LOW', 'MEDIUM', 'HIGH'];
export const DIFFICULTY_NAMES = Object.freeze(['EASY', 'NORMAL', 'HARD', 'IMPOSSIBLE']);
// HARD is the former NORMAL profile: the original baseline behavior.
export const BASELINE_DIFFICULTY = 2;
// EASY is the default only when no difficulty has been saved. Existing saved
// choices are still migrated below rather than overwritten.
export const DEFAULT_DIFFICULTY = 0;
export const BOT_COUNT_MIN = 1;
export const BOT_COUNT_MAX = 12;
export const DEFAULT_BOT_COUNT = 7;

export function normalizeBotCount(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return DEFAULT_BOT_COUNT;
  if (typeof value === 'string' && !value.trim()) return DEFAULT_BOT_COUNT;
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_BOT_COUNT;
  return Math.max(BOT_COUNT_MIN, Math.min(BOT_COUNT_MAX, Math.round(number)));
}

// The first three existing profiles were renamed as requested. HARD is the
// identity profile, so the original game balance remains available unchanged.
export const DIFFICULTY_PROFILES = Object.freeze([
  Object.freeze({ skillScale: 0.45, reactionScale: 1.75, accuracyScale: 2.10, fireRateScale: 0.62, damageScale: 0.55, moveScale: 0.78 }),
  Object.freeze({ skillScale: 0.65, reactionScale: 1.45, accuracyScale: 1.65, fireRateScale: 0.78, damageScale: 0.72, moveScale: 0.88 }),
  Object.freeze({ skillScale: 1, reactionScale: 1, accuracyScale: 1, fireRateScale: 1, damageScale: 1, moveScale: 1 }),
  Object.freeze({ skillScale: 1.18, reactionScale: 0.72, accuracyScale: 0.62, fireRateScale: 1.18, damageScale: 1.12, moveScale: 1.08 }),
]);

export function difficultyIndex(value) {
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return DEFAULT_DIFFICULTY;
    const named = DIFFICULTY_NAMES.indexOf(text.toUpperCase());
    if (named >= 0) return named;
    if (!/^-?\d+(?:\.\d+)?$/.test(text)) return DEFAULT_DIFFICULTY;
    value = Number(text);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_DIFFICULTY;
  const index = Math.round(value);
  return index >= 0 && index < DIFFICULTY_NAMES.length ? index : DEFAULT_DIFFICULTY;
}

/* Settings created by the previous three-level build store numeric indices.
 * Migrate them once, while leaving all other saved preferences untouched. */
function legacyDifficultyIndex(value) {
  if (typeof value === 'string') {
    const text = value.trim().toUpperCase();
    if (text === 'IMPOSSIBLE') return 3;
    const named = ['EASY', 'NORMAL', 'HARD'].indexOf(text);
    if (named >= 0) return named;
    if (!/^-?\d+(?:\.\d+)?$/.test(text)) return 1;
    value = Number(text);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  const index = Math.round(value);
  return index >= 0 && index <= 2 ? index : 1;
}

function migrateStoredDifficulty(stored) {
  if (!stored || typeof stored !== 'object') return stored;
  if (Number(stored.difficultyVersion) === DIFFICULTY_SCHEMA_VERSION) return stored;
  // A missing difficulty means this is a fresh/partial save, not an old
  // HARD choice. Let deepMerge supply DEFAULT_DIFFICULTY (EASY).
  if (!Object.hasOwn(stored, 'difficulty')) return stored;
  const oldIndex = legacyDifficultyIndex(stored.difficulty);
  const migratedIndex = oldIndex === 3 ? 3 : oldIndex + 1;
  return { ...stored, difficulty: migratedIndex, difficultyVersion: DIFFICULTY_SCHEMA_VERSION };
}

export function getDifficultyProfile(value) {
  return DIFFICULTY_PROFILES[difficultyIndex(value)];
}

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
  team: DEFAULT_TEAM,
  difficulty: DEFAULT_DIFFICULTY,
  difficultyVersion: DIFFICULTY_SCHEMA_VERSION,
  botCount: DEFAULT_BOT_COUNT,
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
    this.data = deepMerge(DEFAULTS, migrateStoredDifficulty(readStore()));
    this.data.difficulty = difficultyIndex(this.data.difficulty);
    this.data.difficultyVersion = DIFFICULTY_SCHEMA_VERSION;
    this.data.team = normalizeTeam(this.data.team);
    this.data.botCount = normalizeBotCount(this.data.botCount);
    this.listeners = new Set();
  }

  get(key) { return this.data[key]; }
  set(key, value) {
    if (key === 'difficulty') {
      value = difficultyIndex(value);
      this.data.difficultyVersion = DIFFICULTY_SCHEMA_VERSION;
    }
    if (key === 'team') value = normalizeTeam(value);
    if (key === 'botCount') value = normalizeBotCount(value);
    this.data[key] = value;
    this.save();
    for (const fn of this.listeners) fn(key, value);
  }
  patch(obj) {
    Object.assign(this.data, obj);
    if (obj && Object.hasOwn(obj, 'difficulty')) {
      this.data.difficulty = difficultyIndex(obj.difficulty);
      this.data.difficultyVersion = DIFFICULTY_SCHEMA_VERSION;
    }
    if (obj && Object.hasOwn(obj, 'team')) this.data.team = normalizeTeam(obj.team);
    if (obj && Object.hasOwn(obj, 'botCount')) this.data.botCount = normalizeBotCount(obj.botCount);
    this.save();
    for (const fn of this.listeners) fn(null, obj);
  }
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
