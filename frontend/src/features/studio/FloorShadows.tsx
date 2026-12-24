import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { InstancedMesh, Matrix4, type Object3D } from 'three'

// Local to the furniture group. Follow live transformations too, before the
// pointer is lifted and the new pose has made it into the room store.
export function contactMatrix(out: Matrix4, item: Object3D) {
  const contact = item.userData.floorContact
  if (!contact || !item.visible || Math.abs(item.position.y) > 0.005) return false
  const pivot = item.children.find(child => child.userData.contactPivot)
  if (!pivot?.visible) return false
  const scale = pivot.scale.x
  const w = contact.width * scale
  const d = contact.depth * scale
  if (!(w > 0 && d > 0 && Number.isFinite(w + d))) return false
  const c = Math.cos(pivot.rotation.y), s = Math.sin(pivot.rotation.y)
  const shift = contact.shift * scale
  const pad = Math.min(0.32, Math.min(w, d) * 0.5)
  out.set(
    c * (w + pad), -s * (d + pad), 0, item.position.x + s * shift,
    0, 0, 1, 0.004,
    -s * (w + pad), -c * (d + pad), 0, item.position.z + c * shift,
    0, 0, 0, 1,
  )
  return true
}

// One transparent draw, no depth camera or blur targets on the low-cost path.
export function FloorShadows({ capacity }: { capacity: number }) {
  const mesh = useRef<InstancedMesh>(null)
  const matrix = useMemo(() => new Matrix4(), [])
  useFrame(() => {
    const layer = mesh.current
    if (!layer?.parent) return
    let count = 0
    for (const item of layer.parent.children) {
      if (count < capacity && contactMatrix(matrix, item)) layer.setMatrixAt(count++, matrix)
    }
    layer.count = count
    layer.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, capacity]} frustumCulled={false} raycast={() => {}}>
      <planeGeometry />
      <shaderMaterial transparent depthWrite={false} toneMapped={false}
        vertexShader={`
          varying vec2 point;
          void main() {
            point = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
          }
        `}
        fragmentShader={`
          varying vec2 point;
          void main() {
            vec2 edge = point * point;
            float fade = 1.0 - smoothstep(0.04, 1.0, dot(edge, edge));
            gl_FragColor = vec4(0.018, 0.012, 0.008, 0.30 * fade);
          }
        `}
      />
    </instancedMesh>
  )
}
