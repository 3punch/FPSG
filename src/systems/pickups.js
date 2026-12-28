/* DUSK PROTOCOL — health/armor pickups and rotating powerups */
import * as THREE from 'three';
import { PICKUP_SPOTS, POWERUP_SPOTS } from '../world/arena.js';
import { glowTexture, rand, TAU } from '../core/utils.js';

const HEALTH_COLOR = 0x2fd8c0;
const ARMOR_COLOR = 0x45a8ff;
const POWER_COLORS = { amp: 0xff9a3c, speed: 0xf2f5fa, vision: 0x36f0ff, shield: 0x45a8ff };
/* how long each power lasts, in seconds */
const POWER_DURATION = { amp: 8, shield: 8, speed: 15, vision: 15 };

/* ---------------------------------------------------------------- health can
 * Energy-drink can: brushed aluminium body, two blue bands, red stripe and a
 * gold pull-tab. Reads instantly at distance because of the silver/blue split.
 */
function buildEnergyCan() {
  const g = new THREE.Group();
  const alu = new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.22, metalness: 0.72, emissive: 0x242a33, emissiveIntensity: 0.7 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x143a8c, roughness: 0.35, metalness: 0.45, emissive: 0x0e2c72, emissiveIntensity: 1.0 });
  const red = new THREE.MeshStandardMaterial({ color: 0xd3202a, roughness: 0.4, metalness: 0.3, emissive: 0x9a1018, emissiveIntensity: 1.1 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.3, metalness: 0.6, emissive: 0xb07d16, emissiveIntensity: 1.0 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.44, 16), alu);
  g.add(body);

  // tapered neck + gold rim + pull tab
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.07, 16), alu);
  neck.position.y = 0.255;
  g.add(neck);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.02, 16), gold);
  rim.position.y = 0.295;
  g.add(rim);
  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.016, 0.05), gold);
  tab.position.set(0.032, 0.308, 0);
  g.add(tab);

  // two blue bands, the can's signature split
  for (const y of [0.09, -0.07]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.176, 0.176, 0.08, 16), blue);
    band.position.y = y;
    g.add(band);
  }

  // red stripe + gold disc on the face
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.02), red);
  stripe.position.set(0, 0.01, 0.172);
  g.add(stripe);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.018, 12), gold);
  disc.rotation.x = Math.PI / 2;
  disc.position.set(0, 0.045, 0.176);
  g.add(disc);

  return g;
}

function buildShieldShape() {
  const m = new THREE.MeshStandardMaterial({ color: 0x45a8ff, emissive: 0x2288ff, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.4 });
  const g = new THREE.Group();
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.1, 6), m);
  sh.rotation.z = Math.PI / 2;
  const sh2 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.1, 6), m);
  sh2.rotation.z = Math.PI / 2;
  sh2.position.x = 0.16;
  g.add(sh, sh2);
  return g;
}

/* ---------------------------------------------------------------- sneaker
 * Running shoe: white sole, dark upper, and a two-stroke tick on the flank.
 * Both sides get the tick so it reads from any camera angle.
 */
function buildSneaker() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.55, metalness: 0.05, emissive: 0x2a2f38, emissiveIntensity: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.6, metalness: 0.15, emissive: 0x0a0c10, emissiveIntensity: 0.9 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xff7a2f, roughness: 0.4, metalness: 0.1, emissive: 0xff5200, emissiveIntensity: 1.6 });

  const sole = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.11, 0.27), white);
  sole.position.y = -0.16;
  g.add(sole);

  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.17, 0.24), dark);
  upper.position.set(-0.02, -0.02, 0);
  g.add(upper);

  const heel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.23), dark);
  heel.position.set(-0.20, 0.05, 0);
  g.add(heel);

  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.25), white);
  collar.position.set(-0.20, 0.21, 0);
  g.add(collar);

  // the two-stroke tick, mirrored on both flanks
  for (const z of [0.122, -0.122]) {
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.034, 0.012), accent);
    t1.position.set(-0.13, -0.045, z);
    t1.rotation.z = -0.85;
    g.add(t1);
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.034, 0.012), accent);
    t2.position.set(0.05, 0.01, z);
    t2.rotation.z = 0.42;
    g.add(t2);
  }

  // laces
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.012, 0.17), white);
    l.position.set(-0.07 + i * 0.075, 0.075, 0);
    g.add(l);
  }

  return g;
}

