import { doorCount } from './rules/doors'
import { BOX_T, drawerCount, MIN_BOX_HEIGHT } from './rules/drawers'
import { hingeHeights, hingeSides, PIN_BELOW_SHELF, PLATE_SPREAD } from './rules/hinges'
import { workshopRules, type CabinetSettings, type SlideLength, type WorkshopRules } from './rules/workshop'
import type { CabinetSpec, Hole, Part } from './model'
import { startEnd } from './sides'

/** The 32 mm system the drilling follows (spec: 2026-10-29-mebel-teshik-design.md); the numbers that
 *  changed since are in rules/workshop.ts. */
const CONFIRMAT = { diameter: 7, depth: 0 }
const PILOT_DIAMETER = 5
/** The pilot in a panel's end; in a narrow panel, short enough not to meet the one from its other end. */
const confirmatEdge = (length: number, r: WorkshopRules) => ({ diameter: PILOT_DIAMETER, depth: Math.min(r.pilot, Math.floor(length / 2) - 2) })
const SHELF_PIN = { diameter: 5, depth: 10, setback: 37 }
const HINGE_CUP = { diameter: 35, fromEdge: 22.5 }
const HINGE_PLATE = { diameter: 5, depth: 12, setback: 37 }
const SLIDE = { diameter: 2.5, depth: 10 }

const lo = (p: Part, a: 'x' | 'y' | 'z') => p.placement[a] - p.placement[a === 'x' ? 'sx' : a === 'y' ? 'sy' : 'sz'] / 2
const hi = (p: Part, a: 'x' | 'y' | 'z') => p.placement[a] + p.placement[a === 'x' ? 'sx' : a === 'y' ? 'sy' : 'sz'] / 2
const r1 = (n: number) => Math.round(n * 10) / 10

/** Where across a joint its confirmats go, mm: along a panel's depth from the front, or down a drawer box from its top. */
function confirmatSpots(front: number, back: number): number[] {
  const d = back - front
  if (d <= 150) return [front + d * 0.25, front + d * 0.75]
  return d > 400 ? [front + 50, front + d / 2, back - 50] : [front + 50, back - 50]
}

/** Where the confirmats of a drawer box's corner go, down from its top; a box lower than it should be keeps the plain quarters. */
function boxSpots(height: number, r: WorkshopRules): number[] {
  const spots = confirmatSpots(0, height)
  return height < MIN_BOX_HEIGHT ? spots : spots.map((v) => Math.min(Math.max(v, r.boxEdge), height - r.boxEdge))
}

/** What a confirmat up through the bottom keeps from a slide's screw, centre to centre. */
const SLIDE_CLEAR = 10

/** Each spot moved just enough to stand clear of every screw in `taken`. */
function clearOf(spots: number[], taken: number[]): number[] {
  const free = (v: number) => taken.every((s) => Math.abs(v - s) >= SLIDE_CLEAR)
  return spots.map((v) => [v, ...taken.flatMap((s) => [s - SLIDE_CLEAR, s + SLIDE_CLEAR]).filter(free)]
    .sort((a, b) => Math.abs(a - v) - Math.abs(b - v)).find(free) ?? v)
}

