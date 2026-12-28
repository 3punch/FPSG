/* DUSK PROTOCOL — floating enemy nameplates + health bars + damage flash.
 * Rendered as DOM overlays projected from 3D, so they stay crisp at any resolution. */
import * as THREE from 'three';
import { raycastWorld } from '../core/physics.js';
import { areTeammates } from '../core/teams.js';

const MAX_PLATES = 10;

export class Nameplates {
  constructor({ hudRoot, camera, bots, player }) {
    this.camera = camera;
    this.bots = bots;
    this.player = player;
    this.container = document.createElement('div');
    this.container.id = 'nameplates';
    hudRoot.appendChild(this.container);

    this.plates = [];
    for (let i = 0; i < MAX_PLATES; i++) {
      const el = document.createElement('div');
      el.className = 'nplate';
      el.innerHTML = `
        <div class="np-row"><span class="np-team"></span><span class="np-name"></span></div>
        <div class="np-bar"><i></i></div>`;
      el.style.display = 'none';
      this.container.appendChild(el);
      this.plates.push({
        el, team: el.querySelector('.np-team'), name: el.querySelector('.np-name'),
        bar: el.querySelector('.np-bar > i'), wrap: el.querySelector('.np-bar'),
        health: 100, lastHealth: 100, flash: 0, lastSeenT: -99,
      });
    }
    // ally chevrons
    this.allyEls = [];
    for (let i = 0; i < 6; i++) {
      const el = document.createElement('div');
      el.className = 'ally-chev';
      el.innerHTML = '▲';
      el.style.display = 'none';
      this.container.appendChild(el);
      this.allyEls.push(el);
    }
    this.v = new THREE.Vector3();
    this.occl = new Map();   // bot id -> is there geometry between camera and bot
    this.occlT = 0;
  }

  update(dt, t) {
    const cam = this.camera;
    const player = this.player;
    if (!player.alive) {
      for (const p of this.plates) p.el.style.display = 'none';
      return;
    }
    const W = innerWidth, H = innerHeight;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);

    // X-ray: while active, plates ignore walls and render with a cyan glow.
    const seeThrough = player.powers?.vision > 0;
    this.occlT -= dt;
    const refreshOcc = this.occlT <= 0;
    if (refreshOcc) this.occlT = 0.12;   // ~8 raycast sweeps per second is plenty

    let bi = 0;
    for (const bot of this.bots.list) {
      if (bi >= MAX_PLATES) break;
      const plate = this.plates[bi];
      plate.el.classList.toggle('is-xray', seeThrough);
      if (bot.dead) { plate.el.style.display = 'none'; continue; }

      // Allies are marked with a small chevron only (no HP bar / no name clutter).
      if (areTeammates(this.player, bot)) {
        plate.el.style.display = 'none';
        continue;
      }
      const toBot = this.v.set(bot.position.x, bot.position.y + 2.3, bot.position.z);
      const dist = toBot.distanceTo(cam.position);
      const maxDist = seeThrough ? 80 : 55;
      const inView = dist < maxDist && toBot.clone().sub(cam.position).normalize().dot(fwd) > 0.35;
      if (!inView) { plate.el.style.display = 'none'; continue; }

      // Normal vision: a nameplate only shows when the line to it is clear.
      // Without this the plates leaked through every wall, which made the
      // X-ray power pointless and handed away enemy positions for free.
      if (!seeThrough) {
        if (refreshOcc || !this.occl.has(bot.id)) {
          const ox = cam.position.x, oy = cam.position.y, oz = cam.position.z;
          const dx = toBot.x - ox, dy = toBot.y - oy, dz = toBot.z - oz;
          const len = Math.hypot(dx, dy, dz) || 1;
          const hit = raycastWorld(ox, oy, oz, dx / len, dy / len, dz / len, Math.max(0.1, len - 0.7));
          this.occl.set(bot.id, !!hit);
        }
        if (this.occl.get(bot.id)) { plate.el.style.display = 'none'; continue; }
      }

      const proj = toBot.clone().project(cam);
      if (proj.z > 1 || proj.z < -1) { plate.el.style.display = 'none'; continue; }

      // hide nameplates of teammates? show all but colour by team (readable in a team DM)
      const x = (proj.x * 0.5 + 0.5) * W;
      const y = (-proj.y * 0.5 + 0.5) * H;

      // health change flash
      if (bot.health < plate.lastHealth - 0.5) plate.flash = 1;
      plate.lastHealth = bot.health;
      plate.flash = Math.max(0, plate.flash - dt * 3);

      plate.el.style.display = 'flex';
      plate.el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      plate.el.style.opacity = String(Math.max(0.25, Math.min(1, 1.4 - dist / 50)));

      if (plate.name.textContent !== bot.name) {
        plate.name.textContent = bot.name;
        plate.team.textContent = bot.team === 'red' ? 'VNG' : 'ALP';
        plate.el.classList.toggle('is-red', bot.team === 'red');
        plate.el.classList.toggle('is-blue', bot.team === 'blue');
      }
      const hp = Math.max(0, bot.health) / 100;
      if (Math.abs(hp - plate.health) > 0.004) {
        plate.health = hp;
        plate.bar.style.transform = `scaleX(${hp})`;
      }
      plate.el.classList.toggle('flashing', plate.flash > 0.2);
      bi++;
    }
    // hide unused
    for (let i = bi; i < MAX_PLATES; i++) this.plates[i].el.style.display = 'none';

    // ---- ally chevrons ----
    let ai = 0;
    for (const bot of this.bots.list) {
      if (!areTeammates(this.player, bot) || ai >= this.allyEls.length) continue;
      const el = this.allyEls[ai];
      if (bot.dead) { el.style.display = 'none'; ai++; continue; }
      const p = this.v.set(bot.position.x, bot.position.y + 2.25, bot.position.z);
      const dist = p.distanceTo(cam.position);
      if (dist > 45 || p.clone().sub(cam.position).normalize().dot(fwd) < 0.45) { el.style.display = 'none'; ai++; continue; }
      const proj = p.project(cam);
      el.style.display = 'block';
      el.style.transform = `translate(-50%,-50%) translate(${((proj.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-proj.y * 0.5 + 0.5) * H).toFixed(1)}px)`;
      el.style.opacity = String(Math.max(0.3, 1.2 - dist / 40));
      ai++;
    }
    for (let i = ai; i < this.allyEls.length; i++) this.allyEls[i].style.display = 'none';
  }
}
