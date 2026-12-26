/**
 * The room's shadow-blocking shell.
 *
 * The room you see is made of planes. `WALL_T` is 0, so each wall is a single
 * zero-thickness quad and the ceiling is one more, all meeting exactly
 * edge-to-edge. That is fine to look at and hopeless as an occluder, for two
 * reasons that together are the sunlight running down the inside of every
 * corner and along the ceiling join:
 *
 *   • `shadow.normalBias` displaces every receiver sample along its own normal
 *     before it reads the shadow map. A point 2 cm from a corner is therefore
 *     tested 2 cm *through* the neighbouring wall, finds no occluder, and comes
 *     back lit. With zero thickness there is nothing for the displaced sample
 *     to land inside of.
 *   • The cutaway hides walls, and three skips invisible objects when it
 *     renders the shadow map — so hiding a wall also stopped it being a wall as
 *     far as the sun was concerned, and opened a hole in the side of the
 *     building. (`WallFade` no longer hides that way; see diorama.tsx.)
 *
 * So the sun is blocked by a separate solid: real slabs with thickness, sitting
 * outside the visible faces, lapping over each other at every corner and under
 * the roof, with the door and window openings cut out so daylight still comes
 * in where it should. It writes neither colour nor depth, which makes it
 * invisible from every angle and unable to change the cutaway; it exists only
 * in the shadow map. It is mounted outside `<WallFade>` on purpose — a wall
 * hidden by the cutaway must stop being drawn without stopping being a wall.
 */
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeBufferGeometries } from 'three-stdlib'
import { doorKindOf } from '@/lib/doorKinds'
import { subtractRectangles } from '@/lib/subtractRectangles'
import { rendersAsAbcdRectangle } from '@/lib/borrowedOpenings'
import { polyEdges } from '@/lib/polyEdges'
import { polygonCentre } from '@/lib/resizePolygon'
import { resolveElementPositions } from '@/lib/wallPositions'
import type { RoomGeometry, WallElement } from '@/store/types'

/** Opening already resolved to millimetres from the wall's start. */
export type ResolvedElMm = {
  position: number
  width: number
  height: number
  sill_height: number
} & Partial<Pick<WallElement, 'type' | 'doorKind' | 'openAngle' | 'partitionGapMm'>>

/**
 * Slab thickness, metres. Thick enough that `normalBias` cannot step a sample
 * through it (it is an order of magnitude larger), thin enough that the shadow
 * the room casts on the ground outside does not visibly grow.
 */
export const SHELL_T = 0.12

/**
 * How far the shell's opening is pulled in from the real one, per side, in
 * metres.
 *
 * A door leaf is cut 6 mm narrower than its opening and a window sash likewise
 * sits inside its frame — real clearances, invisible to look at. The shell,
 * though, cut its hole at the FULL opening, so that clearance was a slot with
 * nothing behind it: direct sun came through the few millimetres around the
 * leaf and landed on the floor as a bright band down the side of the doorway
 * (and around the window frame). Closing the hole by more than the clearance
 * puts the slot behind solid shell.
 *
 * It only shifts where shadow falls, never what is drawn — the shell writes no
 * colour — so a centimetre off each edge of the sunlit patch costs nothing.
 */
export const OPENING_SHADOW_INSET = 0.01

const noRaycast = () => {}

/**
 * The solid parts of one wall — everything the openings leave behind.
 *
 * `offAlong` is measured from the slab's centre, matching how the visible wall
 * segments are placed, so an opening lands in the same world position in both.
 */