/** The parts of every cabinet with their holes added; MDF doors are not parts, so not drilled. */
export function drillParts(parts: Part[], cabinets: CabinetSpec[], settings: (cabinetId: string) => CabinetSettings): Part[] {
  const holes = new Map<string, Hole[]>(parts.map((p) => [p.id, []]))
  const add = (p: Part, h: Hole) => holes.get(p.id)!.push({ ...h, u: r1(h.u), v: r1(h.v) })

  for (const cab of cabinets) {
    const own = parts.filter((p) => p.cabinetId === cab.id)
    const left = own.find((p) => p.role === 'side_left')
    const right = own.find((p) => p.role === 'side_right')
    if (!left || !right) continue
    const sides = [left, right]
    const sideY1 = lo(left, 'y')
    const front = hi(left, 'z')
    const vOf = (z: number) => front - z
    const d = settings(cab.id)
    const r = workshopRules(d)

    // Slides: pilot holes along each drawer box's slide line, on both sides.
    const slides = own.filter((p) => p.role === 'drawer_side').filter((_, i) => i % 2 === 0).flatMap((box) =>
      r.slideHoles(box.finished.length as SlideLength).map((v) => ({ u: lo(box, 'y') + r.slideLine(box.finished.width) - sideY1, v })))

    // Bottom, top panel and rails: confirmats through the sides, or up through the bottom under them.
    for (const panel of own.filter((p) => ['bottom', 'top', 'rail_front', 'rail_back'].includes(p.role))) {
      const pf = vOf(hi(panel, 'z'))
      const spots = confirmatSpots(pf, vOf(lo(panel, 'z')))
      const under = lo(panel, 'x') < hi(left, 'x') // the sides stand on it
      if (!under) {
        for (const side of sides) {
          for (const v of spots) add(side, { kind: 'confirmat', face: 'B', u: panel.placement.y - sideY1, v, ...CONFIRMAT })
        }
        for (const face of ['W1', 'W2'] as const) {
          for (const v of spots) add(panel, { kind: 'confirmat_edge', face, u: v - pf, v: panel.thickness / 2, ...confirmatEdge(panel.finished.length, r) })
        }
      } else {
        // the pilots run up the sides, past the lowest drawer's slide
        const low = slides.filter((s) => s.u < r.pilot + SLIDE_CLEAR).map((s) => s.v)
        for (const side of sides) {
          const u = side.placement.x - lo(panel, 'x')
          for (const v of clearOf(spots, low)) {
            add(panel, { kind: 'confirmat', face: 'B', u, v: v - pf, ...CONFIRMAT })
            // into the side's lower end
            add(side, { kind: 'confirmat_edge', face: startEnd(side.role), u: v, v: side.thickness / 2, diameter: PILOT_DIAMETER, depth: r.pilot })
          }
        }
      }
    }

    // Shelf pins under each shelf, 37 mm in from the side's edges but never outside the shelf.
    for (const shelf of own.filter((p) => p.role === 'shelf')) {
      const sFront = vOf(hi(shelf, 'z'))
      const sBack = vOf(lo(shelf, 'z'))
      const u = lo(shelf, 'y') - PIN_BELOW_SHELF - sideY1
      for (const side of sides) {
        const vs = [Math.max(SHELF_PIN.setback, sFront + 17), Math.min(side.finished.width - SHELF_PIN.setback, sBack - 17)]
        for (const v of vs) add(side, { kind: 'shelf_pin', face: 'A', u, v, diameter: SHELF_PIN.diameter, depth: SHELF_PIN.depth })
      }
    }

    // Hinges: one door hinges on the side chosen for it; of two, each on its outer side. An MDF door is
    // not a part (the facade shop drills its cups), but the sides still carry its plates.
    const ldspDoors = own.filter((p) => p.role === 'door').sort((a, b) => a.placement.x - b.placement.x)
    const nMdf = d.facade?.kind === 'mdf' && drawerCount(cab) === 0 ? doorCount(cab) : 0
    const doors: (Part | null)[] = ldspDoors.length ? ldspDoors : Array.from({ length: nMdf }, () => null)
    if (doors.length > 0) {
      const { heights } = hingeHeights(cab, d)
      const hinged = hingeSides(doors.length, cab.hinge)
      doors.forEach((door, i) => {
        const onLeft = hinged[i] === 'left'
        for (const u of heights) {
          if (door) {
            add(door, { kind: 'hinge_cup', face: 'A', u, v: onLeft ? HINGE_CUP.fromEdge : door.finished.width - HINGE_CUP.fromEdge, diameter: HINGE_CUP.diameter, depth: r.hingeCup })
          }
          // the doors stand half a gap above the cabinet's lower edge
          const centre = d.facade.gap / 2 + u - sideY1
          for (const du of [-PLATE_SPREAD, PLATE_SPREAD]) {
            add(onLeft ? left : right, { kind: 'hinge_plate', face: 'A', u: centre + du, v: HINGE_PLATE.setback, diameter: HINGE_PLATE.diameter, depth: HINGE_PLATE.depth })
          }
        }
      })
    }

    // Drawer boxes: the front and the back stand between the sides, two confirmats at each joint.
    for (const box of own.filter((p) => p.role === 'drawer_side')) {
      for (const u of [BOX_T / 2, box.finished.length - BOX_T / 2]) {
        for (const v of boxSpots(box.finished.width, r)) add(box, { kind: 'confirmat', face: 'B', u, v, ...CONFIRMAT })
      }
    }
    for (const end of own.filter((p) => p.role === 'drawer_end')) {
      for (const face of ['W1', 'W2'] as const) {
        for (const u of boxSpots(end.finished.width, r)) add(end, { kind: 'confirmat_edge', face, u, v: end.thickness / 2, ...confirmatEdge(end.finished.length, r) })
      }
    }

    for (const { u, v } of slides) {
      for (const side of sides) add(side, { kind: 'slide', face: 'A', u, v, diameter: SLIDE.diameter, depth: SLIDE.depth })
    }
  }
  return parts.map((p) => ({ ...p, holes: holes.get(p.id) ?? [] }))
}
