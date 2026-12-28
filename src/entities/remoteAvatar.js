/* Rendered remote player avatar. It intentionally exposes the small bot-like
 * interface used by nameplates/minimap, but has no AI or local damage logic. */
import * as THREE from 'three';

const TEAM = {
  blue: { body: 0x2f6ea8, trim: 0x45a8ff, visor: 0x7fdcff, dark: 0x18222e },
  red: { body: 0x8c2530, trim: 0xff4b5c, visor: 0xffa0a8, dark: 0x241418 },
};

function material(color, emissive = 0x000000, intensity = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.5, emissive, emissiveIntensity: intensity });
}

function box(parent, size, position, mat) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
  mesh.position.set(...position);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeLabel(name, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, 256, 64);
  context.font = '600 28px Rajdhani, monospace';
  context.textAlign = 'center';
  context.fillStyle = 'rgba(4,8,12,.72)';
  context.fillRect(18, 8, 220, 42);
  context.fillStyle = color;
  context.fillText(name.slice(0, 12), 128, 39);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(2.5, 0.625, 1);
  sprite.position.y = 2.35;
  return sprite;
}

export class RemoteAvatar {
  constructor({ id, name, team = 'blue', scene }) {
    this.id = id;
    this.name = name;
    this.team = team;
    this.scene = scene;
    this.alive = true;
    this.health = 100;
    this.armor = 0;
    this.kills = 0;
    this.deaths = 0;
    this.streak = 0;
    this.group = new THREE.Group();
    this.group.name = `remote-${id}`;
    this.position = this.group.position;
    this.targetPosition = new THREE.Vector3();
    this.targetYaw = 0;
    this.walkPhase = 0;
    this.initialized = false;
    this.build();
    scene.add(this.group);
  }

  get dead() { return !this.alive; }

  build() {
    const colors = TEAM[this.team] || TEAM.blue;
    this.materials = {
      body: material(colors.body), dark: material(colors.dark),
      trim: material(colors.trim, colors.trim, 1.2), visor: material(colors.visor, colors.visor, 1.8),
    };
    const body = new THREE.Group();
    this.group.add(body);
    this.body = body;
    box(body, [0.62, 0.68, 0.38], [0, 1.08, 0], this.materials.body);
    box(body, [0.48, 0.24, 0.1], [0, 1.22, 0.22], this.materials.dark);
    box(body, [0.4, 0.045, 0.03], [0, 1.08, 0.25], this.materials.trim);
    box(body, [0.28, 0.28, 0.28], [0, 1.68, 0], this.materials.dark);
    box(body, [0.23, 0.07, 0.06], [0, 1.7, 0.16], this.materials.visor);
    this.legs = [];
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.17, 0.78, 0);
      body.add(leg);
      box(leg, [0.2, 0.72, 0.22], [0, -0.36, 0], this.materials.body);
      box(leg, [0.23, 0.18, 0.32], [0, -0.76, 0.06], this.materials.dark);
      this.legs.push(leg);
    }
    this.arms = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.4, 1.35, 0);
      body.add(arm);
      box(arm, [0.16, 0.52, 0.16], [0, -0.25, 0], this.materials.body);
      box(arm, [0.15, 0.15, 0.15], [0, -0.53, 0], this.materials.trim);
      this.arms.push(arm);
    }
    const gun = new THREE.Group();
    gun.position.set(0.28, 1.12, -0.38);
    body.add(gun);
    box(gun, [0.1, 0.12, 0.65], [0, 0, 0], this.materials.dark);
    box(gun, [0.04, 0.04, 0.35], [0, 0.02, -0.46], this.materials.trim);
    this.label = makeLabel(this.name, this.team === 'red' ? '#ff8b98' : '#7fdcff');
    this.group.add(this.label);
  }

  update(snapshot, dt) {
    this.name = snapshot.name;
    this.team = snapshot.team;
    this.health = snapshot.health;
    this.armor = snapshot.armor;
    this.alive = snapshot.alive;
    this.kills = snapshot.kills || 0;
    this.deaths = snapshot.deaths || 0;
    this.streak = snapshot.streak || 0;
    this.targetPosition.set(snapshot.x, snapshot.y, snapshot.z);
    this.targetYaw = snapshot.yaw || 0;
    if (!this.initialized) {
      this.position.copy(this.targetPosition);
      this.group.rotation.y = this.targetYaw;
      this.initialized = true;
    } else {
      const blend = 1 - Math.exp(-18 * Math.max(0, dt));
      this.position.lerp(this.targetPosition, blend);
      let delta = (this.targetYaw - this.group.rotation.y + Math.PI) % (Math.PI * 2) - Math.PI;
      if (delta < -Math.PI) delta += Math.PI * 2;
      this.group.rotation.y += delta * blend;
    }
    this.group.visible = this.alive;
    this.label.visible = this.alive;
    const speed = Math.hypot(snapshot.vx || 0, snapshot.vz || 0);
    this.walkPhase += dt * (3 + speed * 1.2);
    const swing = Math.min(0.55, speed * 0.055) * Math.sin(this.walkPhase);
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    this.arms[0].rotation.x = -swing * 0.5;
    this.arms[1].rotation.x = swing * 0.5;
  }

  // Defensive compatibility methods: online damage is never applied by the
  // client-side WeaponSystem, even if an old call site reaches this avatar.
  rayHit() { return null; }
  takeDamage() { return false; }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((object) => {
      object.geometry?.dispose();
      if (object.material) {
        object.material.map?.dispose();
        object.material.dispose();
      }
    });
  }
}