function wallBoxes(
  lengthM: number,
  heightM: number,
  thickness: number,
  axis: 'X' | 'Z',
  cx: number,
  cz: number,
  elements: ResolvedElMm[],
  outward: -1 | 1,
): THREE.BufferGeometry[] {
  const s = 1 / 1000
  // The cutaway can unmount the visible leaf. Seal closed doors in the shadow
  // shell itself, including the clearance between the recessed leaf and jamb.
  const holes = elements.filter((el) =>
    el.type !== 'eshik' || doorKindOf(el) === 'opening' || (el.openAngle ?? 0) !== 0,
  ).sort((a, b) => a.position - b.position).map((el) => {
    // Pull the hole in from each jamb and from the head, but never past a
    // third of the opening — a narrow rooflight must still let light in, not
    // be sealed over by two insets meeting in the middle.
    const sideInset = Math.min(OPENING_SHADOW_INSET * 1000, el.width / 3)
    const headInset = Math.min(OPENING_SHADOW_INSET * 1000, el.height / 3)
    // A window sash clears its sill by the same few millimetres, so that edge
    // needs closing too — but only where there IS a sill. A door leaf reaches
    // the floor, and raising its hole would lay a bar across the threshold
    // that an open door would cast a line from.
    const sillInset = el.sill_height > 0 ? headInset : 0
    return {
      x0: el.position + sideInset,
      x1: el.position + el.width - sideInset,
      y0: el.sill_height + sillInset,
      y1: el.sill_height + el.height - headInset,
      gap: (el.partitionGapMm ?? 0) * s,
    }
  })

  const bounds = { x0: 0, x1: lengthM * 1000, y0: 0, y1: heightM * 1000 }
  const slab = ({ x0, x1, y0, y1 }: typeof bounds, depth: number, shift = 0) => {
    const width = (x1 - x0) * s
    const offset = (x0 + x1) * s / 2 - lengthM / 2
    const box = new THREE.BoxGeometry(axis === 'X' ? width : depth, (y1 - y0) * s, axis === 'Z' ? width : depth)
    return box.translate(axis === 'X' ? cx + offset : cx + shift, (y0 + y1) * s / 2, axis === 'Z' ? cz + offset : cz + shift)
  }
  const boxes = subtractRectangles(bounds, holes).map((rect) => slab(rect, thickness))
  for (const hole of holes) {
    if (hole.gap <= thickness) continue
    // The lining spans the gap between the two faces of a thick partition.
    // Its solid edges stop sunlight travelling down that gap into the hole.
    const rim = OPENING_SHADOW_INSET / s
    const lining = {
      x0: Math.max(bounds.x0, hole.x0 - rim), x1: Math.min(bounds.x1, hole.x1 + rim),
      y0: Math.max(bounds.y0, hole.y0 - rim), y1: Math.min(bounds.y1, hole.y1 + rim),
    }
    for (const rect of subtractRectangles(lining, holes)) {
      boxes.push(slab(rect, hole.gap, outward * (hole.gap - thickness) / 2))
    }
  }
  return boxes
}

export interface ShellSpec {
  /** Interior extents. Wall inner faces sit at ±W/2 and ±D/2, floor at y = 0. */
  W: number
  D: number
  H: number
  /** Openings resolved over the wall's own interior span, in mm. */
  elementsA: ResolvedElMm[]
  elementsB: ResolvedElMm[]
  elementsC: ResolvedElMm[]
  elementsD: ResolvedElMm[]
}

/**
 * The whole shell as one merged geometry. Pure, so it can be reasoned about
 * (and tested) without a renderer.
 */
export function buildShellGeometry({
  W, D, H, elementsA, elementsB, elementsC, elementsD,
}: ShellSpec): THREE.BufferGeometry | null {
  const t = SHELL_T
  const shiftMm = Math.round(t * 1000)
  // Every slab is `t` longer at each end than the span its openings were
  // measured over, so shifting the openings by the same amount keeps them where
  // they were while the slab reaches into the corners.
  const shift = (els: ResolvedElMm[]) => els.map((e) => ({ ...e, position: e.position + shiftMm }))
  // Walls run past the ceiling line so the roof laps over them rather than
  // meeting them along a line a shadow sample could slip through.
  const wallH = H + t

  const boxes = [
    // Back / front — full outer width, so they cover the corner squares
    ...wallBoxes(W + 2 * t, wallH, t, 'X', 0, -(D / 2 + t / 2), shift(elementsA), -1),
    ...wallBoxes(W + 2 * t, wallH, t, 'X', 0, D / 2 + t / 2, shift(elementsC), 1),
    // Right / left — full outer depth, so they cover the same corners again
    ...wallBoxes(D + 2 * t, wallH, t, 'Z', W / 2 + t / 2, 0, shift(elementsB), 1),
    ...wallBoxes(D + 2 * t, wallH, t, 'Z', -(W / 2 + t / 2), 0, shift(elementsD), -1),
  ]

  // Roof: sits in the top `t` of all four walls, overlapping every one.
  const roof = new THREE.BoxGeometry(W + 2 * t, t, D + 2 * t)
  roof.translate(0, H + t / 2, 0)
  boxes.push(roof)

  if (boxes.length === 0) return null
  const merged = mergeBufferGeometries(boxes)
  for (const b of boxes) b.dispose()
  return merged
}

