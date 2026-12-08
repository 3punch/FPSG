# DUSK PROTOCOL

A tactical arena first-person shooter that runs entirely in the browser. No server, no network requests, no game engine download — three.js bundled, fonts bundled, all textures generated procedurally at runtime.

**Sector 07, the Foundry.** Eight players, six minutes, first to thirty kills.

---

## Play

```bash
npm install
npm run dev      # http://localhost:5173
```

The game boots straight to the menu. Hit **DEPLOY** to drop into a match against seven bots.

```bash
npm run build    # production bundle into dist/
npm run preview  # serve the built bundle on :4173
npm run lint     # eslint
```

## Controls

| Action | Keyboard / Mouse |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Sprint | `Shift` |
| Jump / double-jump | `Space` |
| Crouch / slide | `C` |
| Fire | Left mouse |
| Aim / scope | Right mouse |
| Reload | `R` |
| Switch weapon | `1` `2` `3` or mouse wheel |
| Melee | `Q` |
| Scoreboard (hold) | `Tab` |
| Pause | `Esc` |

On phones and tablets a touch layout appears automatically during live play: an analog stick bottom-left, and fire / aim / reload / jump / swap buttons bottom-right. Drag anywhere else on the screen to look.

## Game modes and rules

Timed deathmatch. 360 seconds, first team to 30 kills wins. Kills only count once the match leaves warmup.

Three weapons, each with a distinct role:

| Weapon | Damage | Fire rate | Magazine | Notes |
| --- | --- | --- | --- | --- |
| **VX-9 Rifle** | 17 | 640 rpm | 30 + 240 | 2.2× headshot. The all-rounder. |
| **BR-12 Breacher** | 12 × 9 pellets | 78 rpm | 8 + 48 | Devastating at point blank. |
| **ARC-7 Railgun** | 88 | charge | 5 + 25 | Hold to charge, pierces 3 targets. |

Pickups: health (+35), armor (+50), and three timed powerups — **DAMAGE AMP**, **OVERCLOCK**, and **AEGIS** (40% damage reduction), each lasting 8 seconds.

Kill streaks at 3 / 5 / 7 / 10 grant escalating rewards: faster reload, an ammo restock, an Aegis shield, and a full restore.

Rank and XP persist to `localStorage` under the key `dusk-protocol.v2`, along with sensitivity, FOV, quality, callsign, and preferred loadout. XP is `kills×40 + headshots×15 + streak×12 + (win ? 250 : 60) + 40`.

## Architecture

```
src/
  main.js            entry point, audio unlock, touch controls
  game.js            renderer, main loop, spawn logic, match wiring
  core/
    settings.js      localStorage persistence, ranks, XP
    input.js         pointer lock, keys, mouse, edge-triggered presses
    physics.js       capsule vs AABB movement, raycasts
    utils.js         math + every procedural canvas texture
    audio.js         procedural WebAudio SFX and ambience
  world/arena.js     the whole foundry: geometry, lights, colliders
  entities/
    player.js        controller: movement, ADS, recoil, death cam
    bot.js           AI state machine and its rig
    weapons.js       weapon defs, viewmodels, hitscan
  systems/
    match.js         scoring, timers, teams
    effects.js       pooled tracers, sparks, decals, damage numbers
    pickups.js       health / armor / powerup spawning
    nameplates.js    DOM nameplates projected from 3D
  ui/
    hud.js           reticle, health, ammo, minimap, killfeed
    menu.js          loadout, settings, briefing, results wiring
```

### Notes on rendering

- **Metal needs an environment map.** Every `MeshStandardMaterial` with `metalness > 0` renders black without one. A small PMREM environment is generated from a handful of emissive panels at startup rather than pulling in the heavier `RoomEnvironment` example.
- **Emissive values are deliberately modest.** The renderer uses ACES filmic tone mapping, and anything above roughly 1.6 clips to flat white. Structural trim sits near 0.6; only the reactor core runs hot.
- **Static geometry is merged per material.** The arena drops to ~196 draw calls this way. Bots are merged per articulated segment (torso, each forearm, each shin, weapon) so joints still animate while each bot costs about six draw calls instead of twenty-one.
- **Shadows are throttled.** Shadow maps update on a tick rather than every frame, and the renderer scales its resolution between 0.55× and 1.5× to hold frame rate.

## License

ISC.
