import * as THREE from 'three'
import { yawRadians } from './modelYaw'

// style_id accepts 40 characters, including this prefix and a catalog UUID.
// Keep URLs out of saved geometry and use the current catalog asset on reload.
export const doorModelStyle = (id: string) => 'glb:' + id
export const doorModelId = (style?: string) => style?.startsWith('glb:') ? style.slice(4) : undefined

/** Centre the seller's leaf after correcting its facing, preserving the cached source. */
export function fitDoorModel(scene: THREE.Object3D, yaw: number | undefined, w: number, h: number, side: 1 | -1) {
  const oriented = new THREE.Group()
  oriented.add(scene.clone(true))
  oriented.rotation.y = yawRadians(yaw)
  const bounds = new THREE.Box3().setFromObject(oriented, true)
  const size = bounds.getSize(new THREE.Vector3())
  if (![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0)) throw new Error('Invalid door bounds')
  oriented.position.copy(bounds.getCenter(new THREE.Vector3())).negate()
  oriented.traverse(o => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true
  })
  const leaf = new THREE.Group()
  leaf.add(oriented)
  leaf.scale.set(side * w / size.x, h / size.y, Math.min(w / size.x, 0.16 / size.z))
  return leaf
}
