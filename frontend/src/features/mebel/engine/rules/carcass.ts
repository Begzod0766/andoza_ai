import { cutSize } from '../edges'
import type { CabinetSpec, ConstructionDefaults, EdgeSide, Groove, Part, PartRole } from '../model'
import { workshopRules, type CabinetSettings } from './workshop'

const NO_EDGES: Part['edges'] = { L1: null, L2: null, W1: null, W2: null }

/** Where each shelf's underside and top lie above the cabinet's lower edge, lowest shelf first, mm. */
export function shelfSpans(cab: CabinetSpec, d: ConstructionDefaults): { bottom: number; top: number }[] {
  const t = d.board.thickness
  return Array.from({ length: cab.shelves }, (_, i) => {
    const middle = t + ((cab.height - 2 * t) * (i + 1)) / (cab.shelves + 1)
    return { bottom: middle - t / 2, top: middle + t / 2 }
  })
}

/** The depth left inside: up to the back, or to the groove it sits in. */
export function innerDepth(cab: CabinetSpec, d: CabinetSettings): number {
  const Dc = d.back.kind === 'hdf_nailed' ? cab.depth - d.back.thickness : cab.depth
  return d.back.kind === 'hdf_groove' ? Dc - d.back.grooveOffset - workshopRules(d).groove : Dc
}

/**
 * A cabinet box: two sides, a bottom, a top (two rails on a base cabinet, a
 * full panel on a wall or tall one), shelves and an HDF back. Parts come in a
 * fixed order so their ids stay put when a size changes.
 */
export function carcassParts(
  cab: CabinetSpec,
  d: CabinetSettings,
  /** `hangs`: a wall cabinet, whose sides' bottom ends are seen from below. */
  opts: { top: 'rails' | 'panel'; bottomJoint: ConstructionDefaults['bottomJoint']; hangs?: boolean },
): Part[] {
  const { width: W, height: H, depth: D } = cab
  const t = d.board.thickness
  const tb = d.back.thickness
  const nailed = d.back.kind === 'hdf_nailed'
  const groove = d.back.kind === 'hdf_groove'
  const under = opts.bottomJoint === 'under_sides'

  // A nailed back sits behind the carcass; a grooved one inside it.
  const Dc = nailed ? D - tb : D
  const grooveW = workshopRules(d).groove
  const x0 = cab.position.x
  const zc0 = cab.position.z + (nailed ? tb : 0)
  const zFront = zc0 + Dc

  // A band of thickness 0 ("—" in the settings) is no band at all.
  const visible: EdgeSide = d.edge.visible.thickness > 0 ? { band: 'visible', thickness: d.edge.visible.thickness } : null
  const hidden: EdgeSide = d.edge.hidden.thickness > 0 ? { band: 'hidden', thickness: d.edge.hidden.thickness } : null

  const parts: Part[] = []
  const add = (
    role: PartRole,
    finished: { length: number; width: number },
    edges: Part['edges'],
    box: [x1: number, x2: number, y1: number, y2: number, z1: number, z2: number],
    material: Part['material'] = 'board',
    /** The face an HDF back's groove is sawn into. */
    grooved?: Groove['face'],
  ) => {
    const [x1, x2, y1, y2, z1, z2] = box
    parts.push({
      id: `${cab.label}-${String(parts.length + 1).padStart(2, '0')}`,
      cabinetId: cab.id,
      role,
      material,
      materialId: material === 'board' ? d.board.materialId : d.back.materialId ?? null,
      thickness: material === 'board' ? t : tb,
      finished,
      cut: cutSize(finished, edges, d.edge.premilled),
      grain: material === 'board' ? 'length' : 'none',
      edges,
      qty: 1,
      placement: { x: (x1 + x2) / 2, y: (y1 + y2) / 2, z: (z1 + z2) / 2, sx: x2 - x1, sy: y2 - y1, sz: z2 - z1 },
      ...(groove && grooved
        ? { grooves: [{ face: grooved, fromBack: d.back.grooveOffset, width: grooveW, depth: d.back.grooveDepth }] }
        : {}),
    })
  }

  const sideH = under ? H - t : H
  const sideY1 = under ? t : 0
  const sideEdges = { L1: visible, L2: null, W1: hidden, W2: opts.hangs ? visible : null }
  add('side_left', { length: sideH, width: Dc }, sideEdges, [x0, x0 + t, sideY1, H, zc0, zFront], 'board', 'A')
  add('side_right', { length: sideH, width: Dc }, sideEdges, [x0 + W - t, x0 + W, sideY1, H, zc0, zFront], 'board', 'A')

  const bottomW = under ? W : W - 2 * t
  const bx1 = under ? x0 : x0 + t
  // under the sides, the bottom's ends show on the cabinet's sides
  add('bottom', { length: bottomW, width: Dc }, { ...NO_EDGES, L1: visible, ...(under ? { W1: hidden, W2: hidden } : {}) },
    [bx1, bx1 + bottomW, 0, t, zc0, zFront], 'board', 'A')

  const inner = W - 2 * t
  if (opts.top === 'rails') {
    add('rail_front', { length: inner, width: d.railDepth }, { ...NO_EDGES, L1: visible },
      [x0 + t, x0 + W - t, H - t, H, zFront - d.railDepth, zFront])
    // A grooved back runs up to the top, so the rear rail stands in front of its groove.
    const railBackZ = groove ? zc0 + d.back.grooveOffset + grooveW : zc0
    add('rail_back', { length: inner, width: d.railDepth }, NO_EDGES,
      [x0 + t, x0 + W - t, H - t, H, railBackZ, railBackZ + d.railDepth])
  } else {
    // the back goes into the top panel's underside
    add('top', { length: inner, width: Dc }, { ...NO_EDGES, L1: visible }, [x0 + t, x0 + W - t, H - t, H, zc0, zFront], 'board', 'B')
  }

  const shelfL = inner - 2 * d.shelfGap
  const shelfD = innerDepth(cab, d) - d.shelfSetback
  for (const { bottom, top } of shelfSpans(cab, d)) {
    add('shelf', { length: shelfL, width: shelfD }, { ...NO_EDGES, L1: visible },
      [x0 + t + d.shelfGap, x0 + W - t - d.shelfGap, bottom, top, zFront - d.shelfSetback - shelfD, zFront - d.shelfSetback])
  }

  const g = d.backGap
  if (nailed) {
    add('back', { length: W - 2 * g, width: H - 2 * g }, NO_EDGES,
      [x0 + g, x0 + W - g, g, H - g, cab.position.z, cab.position.z + tb], 'back')
  } else if (groove) {
    const gd = d.back.grooveDepth
    const bl = W - 2 * t + 2 * gd - 2 * g
    // A top panel is grooved too, so the back goes into it as into the bottom.
    const yTop = opts.top === 'panel' ? H - t + gd - g : H - g
    const y1 = t - gd + g
    const bx = x0 + (W - bl) / 2
    const zb = zc0 + d.back.grooveOffset
    add('back', { length: bl, width: yTop - y1 }, NO_EDGES, [bx, bx + bl, y1, yTop, zb, zb + tb], 'back')
  }
  return parts
}