/* ---------------------------------------------------------------- VR goggles
 * Dark visor shell, two cyan lenses, and a strap looping the head. Cyan glow
 * matches the X-ray tint the HUD uses while the power is live.
 */
function buildVR() {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.45, metalness: 0.55, emissive: 0x0b1018, emissiveIntensity: 1.0 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x0a2a33, emissive: 0x36f0ff, emissiveIntensity: 2.0, roughness: 0.15, metalness: 0.3 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x2a3038, roughness: 0.85, metalness: 0.1, emissive: 0x141a22, emissiveIntensity: 0.8 });

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.20, 0.17), shell);
  g.add(visor);

  for (const x of [-0.11, 0.11]) {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.03, 16), lensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(x, 0.005, 0.092);
    g.add(lens);
  }

  // strap wraps the whole rig
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.022, 6, 24), strapMat);
  strap.rotation.x = Math.PI / 2;
  g.add(strap);

  return g;
}

function buildPowerIcon(kind) {
  if (kind === 'speed') return buildSneaker();
  if (kind === 'vision') return buildVR();

  const color = POWER_COLORS[kind];
  const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2, roughness: 0.2, metalness: 0.5 });
  const g = new THREE.Group();
  if (kind === 'amp') {
    for (let i = 0; i < 2; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), m);
      c.position.y = i === 0 ? 0.14 : -0.14;
      c.rotation.z = i === 0 ? 0 : Math.PI;
      g.add(c);
    }
  } else {
    const oct = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), m);
    g.add(oct);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 6, 24), m);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
  }
  return g;
}

