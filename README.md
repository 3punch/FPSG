# DUSK PROTOCOL

A tactical arena first-person shooter with three.js bundled, fonts bundled, and procedural textures. The original **DEPLOY** mode remains a browser-only match against bots. The separate **ONLINE MULTIPLAYER** mode uses a small Node.js WebSocket server for real rooms and server-authoritative play.

**Sector 07, the Foundry.** Offline matches use eight players by default, six minutes, first to thirty kills. Online MVP rooms support **2–8 human players** with room codes; the bot roster is configurable only in offline mode.

---

## Play

```bash
npm install
npm run dev      # http://localhost:5173 (offline + online dev WebSocket)
```

The game boots straight to the menu. Hit **DEPLOY** to drop into a match against seven bots by default. Gameplay settings provide **EASY / NORMAL / HARD / IMPOSSIBLE** bot difficulty: the new EASY is easiest, NORMAL is the former EASY, HARD preserves the original NORMAL behavior, and IMPOSSIBLE is the former HARD. **EASY is the default for a new or cleared save**; older saved difficulty values are migrated automatically without overwriting an explicitly saved choice. The **1–12 bot** roster has slider and lower/raise controls.

Choose **ALPHA / blue** or **Vanguard / red** in the Operator panel. Friendly fire is disabled for players and bots on the same team. First-person hands are segmented robot hands with team-colored cuffs, sleeves, and small status lights.

```bash
npm run build    # production bundle into dist/
npm run preview  # serve the built bundle on :4173
npm run lint     # eslint src, server and server tools
npm run test:online
```

### Real online multiplayer

```bash
npm run dev          # Vite dev server + same-origin /ws (HMR remains enabled)
npm run dev:online   # production-like build + static/WebSocket server on :5173
# Or, after npm run build:
npm run server
```

Open the online URL in two browsers, choose **ONLINE MULTIPLAYER**, create a room in one, and join with its code in the other. Any player in the room can start once at least two players are present. The server assigns balanced teams, simulates movement and weapons at 30 Hz, sends snapshots at 20 Hz, and owns health, ammo, kills, pickups and the match timer. The client predicts local movement and reconciles unacknowledged inputs; remote players are rendered avatars, not local bots.

The endpoint is same-origin `/ws`; a plain static server or `vite preview` does not provide it. `npm run dev` attaches it through the Vite plugin, while `npm run server` serves the production bundle and WebSocket endpoint together. `GET /health` is available on the production server for a basic process check. To regenerate the shared collision/spawn snapshot after changing the arena layout, run `npm run extract:arena` and commit the resulting `src/world/arenaData.js`.

For a small free-tier deployment, use a Node 20+ web service that supports persistent processes and WebSocket upgrades, then run the build and `npm run server` with `PORT` set. Static-only free hosting (for example, a host that only serves `dist/`) cannot provide authoritative multiplayer. Free plans may sleep or restart idle processes, so reconnect handling and provider-specific WebSocket/static behavior must be checked before advertising a public room. Rooms are in-memory in this MVP and a server restart clears them. No hosted deployment is implied by this repository change.

## Controls

| Action | Keyboard / Mouse |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Sprint | `Shift` |
| Climb | Use the arena’s stairs and ramps |
| Fire | Left mouse |
| Aim / scope | Right mouse |
| Reload | `R` |
| Switch weapon | `1` `2` `3` or mouse wheel |
| Melee | `Q` |
| Scoreboard (hold) | `Tab` |
| Pause | `Esc` |

Movement is grounded: there is no jumping, crouching, or sliding. Use stairs and ramps to reach high ground; falling and landing still work.

The rebuilt **SECTOR 07** layout has a rectangular outer catwalk, four wide corner ramps, straight radial bridges to a square reactor ring, and four short stair flights onto the central plaza. Ramp collision uses small, non-overlapping treads so ascent and descent stay grounded; there are no launch pads or jump-only connections.

On phones and tablets a touch layout appears automatically during live play: an analog stick bottom-left, and fire / aim / reload / swap buttons bottom-right. Drag anywhere else on the screen to look.

## Game modes and rules

Timed deathmatch. 360 seconds, first team to 30 kills wins. Kills only count once the match leaves warmup.

Three weapons, each with a distinct role:

| Weapon | Damage | Fire rate | Magazine | Notes |
| --- | --- | --- | --- | --- |
| **VX-9 Rifle** | 17 | 640 rpm | 30 + 240 | 2.2× headshot. The all-rounder. |
| **BR-12 Breacher** | 12 × 9 pellets | 78 rpm | 8 + 48 | Devastating at point blank. |
| **ARC-7 Railgun** | 88 | charge | 5 + 25 | Hold to charge, pierces 3 targets. |

