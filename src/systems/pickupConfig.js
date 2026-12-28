/* DUSK PROTOCOL — pickup identity and baseline balance.
 * Art and gameplay are separated so the product models never change pickup
 * values. Timed effects share one duration; instant items keep their own
 * respawn timers.
 */

export const ITEM_EFFECT_DURATION = 30;

export const POWER_COLORS = Object.freeze({
  amp: 0xff9a3c,
  speed: 0xf2f5fa,
  vision: 0x36f0ff,
  shield: 0x45a8ff,
  saqe: 0xf5b942,
  titap: 0xd08a3c,
});

/* Every timed item/power-up lasts 30 seconds, including the two snack items. */
export const POWER_DURATION = Object.freeze({
  amp: ITEM_EFFECT_DURATION,
  shield: ITEM_EFFECT_DURATION,
  speed: ITEM_EFFECT_DURATION,
  vision: ITEM_EFFECT_DURATION,
  saqe: ITEM_EFFECT_DURATION,
  titap: ITEM_EFFECT_DURATION,
});

export const POWER_RESPAWN = 22;

/* Deliberately modest, readable balance changes. The speed shoe is slightly
 * stronger than the old 1.28 multiplier; Titap is a clear but not instant-kill
 * bullet-damage boost. Amp now has an effect too, instead of only a timer. */
export const PLAYER_BALANCE = Object.freeze({
  speedMultiplier: 1.35,
  ampDamageMultiplier: 1.35,
  titapDamageMultiplier: 1.5,
});

export function createPowerState() {
  return { amp: 0, speed: 0, vision: 0, shield: 0, saqe: 0, titap: 0 };
}

export const ARMOR_ITEM = Object.freeze({
  color: 0x45a8ff,
  label: '+50 ARMOR',
  amount: 50,
  botAmount: 40,
  respawn: 16,
});

/* Saqe and Titap are player timed effects, not healing items. The energy can
 * is the instant health refill. Infinity is intentional: Player.heal clamps
 * it to maxHealth, making the can a full refill from any health value. */
export const HEALTH_ITEMS = Object.freeze({
  health: Object.freeze({
    color: 0x2fd8c0,
    label: 'FULL HEALTH REFILL',
    heal: Infinity,
    botHeal: 40,
    armor: 0,
    botArmor: 0,
    respawn: 16,
  }),
  titap: Object.freeze({
    color: 0xd08a3c,
    label: '+50% BULLET DAMAGE · 30s',
    heal: 0,
    botHeal: 0,
    armor: 0,
    botArmor: 0,
    respawn: 16,
  }),
  saqe: Object.freeze({
    color: 0xf5b942,
    label: 'INVULNERABLE · 30s',
    heal: 0,
    botHeal: 0,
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
