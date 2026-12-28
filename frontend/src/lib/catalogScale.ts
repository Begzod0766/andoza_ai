import * as THREE from 'three'
import { extractSceneInfo } from './modelConverter'
import { turnedSize, type ModelYaw } from './modelYaw'

/** Catalog dimensions are in metres after yaw. Use one uniform factor only when
 * two dimensions agree, so a stale footprint cannot distort a replacement GLB. */
export function catalogScale(scene: THREE.Object3D, entry: {
  sizeM: { w: number; d: number; h: number }; modelYaw?: ModelYaw
}, bounds?: THREE.Box3): number {
  const box = bounds ?? new THREE.Box3().setFromObject(scene, true)
  const raw = box.getSize(new THREE.Vector3())
  const { w, d } = turnedSize({ w: raw.x, d: raw.z }, entry.modelYaw ?? 0)
  const target = entry.sizeM
  const ratios = [target.w / w, target.d / d, target.h / raw.y]
    .filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
  if (ratios.length >= 2 && ratios[ratios.length - 1] <= ratios[0] * 1.1) {
    const factor = ratios.length === 3 ? ratios[1] : (ratios[0] + ratios[1]) / 2
    if (Math.max(w, d, raw.y) * factor <= 4) return factor
  }
  return extractSceneInfo(scene, box).scale
}

type SizedEntry = {
  sizeM: { w: number; d: number; h: number }
  modelYaw?: ModelYaw
  exactSize?: boolean
}

/** New seller measurements are in room axes. Convert back to the file axes before
 * yaw. Older rows with placeholder sizes still use the conservative catalogScale. */
export function sellerAxes(scene: THREE.Object3D, entry?: SizedEntry): THREE.Vector3 | null {
  if (!entry?.exactSize) return null
  const raw = new THREE.Box3().setFromObject(scene, true).getSize(new THREE.Vector3())
  const target = turnedSize(entry.sizeM, entry.modelYaw ?? 0)
  const factors = new THREE.Vector3(target.w / raw.x, entry.sizeM.h / raw.y, target.d / raw.z)
  return factors.toArray().every(n => Number.isFinite(n) && n > 0) ? factors : null
}
