import { StudioBase } from './StudioBase'
import { memo, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { polyEdges, type PolyEdge } from '@/lib/polyEdges'
import { roomCutOutline, type CutOutline } from '@/lib/roomCutOutline'
import { CUT_EDGE_COLOR, CUT_EDGE_M, noRaycast } from './constants'

/**
 * A section through the shell, never a solid wall. There is no exterior skin
 * to look through, no second face over a finish, and no box over an opening.
 * Each corner has an inner and outer point at three heights. Only the indices
 * change when the eye passes through a wall or the ceiling.
 */
export function buildCutEdges(points: CutOutline, edges: readonly PolyEdge[], height: number) {
  const outer = roomCutOutline(points, CUT_EDGE_M, edges)
  const n = edges.length
  const positions: number[] = [], colors: number[] = []
  function vertex([x, z]: readonly [number, number], y: number, shade: number) {
    positions.push(x, y, z)
    colors.push(shade, shade, shade)
  }
  for (const { index } of edges) {
    const inside = points[index], outside = outer[index]
    vertex(inside, 0, 0.75)
    vertex(outside, 0, 0.82)
    vertex(inside, height, 0.9)
    vertex(outside, height, 1)
    vertex(outside, height + CUT_EDGE_M, 1)
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  // At most one exposed end and one horizontal rim or fascia per wall.
  const indices = new THREE.BufferAttribute(n * 5 < 65535 ? new Uint16Array(n * 12) : new Uint32Array(n * 12), 1)
  geometry.setIndex(indices)
  geometry.setDrawRange(0, 0)
  const reverse = edges[0]?.faceDir === -1
  let count = 0
  function quad(a: number, b: number, c: number, d: number) {
    indices.array[count++] = a
    indices.array[count++] = reverse ? d : b
    indices.array[count++] = c
    indices.array[count++] = a
    indices.array[count++] = c
    indices.array[count++] = reverse ? b : d
  }

  const hidden = new Uint8Array(n)
  let roof: boolean | undefined
  function update(eye: THREE.Vector3, cutaway: ReadonlySet<string>, ceilingHidden: boolean) {
    if (n < 3) return
    const hasCeiling = !ceilingHidden && eye.y < height
    let changed = roof !== hasCeiling
    roof = hasCeiling
    for (let i = 0; i < n; i++) {
      const e = edges[i]
      // Same 5 mm hysteresis as wallsBehindCamera, in THIS room's frame
      // (a neighbour may be offset and have the very same wall names).
      const side = (eye.x - e.mx) * e.ox + (eye.z - e.mz) * e.oz
      const open = Number(cutaway.has(e.wallId) || side > (hidden[i] ? -0.005 : 0.005))
      if (open !== hidden[i]) changed = true
      hidden[i] = open
    }
    if (!changed) return

    count = 0
    for (let i = 0; i < n; i++) {
      const a = i * 5, b = ((i + 1) % n) * 5
      if (!hidden[i]) {
        // Up-facing, naturally culled from inside the room.
        quad(a + 2, b + 2, b + 3, a + 3)
      } else if (roof) {
        // Mitre the fascia into the wall cap at its outer top corner.
        quad(a + 2, a + 4, b + 4, b + 2)
      }
      if (hidden[i] !== hidden[(i + n - 1) % n]) {
        // A cap only where an open wall meets a standing wall. Aim it
        // into the opening and share the exact mitre with the base.
        const start = hidden[i] ? a + 1 : a
        const end = hidden[i] ? a : a + 1
        const outerTop = a + (roof ? 4 : 3)
        quad(start, hidden[i] ? outerTop : a + 2, hidden[i] ? a + 2 : outerTop, end)
      }
    }
    geometry.setDrawRange(0, count)
    indices.needsUpdate = true
  }
  return { geometry, update, eye: new THREE.Vector3() }
}

type Props = {
  height: number
  cutaway: ReadonlySet<string>
  ceilingHidden: boolean
  compact: boolean
} & (
  { outline: CutOutline; floorOutline: CutOutline; edges: readonly PolyEdge[]; width?: never; depth?: never } |
  { width: number; depth: number; outline?: never; floorOutline?: never; edges?: never }
)

export const RoomSection = memo(function RoomSection({
  width, depth, outline, floorOutline, edges, height, cutaway, ceilingHidden, compact,
}: Props) {
  const mesh = useRef<THREE.Mesh>(null)
  const section = useMemo(() => {
    if (outline) return buildCutEdges(outline, edges, height)
    const x = width / 2, z = depth / 2
    const points = [[-x, -z], [x, -z], [x, z], [-x, z]] as const
    return buildCutEdges(points, polyEdges(points, ['A', 'B', 'C', 'D']), height)
  }, [width, depth, outline, edges, height])
  useEffect(() => () => section.geometry.dispose(), [section])

  useFrame(({ camera }) => {
    if (!mesh.current) return
    mesh.current.worldToLocal(camera.getWorldPosition(section.eye))
    section.update(section.eye, cutaway, ceilingHidden)
  })
  return (
    <>
      {floorOutline ? <StudioBase outline={floorOutline} compact={compact} /> :
        <StudioBase width={width} depth={depth} compact={compact} />}
      <mesh ref={mesh} geometry={section.geometry} raycast={noRaycast}>
        <meshBasicMaterial vertexColors color={CUT_EDGE_COLOR} toneMapped={false} fog={false} />
      </mesh>
    </>
  )
})