export class PickupSystem {
  constructor({ scene, player, bots, audio, effects, hud }) {
    this.scene = scene;
    this.player = player;
    this.bots = bots;
    this.audio = audio;
    this.effects = effects;
    this.hud = hud;

    this.health = [];
    this.powerups = [];
    this.glowTex = glowTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)');
    this.t = 0;
    this.buildHealth();
    this.buildPowers();
  }

  buildHealth() {
    for (const spot of PICKUP_SPOTS) {
      const isHealth = spot.kind === 'health';
      const mesh = new THREE.Group();
      const inner = isHealth ? buildEnergyCan() : buildShieldShape();
      mesh.add(inner);
      const color = isHealth ? HEALTH_COLOR : ARMOR_COLOR;
      const padMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, transparent: true, opacity: 0.5, roughness: 0.3 });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.04, 20), padMat);
      pad.position.y = -0.86;
      mesh.add(pad);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.scale.set(1.7, 1.7, 1);
      mesh.add(sprite);

      mesh.position.set(spot.pos[0], spot.pos[1] + 1.0, spot.pos[2]);
      this.scene.add(mesh);
      this.health.push({
        mesh, inner, pos: new THREE.Vector3(...spot.pos),
        kind: spot.kind, active: true, respawnT: 0, phase: rand(0, TAU), baseY: spot.pos[1] + 1.0,
      });
    }
  }

  buildPowers() {
    for (const spot of POWERUP_SPOTS) {
      const kind = spot.kind;
      const color = POWER_COLORS[kind];
      const mesh = new THREE.Group();
      const icon = buildPowerIcon(kind);
      mesh.add(icon);
      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.72, 0.24, 6),
        new THREE.MeshStandardMaterial({ color: 0x1a2129, roughness: 0.4, metalness: 0.7 }),
      );
      pedestal.position.y = -1.35;
      mesh.add(pedestal);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.18, 3.2, 12, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.y = -0.1;
      mesh.add(beam);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.scale.set(3.2, 3.2, 1);
      mesh.add(sprite);

      mesh.position.set(spot.pos[0], spot.pos[1] + 1.6, spot.pos[2]);
      this.scene.add(mesh);
      this.powerups.push({ mesh, icon, kind, pos: new THREE.Vector3(...spot.pos), active: true, respawnT: 0, phase: rand(0, TAU), baseY: spot.pos[1] + 1.6 });
    }
  }

  /* bots query nearest available health/armor */
  findNearest(pos, radius = 40) {
    let best = null, bestD = radius * radius;
    for (const p of this.health) {
      if (!p.active) continue;
      const d = (p.pos.x - pos.x) ** 2 + (p.pos.z - pos.z) ** 2;
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  update(dt) {
    this.t += dt;
    const player = this.player;
    const eye = player.eyePosition;

    // ---------- health / armor ----------
    for (const p of this.health) {
      if (p.active) {
        p.inner.rotation.y += dt * 2.2;
        p.inner.position.y = Math.sin(this.t * 2.4 + p.phase) * 0.09;
        // pickup player
        if (player.alive) {
          const d = eye.distanceTo(p.mesh.position);
          if (d < 1.5) this._tryPickupHealth(p);
        }
        // bots pick up
        for (const b of this.bots.list) {
          if (b.dead) continue;
          const d = b.chest.distanceTo(p.mesh.position);
          if (d < 1.3 && (b.health < 90 || b.armor < 40)) {
            if (p.kind === 'health') b.health = Math.min(100, b.health + 40);
            else b.armor = Math.min(100, b.armor + 40);
            this._consume(p);
          }
        }
      } else {
        p.respawnT -= dt;
        if (p.respawnT <= 0) { p.active = true; p.mesh.visible = true; p.mesh.scale.setScalar(0.01); }
        else p.mesh.visible = false;
      }
      if (p.active && p.mesh.scale.x < 1) {
        p.mesh.scale.setScalar(Math.min(1, p.mesh.scale.x + dt * 4));
      }
      p.mesh.position.y = p.baseY + Math.sin(this.t * 1.8 + p.phase) * 0.05;
    }

    // ---------- powerups ----------
    for (const p of this.powerups) {
      if (p.active) {
        p.icon.rotation.y += dt * 1.6;
        p.icon.position.y = Math.sin(this.t * 1.6 + p.phase) * 0.12;
        p.mesh.children.forEach((c) => { if (c.isSprite) c.material.opacity = 0.5 + Math.sin(this.t * 3 + p.phase) * 0.2; });
        // fade the glow right out when the camera is inside it, otherwise the
        // additive sprite whites out the whole view
        const near = eye.distanceTo(p.mesh.position);
        const fade = Math.max(0, Math.min(1, (near - 1.2) / 1.6));
        p.mesh.children.forEach((c) => { if (c.isSprite) c.material.opacity *= fade; });
        if (player.alive && eye.distanceTo(p.mesh.position) < 1.7) {
          this._applyPower(p.kind);
          this._consume(p, true);
        }
        for (const b of this.bots.list) {
          if (b.dead) continue;
          if (b.chest.distanceTo(p.mesh.position) < 1.5) {
            if (b.armor < 60) { b.armor = Math.min(100, b.armor + 60); this._consume(p, true); }
          }
        }
      } else {
        p.respawnT -= dt;
        if (p.respawnT <= 0) { p.active = true; p.mesh.visible = true; p.mesh.scale.setScalar(0.01); }
        else p.mesh.visible = false;
      }
      if (p.active && p.mesh.scale.x < 1) p.mesh.scale.setScalar(Math.min(1, p.mesh.scale.x + dt * 3));
      p.mesh.position.y = p.baseY + Math.sin(this.t * 1.4 + p.phase) * 0.08;
    }
  }

  _tryPickupHealth(p) {
    const player = this.player;
    if (p.kind === 'health') {
      if (player.health >= player.maxHealth) return;
      player.heal(35);
      this.hud?.pickup('+35 HEALTH', 'health');
    } else {
      if (player.armor >= player.maxArmor) return;
      player.addArmor(50);
      this.hud?.pickup('+50 ARMOR', 'armor');
    }
    this.audio.pickup(p.kind);
    this.effects.ringPulse(p.mesh.position.clone(), p.kind === 'health' ? HEALTH_COLOR : ARMOR_COLOR);
    this._consume(p);
  }

  _applyPower(kind) {
    const p = this.player;
    p.powers[kind] = POWER_DURATION[kind] ?? 8;
    this.audio.powerup(kind);
    this.effects.ringPulse(this.player.position.clone(), POWER_COLORS[kind]);
    this.hud?.powerup(kind);
  }

  _consume(p, power = false) {
    p.active = false;
    p.mesh.visible = false;
    p.respawnT = power ? 22 : 16;
  }
}
