/* DUSK PROTOCOL — pickup identity and baseline balance.
 * Art and gameplay are separated, but the original game values remain the
 * defaults unless a future balance pass explicitly changes them.
 */

export const POWER_COLORS = Object.freeze({
  amp: 0xff9a3c,
  speed: 0xf2f5fa,
  vision: 0x36f0ff,
  shield: 0x45a8ff,
});

/* Original power durations, in seconds. */
export const POWER_DURATION = Object.freeze({
  amp: 8,
  shield: 8,
  speed: 15,
  vision: 15,
});
export const POWER_RESPAWN = 22;

export const ARMOR_ITEM = Object.freeze({
  color: 0x45a8ff,
  label: '+50 ARMOR',
  amount: 50,
  botAmount: 40,
  respawn: 16,
});

/* The reference products keep their original branding. Player and bot values
 * match the original pickup rules; Infinity is intentional for Saqe's full
 * restore because Player.heal clamps it to maxHealth. */
export const HEALTH_ITEMS = Object.freeze({
  health: Object.freeze({
    color: 0x2fd8c0,
    label: '+35 HEALTH',
    heal: 35,
    botHeal: 40,
    armor: 0,
    botArmor: 0,
    respawn: 16,
  }),
  titap: Object.freeze({
    color: 0xd08a3c,
    label: '+50 HEALTH',
    heal: 50,
    botHeal: 50,
    armor: 0,
    botArmor: 0,
    respawn: 16,
  }),
  saqe: Object.freeze({
    color: 0xf5b942,
    label: 'FULL RESTORE',
    heal: Infinity,
    botHeal: 100,
    armor: 0,
    botArmor: 0,
    respawn: 16,
  }),
});

/** One source of truth for minimap dots, pickup toasts and world glows. */
export function pickupColor(kind) {
  if (kind === 'armor') return ARMOR_ITEM.color;
  return HEALTH_ITEMS[kind]?.color ?? POWER_COLORS[kind] ?? 0x2fd8c0;
}
