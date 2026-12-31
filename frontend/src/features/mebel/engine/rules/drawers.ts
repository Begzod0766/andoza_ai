import { cutSize } from '../edges'
import type { CabinetSpec, ConstructionDefaults, EdgeSide, FacadeOrderLine, Part, PartRole, SlideType } from '../model'
import { innerDepth } from './carcass'
import { SLIDE_LENGTHS, workshopRules, type CabinetSettings, type SlideLength } from './workshop'

/** Drawer boxes are 16 mm LDSP, whatever the cabinet's board is. */
export const BOX_T = 16
/** The box ends 20 mm short of its front at the top and at the bottom. */
const BOX_LIFT = 20
export const BOX_BELOW_FRONT = 2 * BOX_LIFT
/** The lowest box's HDF bottom runs this far above the cabinet's bottom panel. */
export const BOTTOM_CLEARANCE = 10
export const MIN_BOX_HEIGHT = 80
/** A deep (pot) drawer's box; a taller front keeps its box at the bottom, not a box as tall as the front. */
export const MAX_BOX_HEIGHT = 250

/** Drawers on a cabinet: only a base cabinet has them; null or missing is none. */
export function drawerCount(cab: Pick<CabinetSpec, 'type' | 'drawers'>): number {
  return (cab.type ?? 'base') === 'base' ? cab.drawers ?? 0 : 0
}

/** The longest standard slide that fits the inside depth, less 10 mm; null if none does. */
export function slideLength(depthInside: number): SlideLength | null {
  return SLIDE_LENGTHS.find((l) => l <= depthInside - 10) ?? null
}

/** Front heights, top drawer first; the bottom one takes the odd millimetres. As with doors, half
 *  a gap is left above and below, so the fronts line up with the doors beside them. */
export function frontHeights(cab: CabinetSpec, d: ConstructionDefaults, n: number): number[] {
  const free = cab.height - n * d.facade.gap
  const h = Math.floor(free / n)
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? free - (n - 1) * h : h))
}

/** A drawer box's outer width: the cabinet's inside less the slides. */
export function boxWidth(cab: CabinetSpec, d: CabinetSettings): number {
  return cab.width - 2 * d.board.thickness - workshopRules(d).narrower
}

/** The front and back piece of a drawer box: what is left between its two sides. */
export const boxEndLength = (cab: CabinetSpec, d: CabinetSettings) => boxWidth(cab, d) - 2 * BOX_T

/** A drawer front's width, the same as a single door's. */
const frontWidth = (cab: CabinetSpec, d: ConstructionDefaults) => Math.floor(cab.width - d.facade.gap)

