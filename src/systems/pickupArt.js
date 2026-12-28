/* DUSK PROTOCOL — pickup art facade.
 * Reference products and the credited sneaker use restored pickup art. The
 * existing SPECTRA visor remains separate so restoring those references does
 * not change the vision power-up's appearance.
 */
import * as THREE from 'three';
import { POWER_COLORS } from './pickupConfig.js';
import { buildHealthItem as buildReferenceHealthItem, buildSneaker as buildReferenceSneaker } from './referencePickupArt.js';
import { buildVR } from './spectraArt.js';
import { buildArmorItem, buildAmpItem, buildShieldItem } from './powerupArt.js';

export function buildHealthItem(kind) {
  if (kind === 'armor') return buildArmorItem();
  return buildReferenceHealthItem(kind);
}

export function buildPowerIcon(kind) {
  if (kind === 'saqe') return buildReferenceHealthItem(kind);
  if (kind === 'speed') return buildReferenceSneaker();
  if (kind === 'vision') return buildVR();
  if (kind === 'amp') return buildAmpItem();
  if (kind === 'shield') return buildShieldItem();

  const color = POWER_COLORS[kind] ?? 0xff9a3c;
  const m = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.25,
    roughness: 0.22,
    metalness: 0.52,
  });
  const g = new THREE.Group();
  const oct = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), m);
  g.add(oct);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 8, 32), m);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  return g;
}
