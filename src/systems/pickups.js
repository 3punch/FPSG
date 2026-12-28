/* DUSK PROTOCOL — health/armor pickups and rotating powerups.
 * Gameplay values live in pickupConfig.js; the hero models and procedural
 * surfaces live in pickupArt.js. Keeping those concerns separate makes the
 * pickup system easy to tune without rebuilding art.
 */
import * as THREE from 'three';
import { PICKUP_SPOTS, POWERUP_SPOTS } from '../world/arena.js';
import { glowTexture, rand, TAU } from '../core/utils.js';
import { buildHealthItem, buildPowerIcon } from './pickupArt.js';
import {
  ARMOR_ITEM,
  HEALTH_ITEMS,
  ITEM_EFFECT_DURATION,
  POWER_COLORS,
  POWER_DURATION,
  POWER_RESPAWN,
  pickupColor,
} from './pickupConfig.js';

const TIMED_ITEM_KINDS = new Set(['saqe', 'titap']);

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
    this.pedestalMat = new THREE.MeshStandardMaterial({ color: 0x1a2129, roughness: 0.38, metalness: 0.72 });
    this.t = 0;
    this.buildHealth();
    this.buildPowers();
  }

  buildHealth() {
    for (const spot of PICKUP_SPOTS) {
      const mesh = new THREE.Group();
      const inner = buildHealthItem(spot.kind);
      mesh.add(inner);
      const color = pickupColor(spot.kind);
      const padMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.42,
        roughness: 0.30,
      });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.04, 24), padMat);
      pad.position.y = -0.86;
      mesh.add(pad);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.48, 0.012, 6, 36),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.825;
      mesh.add(ring);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTex,
        color,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      sprite.scale.set(TIMED_ITEM_KINDS.has(spot.kind) ? 2.5 : 1.9, TIMED_ITEM_KINDS.has(spot.kind) ? 2.5 : 1.9, 1);
      mesh.add(sprite);
      if (TIMED_ITEM_KINDS.has(spot.kind)) {
        // A taller, coloured beacon makes the two timed snack effects easy to
        // distinguish from the ordinary health can at pickup distance.
        const beacon = new THREE.Mesh(
          new THREE.CylinderGeometry(0.34, 0.16, 2.5, 16, 1, true),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        mesh.add(beacon);
      }

      mesh.position.set(spot.pos[0], spot.pos[1] + 1.0, spot.pos[2]);
      this.scene.add(mesh);
      this.health.push({
        mesh,
        inner,
        pos: new THREE.Vector3(...spot.pos),
        kind: spot.kind,
        active: true,
        respawnT: 0,
        phase: rand(0, TAU),
        baseY: spot.pos[1] + 1.0,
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
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.72, 0.24, 6), this.pedestalMat);
      pedestal.position.y = -1.35;
      mesh.add(pedestal);
      const pedestalRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.53, 0.018, 6, 30),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      pedestalRing.rotation.x = Math.PI / 2;
      pedestalRing.position.y = -1.21;
      mesh.add(pedestalRing);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.18, 3.2, 12, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.y = -0.1;
      mesh.add(beam);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTex,
        color,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      sprite.scale.set(3.2, 3.2, 1);
      mesh.add(sprite);

      mesh.position.set(spot.pos[0], spot.pos[1] + 1.6, spot.pos[2]);
      this.scene.add(mesh);
      this.powerups.push({
        mesh,
        icon,
        kind,
        pos: new THREE.Vector3(...spot.pos),
        active: true,
        respawnT: 0,
        phase: rand(0, TAU),
        baseY: spot.pos[1] + 1.6,
      });
    }
  }

  /** Apply the authoritative online pickup visibility without running local AI. */
  setOnlineState(inactiveIds = null) {
    const inactive = inactiveIds ? new Set(inactiveIds) : null;
    this.health.forEach((pickup, index) => {
      pickup.active = inactive ? !inactive.has(`item-${index}`) : true;
      pickup.mesh.visible = pickup.active;
      if (!inactive) pickup.respawnT = 0;
    });
    this.powerups.forEach((pickup, index) => {
      pickup.active = inactive ? !inactive.has(`power-${index}`) : true;
      pickup.mesh.visible = pickup.active;
      if (!inactive) pickup.respawnT = 0;
    });
  }

  /* bots query nearest available health/armor */
  findNearest(pos, radius = 40) {
    let best = null;
    let bestD = radius * radius;
    for (const p of this.health) {
      if (!p.active || TIMED_ITEM_KINDS.has(p.kind)) continue;
      const d = (p.pos.x - pos.x) ** 2 + (p.pos.z - pos.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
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
          if (b.dead || TIMED_ITEM_KINDS.has(p.kind)) continue;
          const d = b.chest.distanceTo(p.mesh.position);
          if (d < 1.3 && (b.health < 90 || b.armor < 40)) {
            if (p.kind === 'armor') b.armor = Math.min(100, b.armor + ARMOR_ITEM.botAmount);
            else {
              const item = HEALTH_ITEMS[p.kind] ?? HEALTH_ITEMS.health;
              b.health = Math.min(100, b.health + item.botHeal);
            }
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
    if (TIMED_ITEM_KINDS.has(p.kind)) {
      // These items must be collectible even at full health: their value is
      // the timed effect, not a heal.
      this._applyPower(p.kind);
      this._consume(p);
      return;
    }
    if (p.kind === 'armor') {
      if (player.armor >= player.maxArmor) return;
      player.addArmor(ARMOR_ITEM.amount);
      this.hud?.pickup(ARMOR_ITEM.label, 'armor');
      this.audio.pickup('armor');
      this.effects.ringPulse(p.mesh.position.clone(), ARMOR_ITEM.color);
    } else {
      const item = HEALTH_ITEMS[p.kind] ?? HEALTH_ITEMS.health;
      if (player.health >= player.maxHealth) return;
      // heal() clamps to maxHealth, so Infinity is a full health refill.
      player.heal(item.heal);
      this.hud?.pickup(item.label, p.kind);
      this.audio.pickup(p.kind);
      this.effects.ringPulse(p.mesh.position.clone(), item.color);
    }
    this._consume(p);
  }

  _applyPower(kind) {
    const p = this.player;
    p.powers[kind] = POWER_DURATION[kind] ?? ITEM_EFFECT_DURATION;
    this.audio.powerup(kind);
    this.effects.ringPulse(this.player.position.clone(), POWER_COLORS[kind] ?? 0xffd27a);
    this.hud?.powerup(kind);
  }

  _consume(p, power = false) {
    p.active = false;
    p.mesh.visible = false;
    p.respawnT = power
      ? POWER_RESPAWN
      : p.kind === 'armor'
        ? ARMOR_ITEM.respawn
        : HEALTH_ITEMS[p.kind]?.respawn ?? 16;
  }
}