/** Drawer fronts (LDSP), boxes and their HDF bottoms, numbered after the box parts. */
export function drawerParts(cab: CabinetSpec, d: CabinetSettings, firstIndex: number): Part[] {
  const n = drawerCount(cab)
  const Ls = slideLength(innerDepth(cab, d))
  if (n === 0 || Ls == null) return []
  const t = d.board.thickness
  const g = d.facade.gap
  const x0 = cab.position.x
  const Dc = d.back.kind === 'hdf_nailed' ? cab.depth - d.back.thickness : cab.depth
  const zFront = cab.position.z + (d.back.kind === 'hdf_nailed' ? d.back.thickness : 0) + Dc
  const r = workshopRules(d)
  const boxW = boxWidth(cab, d)
  const bx1 = x0 + t + r.narrower / 2
  const visible: EdgeSide = d.edge.visible.thickness > 0 ? { band: 'visible', thickness: d.edge.visible.thickness } : null
  const hidden: EdgeSide = d.edge.hidden.thickness > 0 ? { band: 'hidden', thickness: d.edge.hidden.thickness } : null
  const none = { L1: null, L2: null, W1: null, W2: null }

  const parts: Part[] = []
  const add = (
    role: PartRole, material: Part['material'], materialId: string | null, thickness: number,
    finished: { length: number; width: number }, edges: Part['edges'], grain: Part['grain'],
    box: [number, number, number, number, number, number], slideLine?: number,
  ) => {
    const [x1, x2, y1, y2, z1, z2] = box
    parts.push({
      id: `${cab.label}-${String(firstIndex + parts.length + 1).padStart(2, '0')}`,
      cabinetId: cab.id, role, material, materialId, thickness, finished,
      cut: cutSize(finished, edges, d.edge.premilled), grain, edges, qty: 1,
      placement: { x: (x1 + x2) / 2, y: (y1 + y2) / 2, z: (z1 + z2) / 2, sx: x2 - x1, sy: y2 - y1, sz: z2 - z1 },
      ...(slideLine == null ? {} : { slideLine }),
    })
  }

  // whether the chosen board is 16 mm, as the boxes are, only the catalogue can say (ownBoxBoards in materials.ts)
  const boxMaterial = d.board.materialId
  const frontW = frontWidth(cab, d)
  const fx1 = x0 + (cab.width - frontW) / 2
  let top = cab.height - g / 2
  for (const h of frontHeights(cab, d, n)) {
    const fy1 = top - h
    if (d.facade.kind === 'ldsp') {
      const up = d.drawerGrain === 'vertical'
      add(up ? 'drawer_front_vertical' : 'drawer_front', 'facade', d.facade.materialId, d.facade.thickness,
        up ? { length: h, width: frontW } : { length: frontW, width: h },
        { L1: visible, L2: visible, W1: visible, W2: visible }, 'length',
        [fx1, fx1 + frontW, fy1, top, zFront, zFront + d.facade.thickness])
    }
    // The lowest box is raised to run clear of the cabinet's bottom, its HDF bottom included,
    // and is lower by as much: its top stays where it was. Whole millimetres.
    const y1 = Math.max(fy1 + BOX_LIFT, t + BOTTOM_CLEARANCE + d.back.thickness)
    const hq = Math.floor(Math.min(top - BOX_LIFT - y1, MAX_BOX_HEIGHT))
    const zb2 = zFront - r.boxSetback
    const zb1 = zb2 - Ls
    const line = r.lineOnBox ? r.slideLine(hq) : undefined
    add('drawer_side', 'board', boxMaterial, BOX_T, { length: Ls, width: hq }, { ...none, L1: hidden }, 'length',
      [bx1, bx1 + BOX_T, y1, y1 + hq, zb1, zb2], line)
    add('drawer_side', 'board', boxMaterial, BOX_T, { length: Ls, width: hq }, { ...none, L1: hidden }, 'length',
      [bx1 + boxW - BOX_T, bx1 + boxW, y1, y1 + hq, zb1, zb2], line)
    const endL = boxEndLength(cab, d)
    add('drawer_end', 'board', boxMaterial, BOX_T, { length: endL, width: hq }, none, 'length',
      [bx1 + BOX_T, bx1 + boxW - BOX_T, y1, y1 + hq, zb2 - BOX_T, zb2])
    add('drawer_end', 'board', boxMaterial, BOX_T, { length: endL, width: hq }, none, 'length',
      [bx1 + BOX_T, bx1 + boxW - BOX_T, y1, y1 + hq, zb1, zb1 + BOX_T])
    add('drawer_bottom', 'back', d.back.materialId ?? null, d.back.thickness, { length: boxW, width: Ls }, none, 'none',
      [bx1, bx1 + boxW, y1 - d.back.thickness, y1, zb1, zb2])
    top = fy1 - g
  }
  return parts
}

/** MDF drawer fronts to order: equal sizes on one line. */
export function drawerFacadeOrder(cab: CabinetSpec, d: ConstructionDefaults): FacadeOrderLine[] {
  const n = drawerCount(cab)
  if (d.facade.kind !== 'mdf' || n === 0) return []
  const lines: FacadeOrderLine[] = []
  for (const h of frontHeights(cab, d, n)) {
    const same = lines.find((l) => l.width === h)
    if (same) same.qty += 1
    else lines.push({ id: `${cab.label}-T${lines.length + 1}`, cabinetId: cab.id, length: frontWidth(cab, d), width: h, qty: 1, materialId: d.facade.materialId })
  }
  return lines
}

/** Slide pairs of one cabinet. */
export interface SlidePairs { type: SlideType | null; length: number; pairs: number }
export function drawerSlides(cab: CabinetSpec, d: CabinetSettings): SlidePairs | null {
  const n = drawerCount(cab)
  const Ls = slideLength(innerDepth(cab, d))
  return n > 0 && Ls != null ? { type: workshopRules(d).slideName, length: Ls, pairs: n } : null
}
