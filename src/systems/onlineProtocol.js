/* Shared, dependency-free protocol helpers for the small-room online MVP. */
export const ONLINE_MAX_PLAYERS = 8;
export const ONLINE_TICK_RATE = 30;
export const ONLINE_SNAPSHOT_RATE = 20;
export const ONLINE_WEAPONS = new Set(['rifle', 'shotgun', 'railgun']);

export function normalizeRoom(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function sanitizeCallsign(value, fallback = 'VIPER') {
  const cleaned = String(value ?? '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12);
  return cleaned || sanitizeCallsign(fallback, 'VIPER');
}

export function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function clampNumber(value, min, max, fallback = 0) {
  return Math.min(max, Math.max(min, finiteNumber(value, fallback)));
}

export function normalizeInput(value = {}) {
  const yaw = finiteNumber(value.yaw, 0);
  return {
    fwd: clampNumber(value.fwd, -1, 1),
    strafe: clampNumber(value.strafe, -1, 1),
    sprint: Boolean(value.sprint),
    ads: clampNumber(value.ads, 0, 1),
    // Keep orientation bounded without changing its direction after repeated spins.
    yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
    pitch: clampNumber(value.pitch, -Math.PI / 2 + 0.04, Math.PI / 2 - 0.04),
    weapon: ONLINE_WEAPONS.has(value.weapon) ? value.weapon : 'rifle',
    firing: Boolean(value.firing),
  };
}

export function onlineSocketUrl(locationLike) {
  const protocol = locationLike.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${locationLike.host}/ws`;
}