Pickups use a shared balance table in `src/systems/pickupConfig.js`. Damage Amp, Velocity, X-Ray, and Aegis last **30 seconds**. Saqe grants **30 seconds of invulnerability**; Titap (the **TI-TRAP Golden** wrapper) grants **30 seconds of +50% player bullet damage**. Damage Amp adds **35%** to player bullet damage, Velocity adds **35%** to movement speed, and Aegis reduces incoming damage to **40%**. Health is fully restored by the energy can, and armor gives the player **+50** armor (bots receive **+40**). Saqe and Titap are player-only timed pickups; bots do not target or consume them. Health/armor and powerup respawn timers remain independent.

The speed pickup uses a credited Air Force 1 Low–inspired model by **freemen (lox148822847)**, licensed **CC BY 4.0** and redistributed through [JerichoooB/SNEAKER](https://github.com/JerichoooB/SNEAKER). It has been compressed, normalized, and recoloured for this game; see `public/models/af1.LICENSE.txt`. This is not an official Nike replica or endorsement.

Armor, damage amp, and shield use original procedural product models in `src/systems/powerupArt.js`, with printed labels, brushed-metal detail, and layered mechanical housings. The VR visor remains in `src/systems/spectraArt.js`, the energy can and snack packaging remain procedural in `src/systems/referencePickupArt.js`, and their pickup art does not alter the shared balance table.

In offline mode, kill streaks at 3 / 5 / 7 / 10 grant escalating rewards: faster reload, an ammo restock, an Aegis shield, and a full restore. The online MVP keeps the shared core combat and match rules but does not run the offline bot/streak reward AI.

Rank and XP persist to `localStorage` under the key `dusk-protocol.v2`, along with sensitivity, FOV, quality, callsign, preferred loadout, team, bot difficulty, and bot count. XP is `kills×40 + headshots×15 + streak×12 + (win ? 250 : 60) + 40`.

## Architecture

```
vite.config.js       dev-only /ws plugin; leaves Vite HMR upgrades intact
src/
  main.js            entry point, audio unlock, touch controls
  game.js            renderer, main loop, spawn logic, match wiring
  core/
    settings.js      localStorage persistence, ranks, XP and difficulty migration
    teams.js         team colors, friendly-fire rules and roster balancing
    input.js         pointer lock, keys, mouse, edge-triggered presses
    physics.js       capsule vs AABB movement, raycasts (server-safe shared data)
    movement.js      shared online prediction/server movement step
    utils.js         math + every procedural canvas texture
    audio.js         procedural WebAudio SFX and ambience
  world/arena.js     the whole foundry: geometry, lights, colliders
  world/arenaData.js generated canonical collider/spawn/pickup snapshot
  entities/
    player.js        controller: movement, ADS, recoil, death cam
    bot.js           AI state machine and its rig
    viewmodelHands.js first-person robot hands and team-colored cuffs/sleeves
    weapons.js       viewmodels and offline hitscan; online feedback only
    weaponDefs.js    pure shared weapon balance data
    remoteAvatar.js  rendered remote-player avatars
  systems/
    online.js        browser WebSocket transport and input history
    onlineGame.js    online game loop, reconciliation and remote roster
    onlineProtocol.js shared validation, room codes and rates
    match.js         scoring, timers, teams
    effects.js       pooled tracers, sparks, decals, damage numbers
    pickups.js       health / armor / powerup spawning and pickup rules
    pickupArt.js     pickup art facade and shared power icons
    referencePickupArt.js  Saqe, Titap, energy can and sneaker GLB loader
    powerupArt.js    original armor, damage amp and shield product models
    spectraArt.js    existing SPECTRA visor model and materials
    pickupConfig.js  shared pickup colors, values, durations and respawns
    nameplates.js    DOM nameplates projected from 3D
  ui/
    hud.js           reticle, health, ammo, minimap, killfeed
    menu.js          loadout, settings, briefing, results wiring
server/
  simulation.js      authoritative rooms, movement, combat, pickups and match state
  gameServer.js      WebSocket rooms, validation, ticks and snapshots
  world.js           server-safe access to the shared arena data
tools/
  server.mjs         static dist server + same-process WebSocket endpoint
  extract-arena-data.mjs  reproducible arena snapshot extraction
```

### Notes on rendering

- **Metal needs an environment map.** Every `MeshStandardMaterial` with `metalness > 0` renders black without one. A small PMREM environment is generated from a handful of emissive panels at startup rather than pulling in the heavier `RoomEnvironment` example.
- **Emissive values are deliberately modest.** The renderer uses ACES filmic tone mapping, and anything above roughly 1.6 clips to flat white. Structural trim sits near 0.6; only the reactor core runs hot.
- **Static geometry is merged per material.** The arena drops to ~196 draw calls this way. Bots are merged per articulated segment (torso, each forearm, each shin, weapon) so joints still animate while each bot costs about six draw calls instead of twenty-one.
- **Shadows are throttled.** Shadow maps update on a tick rather than every frame, and the renderer scales its resolution between 0.55× and 1.5× to hold frame rate.

## License

ISC.
