import { useEffect, useMemo, useRef } from 'react'
import type { RoomBounds } from '@/lib/furnitureBounds'
import { useFrame } from '@react-three/fiber'
import { DataTexture, InstancedMesh, LinearFilter, Matrix4, RedFormat, Vector2, type Object3D } from 'three'

// PatternFloor sits at -4 mm and is 10 mm thick. Allow 2 mm above its
// finished surface so depth testing keeps the shadow visible on planks too.
const SHADOW_HEIGHT = 0.008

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
    0, 0, 1, SHADOW_HEIGHT,
    -s * (w + pad), -c * (d + pad), 0, item.position.z + c * shift,
    0, 0, 0, 1,
  )
  return true
}

// Orbiting the camera shouldn't re-upload every stationary footprint. Compare
// at the precision of the GPU buffer, including live drag and rotation.
export function syncContacts(layer: InstancedMesh, matrix: Matrix4) {
  if (!layer.parent) return
  const buffer = layer.instanceMatrix
  let count = 0, dirty = false
  for (const item of layer.parent.children) {
    if (count === buffer.count) break
    if (!contactMatrix(matrix, item)) continue
    for (let i = 0; i < 16; i++) {
      if (buffer.array[16 * count + i] === Math.fround(matrix.elements[i])) continue
      layer.setMatrixAt(count, matrix)
      dirty = true
      break
    }
    count++
  }
  layer.count = count
  if (dirty) buffer.needsUpdate = true
}

// Rasterise once per outline. The top row of the plan corresponds to negative
// world Z (v = 0 for DataTexture). Rectangles need no texture or extra fetch.
export function shadowMask({ outline, W, D }: RoomBounds) {
  if (!outline || outline.length < 3 || !(W > 0 && D > 0)) return null
  const cols = Math.min(512, Math.ceil(W / 15))
  const rows = Math.min(512, Math.ceil(D / 15))
  const data = new Uint8Array(cols * rows)
  for (let y = 0; y < rows; y++) {
    const z = D * (y + 0.5) / rows
    const cuts: number[] = []
    for (let i = 0; i < outline.length; i++) {
      const [x1, z1] = outline[i], [x2, z2] = outline[(i + 1) % outline.length]
      if ((z1 > z) === (z2 > z)) continue
      const x = x1 + (x2 - x1) * (z - z1) / (z2 - z1)
      cuts.push(Math.min(cols, Math.max(0, x * cols / W)))
    }
    cuts.sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i += 2) {
      data.fill(255, y * cols + Math.ceil(cuts[i - 1]), y * cols + Math.floor(cuts[i]))
    }
  }
  const mask = new DataTexture(data, cols, rows, RedFormat)
  mask.minFilter = mask.magFilter = LinearFilter
  mask.needsUpdate = true
  return mask
}

// One transparent draw, no depth camera or blur targets on the low-cost path.
// Use metres for feathering so the short and long edges of a sofa look alike.
export function FloorShadows({ capacity, bounds }: { capacity: number; bounds: RoomBounds }) {
  const mesh = useRef<InstancedMesh>(null)
  const matrix = useMemo(() => new Matrix4(), [])
  const mask = useMemo(() => shadowMask(bounds), [bounds])
  useEffect(() => () => { mask?.dispose() }, [mask])
  const uniforms = useMemo(() => ({
    roomHalf: { value: new Vector2(bounds.W / 2000, bounds.D / 2000) },
    roomMask: { value: mask },
  }), [bounds.W, bounds.D, mask])
  useFrame(() => {
    if (mesh.current) syncContacts(mesh.current, matrix)
  })
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, capacity]} frustumCulled={false} raycast={() => {}}>
      <planeGeometry />
      <shaderMaterial key={mask ? 'outline' : 'rect'} uniforms={uniforms} transparent depthWrite={false} toneMapped={false}
        vertexShader={`
          varying vec2 point, halfCore, roomPoint;
          void main() {
            vec2 extent = 0.5 * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
            // Recover half the padding added in contactMatrix, in metres.
            float feather = min(0.16, min(extent.x, extent.y) / 3.0);
            point = (uv * 2.0 - 1.0) * extent / feather;
            halfCore = extent / feather - 1.7;
            vec4 localPos = instanceMatrix * vec4(position, 1.0);
            roomPoint = localPos.xz;
            gl_Position = projectionMatrix * modelViewMatrix * localPos;
          }
        `}
        fragmentShader={`
          uniform vec2 roomHalf;
          ${mask ? 'uniform sampler2D roomMask;' : ''}
          varying vec2 point, halfCore, roomPoint;
          void main() {
            vec2 q = abs(point) - halfCore;
            float distanceToEdge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.7;
            float fade = 1.0 - smoothstep(-1.55, 1.0, distanceToEdge);
            vec2 inset = roomHalf - abs(roomPoint);
            fade *= smoothstep(0.0, 0.035, min(inset.x, inset.y));
            ${mask ? 'fade *= smoothstep(0.5, 1.0, texture2D(roomMask, roomPoint / (2.0 * roomHalf) + 0.5).r);' : ''}
            gl_FragColor = vec4(0.018, 0.012, 0.008, 0.28 * fade);
          }
        `}
      />
    </instancedMesh>
  )
}
