/* Server-safe view of the exact arena layout used by the browser.
 * arenaData.js contains no document/canvas access, unlike the visual builder. */
export {
  ARENA_DATA, colliders, SPAWNS, PICKUP_SPOTS, POWERUP_SPOTS,
} from '../src/world/arenaData.js';
