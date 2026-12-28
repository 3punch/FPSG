/* DUSK PROTOCOL — shared team identity, colors and friendly-fire rules. */

export const DEFAULT_TEAM = 'blue';
export const TEAM_COLORS = Object.freeze({
  blue: 0x45a8ff,
  red: 0xff4b5c,
});
export const TEAM_NAMES = Object.freeze({
  blue: 'ALPHA',
  red: 'VANGUARD',
});

export function normalizeTeam(value) {
  return String(value ?? '').trim().toLowerCase() === 'red' ? 'red' : 'blue';
}

export function otherTeam(value) {
  return normalizeTeam(value) === 'blue' ? 'red' : 'blue';
}

export function entityTeam(entity) {
  if (!entity) return null;
  if (entity.team) return normalizeTeam(entity.team);
  return entity.isPlayer ? DEFAULT_TEAM : null;
}

/** True when two combatants belong to the same team. */
export function areTeammates(a, b) {
  const aTeam = entityTeam(a);
  const bTeam = entityTeam(b);
  return Boolean(aTeam && bTeam && aTeam === bTeam);
}

/**
 * Bot roster targets include the player when balancing teams. The player counts
 * as one participant, so odd bot counts give the extra bot to the opposing team.
 */
export function botTeamTargets(botCount, playerTeam = DEFAULT_TEAM) {
  const total = Math.max(0, Math.floor(Number(botCount) || 0));
  const playerSide = normalizeTeam(playerTeam);
  const blue = playerSide === 'blue' ? Math.floor(total / 2) : Math.ceil(total / 2);
  return { blue, red: total - blue };
}
