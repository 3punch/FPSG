/* DUSK PROTOCOL — mechanical first-person hands and team-colored sleeves.
 * The dark segmented plates, exposed knuckles and glowing team strips mirror
 * the enemy robots instead of using human skin or organic hands. */
import * as THREE from 'three';
import { TEAM_COLORS, normalizeTeam } from '../core/teams.js';

const UP = new THREE.Vector3(0, 1, 0);

function viewMaterial(color, roughness = 0.55, metalness = 0.08, emissive = 0x000000, emissiveIntensity = 0.6) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity: emissive === 0x000000 ? 0 : emissiveIntensity,
  });
}

function limb(start, end, radius, material) {
  const delta = end.clone().sub(start);
  const length = Math.max(0.001, delta.length());
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.08, length, 8), material);
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, delta.normalize());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

function plate(group, material, size, position, rotation = [0, 0, 0]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  group.add(mesh);
  return mesh;
}

function addRobotHand(group, anchor, side, materials) {
  const hand = new THREE.Group();
  hand.name = side > 0 ? 'right mechanical hand' : 'left mechanical hand';
  hand.position.copy(anchor);
  hand.rotation.z = side * 0.12;

  // A armoured palm with a raised steel back plate and a dark grip-side shell.
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.047, 12, 8), materials.dark);
  palm.scale.set(0.92, 0.78, 1.12);
  palm.position.z = 0.012;
  hand.add(palm);
  plate(hand, materials.steel, [0.070, 0.014, 0.072], [0, 0.034, 0.014], [0.08, 0, 0]);
  plate(hand, materials.team, [0.052, 0.008, 0.012], [0, 0.043, 0.032]);

  // Four articulated fingers: dark phalanges, metal joints and small team
  // lights make the silhouette read as a robot hand at first-person scale.
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.017;
    const finger = new THREE.Group();
    finger.position.set(x, 0.026, -0.016);
    finger.rotation.x = Math.PI / 2 - 0.22;
    const proximal = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.030, 3, 6), materials.metal);
    proximal.position.z = -0.014;
    finger.add(proximal);
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.014), materials.steel);
    knuckle.position.set(0, 0.009, 0.006);
    finger.add(knuckle);
    const distal = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.022, 3, 6), materials.dark);
    distal.position.z = -0.047;
    distal.rotation.x = -0.18;
    finger.add(distal);
    if (i === 1 || i === 2) {
      const light = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.005, 0.018), materials.teamGlow);
      light.position.set(0, 0.011, -0.020);
      finger.add(light);
    }
    hand.add(finger);
  }

  // Two-segment thumb with an exposed pivot, kept on the inner side of each
  // hand so it does not become a skin-like blob around the grip.
  const thumb = new THREE.Group();
  thumb.position.set(side * -0.043, -0.006, 0.006);
  thumb.rotation.z = side * 0.35;
  const thumbBase = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.026, 3, 6), materials.metal);
  thumbBase.rotation.x = Math.PI / 2;
  thumbBase.position.z = -0.012;
  thumb.add(thumbBase);
  const thumbTip = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.020, 3, 6), materials.dark);
  thumbTip.rotation.x = Math.PI / 2 - 0.35;
  thumbTip.position.set(side * -0.006, -0.008, -0.038);
  thumb.add(thumbTip);
  const thumbJoint = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.014, 0.014), materials.steel);
  thumbJoint.position.set(0, 0.002, -0.026);
  thumb.add(thumbJoint);
  hand.add(thumb);

  hand.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = false;
    object.receiveShadow = false;
    object.frustumCulled = false;
    // Dedicated metal hand materials use the overlay. Team materials are
    // shared with the cuffs, so leave those depth-tested to avoid artifacts.
    const isTeamMaterial = object.material === materials.team || object.material === materials.teamGlow;
    if (!isTeamMaterial) {
      object.material.depthTest = false;
      object.material.depthWrite = false;
    }
    object.renderOrder = 10;
  });
  group.add(hand);
}

