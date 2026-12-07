/* DUSK PROTOCOL — health/armor pickups and rotating powerups */
import * as THREE from 'three';
import { PICKUP_SPOTS, POWERUP_SPOTS, colliders } from '../world/arena.js';
import { glowTexture, rand, TAU } from '../core/utils.js';

const HEALTH_COLOR = 0x38e1c6;
const ARMOR_COLOR = 0x45a8ff;
const POWER_COLORS = { amp: 0xff9a3c, haste: 0x38e1c6, shield: 0x45a8ff };

function buildCross() {
  const m = new THREE.MeshStandardMaterial({ color: 0x38e1c6, emissive: 0x18c4ae, emissiveIntensity: 1.8, roughness: 0.3 });
  const g = new THREE.Group();
  const a = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.16), m);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), m);
  g.add(a, b);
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

function buildPowerIcon(kind) {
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
  } else if (kind === 'haste') {
    const t = new THREE.Mesh(new THREE.TorusKnotGeometry(0.2, 0.055, 40, 8), m);
    g.add(t);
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
      const inner = isHealth ? buildCross() : buildShieldShape();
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
    p.powers[kind] = 8;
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