/** One edge of a drawn room, as the shell needs it. */
export interface PolyShellEdge {
  /** Interior length of the edge, metres. */
  length: number
  /** Midpoint of the edge line, in the room's centred frame. */
  mx: number
  mz: number
  /** Rotation that maps local +X onto the edge direction. */
  yaw: number
  /** Which way the wall's local +Z points: 1 when that is into the room. */
  faceDir: 1 | -1
  /** Openings resolved over this edge's own span, mm. */
  elements: ResolvedElMm[]
}

/**
 * The same shell for a room drawn from a plan.
 *
 * Only rectangular rooms had one, so in every drawn room the sun fell through
 * all four walls at once and lit the floor as if the flat had no envelope —
 * the thing a shadow shell exists to prevent. The pieces are the same: a slab
 * per edge with its openings left out, and a roof, built here in each edge's
 * own frame and then turned onto the edge.
 */
export function buildPolyShellGeometry(
  edges: readonly PolyShellEdge[],
  outline: readonly [number, number][],
  H: number,
): THREE.BufferGeometry | null {
  const t = SHELL_T
  const shiftMm = Math.round(t * 1000)
  const wallH = H + t
  const boxes: THREE.BufferGeometry[] = []

  for (const e of edges) {
    const shifted = e.elements.map((el) => ({ ...el, position: el.position + shiftMm }))
    // Built along local X, centred on the origin; the slab is `t` longer at
    // each end so neighbouring edges overlap at the corners rather than
    // meeting along a line a shadow sample can slip through.
    const local = wallBoxes(e.length + 2 * t, wallH, t, 'X', 0, 0, shifted, e.faceDir === 1 ? -1 : 1)
    // Outward is away from the room, which is the side the inner face is NOT.
    const m = new THREE.Matrix4()
      .makeTranslation(e.mx, 0, e.mz)
      .multiply(new THREE.Matrix4().makeRotationY(e.yaw))
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -e.faceDir * (t / 2)))
    for (const b of local) {
      b.applyMatrix4(m)
      boxes.push(b)
    }
  }

  // Roof: the room's own outline, a slab thick, sitting in the top `t` of the
  // walls so it laps over them.
  if (outline.length >= 3) {
    const shape = new THREE.Shape()
    shape.moveTo(outline[0][0], -outline[0][1])
    for (let i = 1; i < outline.length; i++) shape.lineTo(outline[i][0], -outline[i][1])
    shape.closePath()
    const roof = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false })
    roof.rotateX(Math.PI / 2)
    roof.translate(0, H + t, 0)
    boxes.push(roof)
  }

  if (boxes.length === 0) return null
  // The slabs are indexed boxes and the roof is an extrusion, which is not;
  // merging wants them alike, and flattening the boxes is the cheap direction.
  const flat = boxes.map((b) => {
    if (!b.index) return b
    const n = b.toNonIndexed()
    b.dispose()
    return n
  })
  const merged = mergeBufferGeometries(flat)
  for (const b of flat) b.dispose()
  return merged
}

export function buildRoomShadowGeometry(geometry: RoomGeometry, W: number, D: number, H: number) {
  const verts = geometry.vertices
  if (verts && verts.length >= 3 && !rendersAsAbcdRectangle(geometry)) {
    const centre = polygonCentre(geometry)
    const outline = verts.map(([x, z]): [number, number] => [(x - centre.x) / 1000, (z - centre.z) / 1000])
    const edges = polyEdges(outline, geometry.walls.map((wall) => wall.id))
    return buildPolyShellGeometry(edges.map((edge) => ({
      ...edge,
      elements: resolveElementPositions(geometry.walls[edge.index]?.elements ?? [], edge.length * 1000),
    })), outline, H)
  }

  const elements = (id: string, length: number) =>
    resolveElementPositions(geometry.walls.find((wall) => wall.id === id)?.elements ?? [], length * 1000)
  return buildShellGeometry({
    W, D, H,
    elementsA: elements('A', W),
    elementsB: elements('B', D),
    elementsC: elements('C', W),
    elementsD: elements('D', D),
  })
}

export function RoomShadowShell({ geometry, W, D, H }: {
  geometry: RoomGeometry
  W: number
  D: number
  H: number
}) {
  const geo = useMemo(() => buildRoomShadowGeometry(geometry, W, D, H), [geometry, W, D, H])
  useEffect(() => () => geo?.dispose(), [geo])

  if (!geo) return null
  return (
    <mesh geometry={geo} castShadow raycast={noRaycast}>
      <meshBasicMaterial colorWrite={false} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  )
}
