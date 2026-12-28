/* DUSK PROTOCOL — first-person hands and team-colored sleeves. */
import * as THREE from 'three';
import { TEAM_COLORS, normalizeTeam } from '../core/teams.js';

const UP = new THREE.Vector3(0, 1, 0);
const SKIN_COLOR = 0xc98f70;

function viewMaterial(color, roughness = 0.55, metalness = 0.08, emissive = 0x000000) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity: emissive === 0x000000 ? 0 : 0.60,
  });
}

function limb(start, end, radius, material) {
  const delta = end.clone().sub(start);
  const length = Math.max(0.001, delta.length());
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.08, length, 10), material);
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, delta.normalize());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

function addHand(group, anchor, side, skinMaterial) {
  const hand = new THREE.Group();
  hand.position.copy(anchor);
  hand.rotation.z = side * 0.12;

  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), skinMaterial);
  palm.scale.set(0.90, 0.75, 1.10);
  palm.position.z = 0.012;
  hand.add(palm);

  // Rounded fingers wrap around the grip; the skin fingers, thumb and wrist
  // make the hand readable instead of looking like a rectangular block.
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.045, 3, 6), skinMaterial);
    finger.position.set((i - 1.5) * 0.016, 0.025, -0.014);
    finger.rotation.x = Math.PI / 2 - 0.22;
    hand.add(finger);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.035, 3, 6), skinMaterial);
  thumb.position.set(side * -0.045, -0.006, 0.005);
  thumb.rotation.z = side * 0.35;
  hand.add(thumb);

  hand.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = false;
    object.receiveShadow = false;
    object.frustumCulled = false;
    // The hands are a viewmodel overlay: fingers must not disappear inside
    // the low-poly grip when the two shapes intersect.
    object.material.depthTest = false;
    object.material.depthWrite = false;
    object.renderOrder = 10;
  });
  group.add(hand);
}

function addArm(group, anchor, side, teamMaterial, skinMaterial, handSkinMaterial) {
  // Only a short wrist is needed in first person. Long forearms close to the
  // near plane obscure the weapon and read as poles rather than hands.
  const start = anchor.clone().add(new THREE.Vector3(side * 0.045, -0.10, 0.08));
  const end = anchor.clone().add(new THREE.Vector3(0, -0.018, 0.018));
  const wrist = limb(start, end, 0.022, skinMaterial);
  group.add(wrist);
  const cuffStart = start.clone().lerp(end, 0.12);
  const cuffEnd = start.clone().lerp(end, 0.52);
  group.add(limb(cuffStart, cuffEnd, 0.027, teamMaterial));

  addHand(group, anchor, side, handSkinMaterial);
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
  const teamMaterial = viewMaterial(teamColor, 0.48, 0.12, new THREE.Color(teamColor).multiplyScalar(0.22).getHex());
  const skinMaterial = viewMaterial(SKIN_COLOR, 0.72, 0.02, 0x24140e);
  // Separate hand material keeps the overlay depth flags off the wrists.
  const handSkinMaterial = viewMaterial(SKIN_COLOR, 0.72, 0.02, 0x24140e);
  const group = new THREE.Group();
  group.name = `${normalized.toUpperCase()} first-person hands`;

  const rightAnchor = new THREE.Vector3(...anchors.right);
  const leftAnchor = new THREE.Vector3(...anchors.left);
  addArm(group, rightAnchor, 1, teamMaterial, skinMaterial, handSkinMaterial);
  addArm(group, leftAnchor, -1, teamMaterial, skinMaterial, handSkinMaterial);

  group.userData.teamMaterials = [teamMaterial];
  group.userData.skinMaterials = [skinMaterial, handSkinMaterial];
  return group;
}

export function setViewmodelHandsTeam(group, team) {
  const normalized = normalizeTeam(team);
  const color = new THREE.Color(TEAM_COLORS[normalized]);
  for (const material of group.userData.teamMaterials || []) {
    material.color.copy(color);
    material.emissive.copy(color).multiplyScalar(0.22);
    material.needsUpdate = true;
  }
  group.name = `${normalized.toUpperCase()} first-person hands`;
}
