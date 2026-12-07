/* DUSK PROTOCOL — pooled visual effects: tracers, sparks, decals, explosions, damage numbers */
import * as THREE from 'three';
import { decalTexture, glowTexture, rand, TAU } from '../core/utils.js';

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.tracers = [];
    this.particles = [];
    this.decals = [];
    this.flashes = [];
    this.texts = [];

    // ---------- tracer pool ----------
    this.tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    this.tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd9a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.tracerMatCyan = new THREE.MeshBasicMaterial({
      color: 0x7ff8ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.tracerMatRed = new THREE.MeshBasicMaterial({
      color: 0xff6a4a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });

    // ---------- spark pool ----------
    const sparkGeo = new THREE.PlaneGeometry(0.16, 0.16);
    this.sparkTex = glowTexture('rgba(255,240,200,1)', 'rgba(255,140,40,0)');
    this.sparkMat = new THREE.MeshBasicMaterial({ map: this.sparkTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

    // ---------- decal pool ----------
    this.decalTex = decalTexture();
    this.decalMat = new THREE.MeshBasicMaterial({ map: this.decalTex, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

    // ---------- explosion ring ----------
    this.ringGeo = new THREE.RingGeometry(0.6, 1, 32);

    this.texGlowOrange = glowTexture('rgba(255,170,90,1)', 'rgba(255,90,20,0)');
    this.tmpV = new THREE.Vector3();
  }

  /* smooth glowing bullet trace from a→b */
  tracer(a, b, color = 'orange', dur = 0.09, width = 0.028) {
    const dir = this.tmpV.subVectors(b, a);
    const len = dir.length();
    if (len < 0.01) return;
    const mat = color === 'cyan' ? this.tracerMatCyan : color === 'red' ? this.tracerMatRed : this.tracerMat;
    const mesh = new THREE.Mesh(this.tracerGeo, mat.clone());
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.scale.set(width, len, width);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: dur, max: dur });
  }

  spark(pos, normal, count = 6, color = 0xffb060, spread = 6, speed = 3) {
    for (let i = 0; i < count; i++) {
      const mat = this.sparkMat.clone();
      mat.color.setHex(color);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), mat);
      m.position.copy(pos);
      const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(spread);
      if (normal) v.addScaledVector(normal, rand(1.5, 3));
      v.multiplyScalar(speed * 0.4);
      this.scene.add(m);
      this.particles.push({ mesh: m, vel: v, life: rand(0.18, 0.4), max: 0.4, grav: 9, scale0: rand(0.7, 1.5) });
    }
  }

  blood(pos, dir) {
    for (let i = 0; i < 5; i++) {
      const mat = this.sparkMat.clone();
      mat.color.setHex(0xff3040);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), mat);
      m.position.copy(pos);
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).multiplyScalar(2.2);
      if (dir) v.addScaledVector(dir, rand(0.5, 2));
      this.scene.add(m);
      this.particles.push({ mesh: m, vel: v, life: rand(0.2, 0.45), max: 0.45, grav: 12, scale0: rand(0.7, 1.3) });
    }
  }

  impactDecal(point, normal, scale = 0.32) {
    if (this.decals.length > 70) {
      const old = this.decals.shift();
      this.scene.remove(old.mesh);
      old.mesh.geometry.dispose();
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(scale * 2, scale * 2), this.decalMat.clone());
    m.material.opacity = rand(0.55, 0.9);
    m.position.copy(point).addScaledVector(normal, 0.012);
    m.lookAt(point.clone().add(normal));
    m.rotateZ(Math.random() * TAU);
    this.scene.add(m);
    this.decals.push({ mesh: m, life: 12, max: 12 });
  }

  muzzleFlash(pos, dir) {
    const mat = new THREE.SpriteMaterial({ map: this.texGlowOrange, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffcf8a });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos);
    s.scale.setScalar(0.9);
    this.scene.add(s);
    this.flashes.push({ mesh: s, life: 0.06, max: 0.06 });
  }

  explosion(pos, radius = 4) {
    // fireball flash
    const mat = new THREE.SpriteMaterial({ map: this.texGlowOrange, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffa040 });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos);
    s.scale.setScalar(radius * 1.4);
    this.scene.add(s);
    this.flashes.push({ mesh: s, life: 0.35, max: 0.35, grow: radius * 2.5 });

    // expanding ring on the floor
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.06, pos.z);
    this.scene.add(ring);
    this.flashes.push({ mesh: ring, life: 0.5, max: 0.5, grow: radius * 2.4, isRing: true });

    this.spark(pos, null, 26, 0xff9030, 5, 6);
    this.spark(pos, null, 12, 0xffe0a0, 3, 9);
  }

  damageNumber(pos, amount, crit = false) {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 64;
    const g = canvas.getContext('2d');
    g.font = `900 ${crit ? 46 : 36}px Rajdhani, Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = crit ? 'rgba(255,140,40,.9)' : 'rgba(255,255,255,.6)';
    g.shadowBlur = 14;
    g.fillStyle = crit ? '#ffb060' : '#ffffff';
    g.fillText(String(Math.round(amount)), 64, 34);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos);
    s.scale.set(1.1, 0.55, 1);
    s.renderOrder = 10;
    this.scene.add(s);
    this.texts.push({ mesh: s, life: 0.8, max: 0.8, vy: 1.6 });
  }

  spawnDust(pos) {
    const mat = this.sparkMat.clone();
    mat.color.setHex(0x8a9aae);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(rand(0.2, 0.4), rand(0.2, 0.4)), mat);
    m.material.opacity = 0.25;
    m.position.copy(pos).add(new THREE.Vector3(rand(-0.4, 0.4), 0.06, rand(-0.4, 0.4)));
    m.rotation.x = -Math.PI / 2;
    this.scene.add(m);
    this.particles.push({ mesh: m, vel: new THREE.Vector3(rand(-0.4, 0.4), rand(0.4, 1), rand(-0.4, 0.4)), life: rand(0.6, 1.1), max: 1.1, grav: -4, scale0: 1, fade: true });
  }

  jumpPadBurst(pos) {
    for (let i = 0; i < 14; i++) {
      const mat = this.sparkMat.clone();
      mat.color.setHex(0x2bffd9);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), mat);
      m.position.copy(pos).add(new THREE.Vector3(rand(-0.9, 0.9), 0.1, rand(-0.9, 0.9)));
      this.scene.add(m);
      this.particles.push({ mesh: m, vel: new THREE.Vector3(rand(-2, 2), rand(4, 8), rand(-2, 2)), life: rand(0.35, 0.7), max: 0.7, grav: 12, scale0: 1.2 });
    }
  }

  ringPulse(pos, color = 0x38e1c6) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(this.ringGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(pos).setY(pos.y + 0.05);
    this.scene.add(ring);
    this.flashes.push({ mesh: ring, life: 0.55, max: 0.55, grow: 4, isRing: true });
  }

  update(dt) {
    // tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / t.max) * 0.85;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.scale0 && p.fade) p.mesh.material.opacity = Math.max(0, p.life / p.max) * 0.3;
      else p.mesh.material.opacity = Math.max(0, p.life / p.max);
      p.vel.y -= p.grav * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.geometry?.type === 'PlaneGeometry' && !p.fade) p.mesh.quaternion.copy(p.mesh.quaternion); // sprite-like billboards not needed
      else p.mesh.lookAt(this.cameraPos || p.mesh.position);
      if (p.mesh.position.y < 0.02) { p.mesh.position.y = 0.02; p.vel.y *= -0.35; p.vel.x *= 0.8; p.vel.z *= 0.8; }
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }
    // decals
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life < 2) d.mesh.material.opacity = Math.max(0, d.life / 2) * 0.8;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        d.mesh.material.dispose();
        this.decals.splice(i, 1);
      }
    }
    // flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      const k = Math.max(0, f.life / f.max);
      if (f.grow) {
        const s = (1 - k) * f.grow + (f.isRing ? 1 : 0.4);
        if (f.isRing) f.mesh.scale.setScalar(s);
        else f.mesh.scale.setScalar(s);
        f.mesh.material.opacity = k * (f.isRing ? 0.8 : 0.9);
      } else {
        f.mesh.material.opacity = k;
      }
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.mesh.material.map?.dispose?.();
        f.mesh.material.dispose();
        f.mesh.geometry?.dispose?.();
        this.flashes.splice(i, 1);
      }
    }
    // floating damage texts
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      const k = Math.max(0, t.life / t.max);
      t.mesh.position.y += t.vy * dt;
      t.mesh.material.opacity = k;
      t.mesh.scale.multiplyScalar(1 + dt * 0.9);
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.material.map?.dispose?.();
        t.mesh.material.dispose();
        this.texts.splice(i, 1);
      }
    }
  }

  clear() {
    const all = [...this.tracers, ...this.particles, ...this.decals, ...this.flashes, ...this.texts];
    for (const o of all) {
      this.scene.remove(o.mesh);
      o.mesh.material?.map?.dispose?.();
      o.mesh.material?.dispose?.();
      o.mesh.geometry?.dispose?.();
    }
    this.tracers = []; this.particles = []; this.decals = []; this.flashes = []; this.texts = [];
  }
}