function addRobotArm(group, anchor, side, materials) {
  // Only a short wrist is needed in first person. Long forearms close to the
  // near plane obscure the weapon and read as poles rather than hands.
  const start = anchor.clone().add(new THREE.Vector3(side * 0.045, -0.10, 0.08));
  const end = anchor.clone().add(new THREE.Vector3(0, -0.018, 0.018));
  group.add(limb(start, end, 0.024, materials.armDark));
  const cuffStart = start.clone().lerp(end, 0.12);
  const cuffEnd = start.clone().lerp(end, 0.52);
  group.add(limb(cuffStart, cuffEnd, 0.030, materials.team));
  // Keep the arm's wrist ring depth-tested; it must not inherit the hand
  // overlay flags from the steel material used by the articulated plates.
  const wristRing = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.005, 6, 16), materials.steel.clone());
  wristRing.position.copy(end).add(new THREE.Vector3(0, -0.006, 0));
  wristRing.rotation.x = Math.PI / 2;
  group.add(wristRing);
  const cuffLight = limb(
    cuffStart.clone().lerp(cuffEnd, 0.18),
    cuffStart.clone().lerp(cuffEnd, 0.82),
    0.032,
    materials.teamGlow,
  );
  cuffLight.scale.set(0.42, 1, 0.42);
  group.add(cuffLight);

  addRobotHand(group, anchor, side, materials);
}

/**
 * Anchors are in the weapon's local space. Keeping the hands as children of
 * each viewmodel makes them follow recoil, ADS, reload and weapon switching.
 */
export const VIEW_MODEL_HAND_ANCHORS = Object.freeze({
  rifle: { right: [0.055, -0.10, 0.15], left: [-0.055, -0.035, -0.27] },
  shotgun: { right: [0.065, -0.11, 0.10], left: [-0.065, -0.055, -0.26] },
  railgun: { right: [0.060, -0.12, 0.12], left: [-0.060, -0.045, -0.25] },
});

export function buildViewmodelHands(weaponId, team) {
  const normalized = normalizeTeam(team);
  const anchors = VIEW_MODEL_HAND_ANCHORS[weaponId] || VIEW_MODEL_HAND_ANCHORS.rifle;
  const teamColor = TEAM_COLORS[normalized];
  const teamMaterial = viewMaterial(teamColor, 0.42, 0.38, new THREE.Color(teamColor).multiplyScalar(0.22).getHex());
  const teamGlowMaterial = viewMaterial(teamColor, 0.24, 0.28, teamColor, 1.15);
  teamGlowMaterial.userData.teamGlow = true;

  // Each hand gets its own materials because the viewmodel overlay disables
  // depth writes; arms and weapon surfaces retain ordinary depth testing.
  const materials = {
    dark: viewMaterial(0x111820, 0.34, 0.78, 0x071018, 0.35),
    metal: viewMaterial(0x52616e, 0.28, 0.88, 0x101a22, 0.35),
    steel: viewMaterial(0x9aaab5, 0.22, 0.92, 0x17232c, 0.35),
    armDark: viewMaterial(0x1b2630, 0.42, 0.72, 0x081018, 0.35),
    team: teamMaterial,
    teamGlow: teamGlowMaterial,
  };
  const group = new THREE.Group();
  group.name = `${normalized.toUpperCase()} robot hands`;

  const rightAnchor = new THREE.Vector3(...anchors.right);
  const leftAnchor = new THREE.Vector3(...anchors.left);
  // Clone the overlay materials for the two hands so depth flags cannot leak
  // into the arm materials or between the left and right hand.
  const rightMaterials = { ...materials };
  const leftMaterials = { ...materials };
  for (const key of ['dark', 'metal', 'steel']) {
    rightMaterials[key] = materials[key].clone();
    leftMaterials[key] = materials[key].clone();
  }
  addRobotArm(group, rightAnchor, 1, rightMaterials);
  addRobotArm(group, leftAnchor, -1, leftMaterials);

  group.userData.teamMaterials = [teamMaterial, teamGlowMaterial];
  group.userData.robot = true;
  return group;
}

export function setViewmodelHandsTeam(group, team) {
  const normalized = normalizeTeam(team);
  const color = new THREE.Color(TEAM_COLORS[normalized]);
  for (const material of group.userData.teamMaterials || []) {
    material.color.copy(color);
    material.emissive.copy(color).multiplyScalar(material.userData.teamGlow ? 1 : 0.22);
    material.needsUpdate = true;
  }
  group.name = `${normalized.toUpperCase()} robot hands`;
}
