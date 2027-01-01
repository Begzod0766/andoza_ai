import { memo, useMemo } from 'react'
import * as THREE from 'three'
import { type CutOutline, roomCutOutline } from '@/lib/roomCutOutline'
import { BASE_DEPTH_M, CUT_EDGE_COLOR, noRaycast } from './constants'

type Footprint = { width: number; depth: number; outline?: never } |
  { width?: never; depth?: never; outline: CutOutline }

export function baseFootprint({ width, depth, outline }: Footprint) {
  if (outline) return roomCutOutline(outline)
  const x = width / 2, z = depth / 2
  return roomCutOutline([[-x, -z], [x, -z], [x, z], [-x, z]])
}

// Local XY -> world XZ by turning -90 degrees around X. Reversing the
// second coordinate keeps an asymmetric scan aligned with the real floor.
export function baseShape(points: CutOutline) {
  return new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)))
}

// A single static contact decal for this footprint, attached to the same
// transform as the room. No shadow camera, extra lights or per-frame work.
// Its longest side stays 256px even on a high-DPR phone.
export function contactDecal(points: CutOutline, compact = false) {
  // Neighbouring rooms retain the narrow contact line on a smaller map.
  const size = compact ? 128 : 256
  let left = Infinity, right = -Infinity, near = Infinity, far = -Infinity
  for (const [x, z] of points) {
    left = Math.min(left, x); right = Math.max(right, x)
    near = Math.min(near, z); far = Math.max(far, z)
  }
  const spread = Math.min(1.6, Math.max(0.55, Math.min(right - left, far - near) * 0.32))
  const w = right - left + 2 * spread, d = far - near + 2 * spread
  const scale = size / Math.max(w, d)
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(size, Math.ceil(scale * w))
  canvas.height = Math.min(size, Math.ceil(scale * d))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  // Paint the outline just off the canvas: only its two soft shadows land
  // on the texture. This keeps the edge anti-aliased even for narrow rooms.
  ctx.beginPath()
  for (const [x, z] of points) {
    ctx.lineTo((x - left + spread) * canvas.width / w - 512, (z - near + spread) * canvas.height / d)
  }
  ctx.closePath()
  ctx.shadowOffsetX = 512
  ctx.shadowColor = 'rgba(0,0,0,0.6)'
  ctx.shadowBlur = spread * scale * 0.62
  ctx.fill()
  ctx.shadowColor = 'rgba(0,0,0,0.92)'
  ctx.shadowBlur = Math.max(2, scale * 0.095)
  ctx.fill()
  return { canvas, w, d, x: (left + right) / 2, z: (near + far) / 2 }
}

// Keep the upper cap a few mm below the actual floor so coplanar finishes
// and doorway tiles win the depth test even when the camera is far away.
const slabOptions = { depth: BASE_DEPTH_M - 0.004, bevelEnabled: false }
// A shallow falloff across the exposed front separates it from the lip.
// The per-vertex shades use the existing geometry and a single material.
export function shadeSlab(geometry: THREE.ExtrudeGeometry) {
  const { position } = geometry.attributes
  const colors = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; ++i) {
    colors.fill(position.getZ(i) > 0 ? 1 : 0.61, i * 3, i * 3 + 3)
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

export const StudioBase = memo(function StudioBase(props: Footprint & { compact: boolean }) {
  const { width, depth, outline, compact } = props
  const base = useMemo(() => {
    const points = baseFootprint(outline ? { outline } : { width, depth })
    if (points.length < 3 || points.some(([x, z]) => !Number.isFinite(x) || !Number.isFinite(z))) return null
    return { shape: baseShape(points), shade: contactDecal(points, compact) }
  }, [width, depth, outline, compact])
  if (!base) return null
  const { shape, shade } = base
  return (
    <group position={[0, -BASE_DEPTH_M, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh raycast={noRaycast}>
        <extrudeGeometry args={[shape, slabOptions]} onUpdate={shadeSlab} />
        <meshBasicMaterial color={CUT_EDGE_COLOR} vertexColors toneMapped={false} fog={false} />
      </mesh>
      {shade && (
        <mesh position={[shade.x, -shade.z, 0]} raycast={noRaycast}>
          <planeGeometry args={[shade.w, shade.d]} />
          <meshBasicMaterial transparent depthWrite={false} toneMapped={false} fog={false}>
            <canvasTexture attach="map" args={[shade.canvas]} />
          </meshBasicMaterial>
        </mesh>
      )}
    </group>
  )
})
