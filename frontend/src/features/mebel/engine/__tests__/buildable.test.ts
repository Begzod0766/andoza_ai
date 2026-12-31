import { describe, it, expect } from 'vitest'
import { BACK_THICKNESS, BAND_THICKNESS, BOARD_THICKNESS } from '../model'
import { drilledParts, edgeNames, LIMITS_BY_TYPE, newCabinet, newProject, startEnd, validateProject } from '../index'
import { cabinetWarnings } from '../validate'
import type { CabinetSpec, ConstructionDefaults, FurnitureProject, Hole, Part } from '../index'

/**
 * Every kind of cabinet the page can make, across its settings: can it be put
 * together? Parts do not stand in one another, the box fills its outer size,
 * holes lie on their parts, clear of each other and of the groove, and each
 * hole meets its mate in the part it is screwed to.
 */
const EPS = 0.11 // holes are given to 0.1 mm

type Axis = 'x' | 'y' | 'z'
const SIZE = { x: 'sx', y: 'sy', z: 'sz' } as const
const lo = (p: Part, a: Axis) => p.placement[a] - p.placement[SIZE[a]] / 2
const hi = (p: Part, a: Axis) => p.placement[a] + p.placement[SIZE[a]] / 2
const depthOf = (h: Hole, p: Part) => (h.depth === 0 ? p.thickness : h.depth)

/** Where two parts stand in each other: the back's edges in its groove are meant to. */
function crossings(parts: Part[], d: ConstructionDefaults): string[] {
  const bad: string[] = []
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j]
      const over = (['x', 'y', 'z'] as const).map((k) => Math.min(hi(a, k), hi(b, k)) - Math.max(lo(a, k), lo(b, k)))
      if (over.some((v) => v <= 1e-6)) continue
      const other = a.role === 'back' ? b : b.role === 'back' ? a : null
      const g = other?.grooves?.[0]
      // inside the groove: no deeper than it is cut, and between its walls
      const back = a.role === 'back' ? a : b
      if (g && other && Math.min(over[0], over[1]) <= g.depth && lo(back, 'z') >= lo(other, 'z') + g.fromBack - 1e-6
        && hi(back, 'z') <= lo(other, 'z') + g.fromBack + g.width + 1e-6 && d.back.kind === 'hdf_groove') continue
      bad.push(`${a.id} ${a.role} × ${b.id} ${b.role}: ${over.map((v) => v.toFixed(1))}`)
    }
  }
  return bad
}

/** Less than 1 mm of board between a hole in a face and one in an end: their axes cross at a right angle. */
function faceMeetsEnd(p: Part, a: Hole, b: Hole): boolean {
  const [f, e] = a.face === 'A' || a.face === 'B' ? [a, b] : [b, a]
  const rf = f.diameter / 2, re = e.diameter / 2
  const fromEnd = e.face === startEnd(p.role) ? f.u : p.finished.length - f.u
  // `v` of an end hole is counted from face A
  const fromFace = f.face === 'A' ? e.v : p.thickness - e.v
  return Math.abs(f.v - e.u) - rf - re < 1 && fromEnd - rf - e.depth < 1 && fromFace - re - depthOf(f, p) < 1
}

function holeFaults(p: Part, noRoom: boolean): string[] {
  const bad: string[] = []
  const hs = p.holes ?? []
  const { length, width } = p.finished
  for (const h of hs) {
    const end = h.face === 'W1' || h.face === 'W2'
    const [mu, mv, thick] = end ? [width, p.thickness, length] : [length, width, p.thickness]
    const r = h.diameter / 2
    if (h.u - r < -EPS || h.u + r > mu + EPS || h.v - r < -EPS || h.v + r > mv + EPS) bad.push(`${p.id} ${p.role} ${h.kind} off the part at ${h.u},${h.v}`)
    if (h.depth > thick - 3) bad.push(`${p.id} ${p.role} ${h.kind} ${h.depth} deep in ${thick}`)
    for (const g of p.grooves ?? []) {
      const across = h.v > width - g.fromBack - g.width - r && h.v < width - g.fromBack + r
      if (!end && across && (h.face === g.face || h.depth === 0 || h.depth + g.depth > p.thickness)) bad.push(`${p.id} ${h.kind} in the groove`)
    }
  }
  for (let i = 0; i < hs.length; i++) {
    for (let j = i + 1; j < hs.length; j++) {
      const a = hs[i], b = hs[j]
      const flat = (h: Hole) => h.face === 'A' || h.face === 'B'
      if (flat(a) !== flat(b)) {
        if (faceMeetsEnd(p, a, b)) bad.push(`${p.id} ${p.role}: ${a.kind}@${a.u},${a.v} × ${b.kind}@${b.face} ${b.u},${b.v}`)
        continue
      }
      // holes from opposite faces, or opposite ends, meet only when together they go through
      if (a.face !== b.face && depthOf(a, p) + depthOf(b, p) < (flat(a) ? p.thickness : length)) continue
      // the page has said these hinges have no place
      if (noRoom && [a.kind, b.kind].includes('hinge_plate')) continue
      const gap = Math.hypot(a.u - b.u, a.v - b.v) - (a.diameter + b.diameter) / 2
      if (gap < 1) bad.push(`${p.id} ${p.role}: ${a.kind}@${a.u},${a.v} × ${b.kind}@${b.u},${b.v}`)
    }
  }
  return bad
}

/** A hole's mouth in the cabinet's own space. */
function mouth(p: Part, h: Hole): [number, number, number] {
  const names = edgeNames(p.role)!
  const across = h.face === 'W1' || h.face === 'W2'
  const fromStart = across ? (h.face === startEnd(p.role) ? 0 : p.finished.length) : h.u
  const v = across ? h.u : h.v
  const t = across ? h.v : null
  if (p.role === 'side_left' || p.role === 'side_right') {
    const inner = p.role === 'side_left' ? hi(p, 'x') : lo(p, 'x'), outer = p.role === 'side_left' ? lo(p, 'x') : hi(p, 'x')
    return [t != null ? p.placement.x : h.face === 'A' ? inner : outer, lo(p, 'y') + fromStart, hi(p, 'z') - v]
  }
  if (p.role === 'door') return [lo(p, 'x') + v, lo(p, 'y') + fromStart, lo(p, 'z')]
  if (p.role === 'drawer_side') return [p.placement.x, hi(p, 'y') - v, hi(p, 'z') - fromStart]
  if (p.role === 'drawer_end') return [lo(p, 'x') + fromStart, hi(p, 'y') - v, p.placement.z]
  if (names.W1 !== 'left') throw new Error(p.role)
  return [lo(p, 'x') + fromStart, t != null ? p.placement.y : h.face === 'A' ? hi(p, 'y') : lo(p, 'y'), hi(p, 'z') - v]
}

/** Every confirmat's through hole has its pilot in the end of the panel it holds, and the other way round. */
function unmatched(parts: Part[]): string[] {
  const all = (kind: Hole['kind']) => parts.flatMap((p) => (p.holes ?? []).filter((h) => h.kind === kind).map((h) => ({ p, at: mouth(p, h) })))
  const through = all('confirmat'), pilots = all('confirmat_edge')
  // the through hole's mouth is a board's thickness away from the joint: compare across the screw's own axis
  const meets = (a: (typeof through)[number], b: (typeof pilots)[number]) => {
    const axis = [0, 1, 2].filter((k) => Math.abs(a.at[k] - b.at[k]) > EPS * 2)
    return axis.length === 0 || (axis.length === 1 && Math.abs(a.at[axis[0]] - b.at[axis[0]]) <= a.p.thickness + EPS)
  }
  const bad = through.filter((a) => pilots.filter((b) => meets(a, b)).length !== 1).map((a) => `${a.p.id} ${a.p.role} confirmat at ${a.at} meets no panel end`)
  if (pilots.length !== through.length) bad.push(`${through.length} through holes, ${pilots.length} pilots`)
  return bad
}

function faults(cab: CabinetSpec, d: ConstructionDefaults, parts: Part[], warned: string[]): string[] {
  const bad = [...crossings(parts, d), ...parts.flatMap((p) => holeFaults(p, warned.includes('hinge_shelf'))), ...unmatched(parts)]
  const span = (a: Axis, ps: Part[]) => Math.max(...ps.map((p) => hi(p, a))) - Math.min(...ps.map((p) => lo(p, a)))
  const carcass = parts.filter((p) => !['door', 'drawer_front'].includes(p.role))
  const outer = { x: cab.width, y: cab.height, z: cab.depth }
  for (const a of ['x', 'y', 'z'] as const) if (Math.abs(span(a, carcass) - outer[a]) > 1e-6) bad.push(`outer ${a} ${span(a, carcass)} not ${outer[a]}`)
  for (const p of parts) {
    if (p.cut.length <= 0 || p.cut.width <= 0) bad.push(`${p.id} cut ${p.cut.length}×${p.cut.width}`)
    const size = [p.finished.length, p.finished.width, p.thickness].sort((a, b) => a - b)
    const placed = [p.placement.sx, p.placement.sy, p.placement.sz].sort((a, b) => a - b)
    if (size.some((v, i) => Math.abs(v - placed[i]) > 1e-6)) bad.push(`${p.id} ${p.role} placed ${placed}, cut for ${size}`)
    const off = (a: 'L1' | 'L2' | 'W1' | 'W2') => p.edges[a]?.thickness ?? 0
    if (Math.abs(p.finished.length - off('W1') - off('W2') - p.cut.length) > 1e-6 || Math.abs(p.finished.width - off('L1') - off('L2') - p.cut.width) > 1e-6) bad.push(`${p.id} cut size`)
  }
  // the lowest drawer runs clear of the bottom panel
  const bottoms = parts.filter((p) => p.role === 'drawer_bottom')
  const floor = parts.find((p) => p.role === 'bottom')!
  if (bottoms.length && Math.min(...bottoms.map((p) => lo(p, 'y'))) - hi(floor, 'y') < 10 - 1e-6) bad.push('the lowest drawer drags')
  // a 50 mm confirmat goes through the box side and on into the end piece: two, tip to tip, must fit in it
  const end = parts.find((p) => p.role === 'drawer_end')
  if (end && end.finished.length < 2 * (50 - end.thickness) && !warned.includes('drawer_narrow')) bad.push(`screws meet in a ${end.finished.length} mm box end`)
  // a hinge plate, 50 mm high, clears every shelf unless the page says it cannot
  if (!warned.includes('hinge_shelf')) {
    const side = parts.find((p) => p.role === 'side_left')!
    const us = (side.holes ?? []).filter((h) => h.kind === 'hinge_plate').map((h) => h.u + lo(side, 'y')).sort((a, b) => a - b)
    for (let i = 0; i < us.length; i += 2) {
      const middle = (us[i] + us[i + 1]) / 2
      if (Math.abs(us[i + 1] - us[i] - 32) > EPS * 2) bad.push(`plate holes ${us[i]}, ${us[i + 1]}`)
      for (const s of parts.filter((p) => p.role === 'shelf')) {
        if (middle + 25 > lo(s, 'y') + EPS && middle - 25 < hi(s, 'y') - EPS) bad.push(`hinge plate at ${middle} in the shelf at ${lo(s, 'y')}`)
      }
    }
  }
  return bad
}

const KINDS = ['hdf_nailed', 'hdf_groove', 'none'] as const
/** `n` whole sizes from the smallest to the largest allowed. */
const between = ([a, b]: readonly [number, number], n: number) => Array.from({ length: n }, (_, i) => Math.round(a + ((b - a) * i) / (n - 1)))

describe('every cabinet can be put together', () => {
  it.each(['base', 'wall', 'tall'] as const)('%s', { timeout: 60_000 }, (type) => {
    const lim = LIMITS_BY_TYPE[type]
    const contents: Pick<CabinetSpec, 'shelves' | 'doors' | 'drawers'>[] = [
      ...between(lim.shelves, lim.shelves[1] + 1).flatMap((shelves) => ([0, 1, 2] as const).map((doors) => ({ shelves, doors, drawers: 0 as const }))),
      ...(type === 'base' ? ([1, 2, 3, 4] as const).map((drawers) => ({ shelves: 0, drawers })) : []),
    ]
    const heights = [...between(lim.height, 4), type === 'tall' ? 2100 : 720]
    const widths = between(lim.width, 4)
    const depths = between(lim.depth, 5)
    const bad: string[] = []
    let turn = 0
    let built = 0
    for (const board of BOARD_THICKNESS) for (const kind of KINDS) for (const hdf of BACK_THICKNESS) {
      for (const bottomJoint of ['between_sides', 'under_sides'] as const) for (const facade of ['ldsp', 'mdf', 'none'] as const) {
        for (const height of heights) for (const c of contents) {
          // What a width, a depth or a band changes does not depend on the others: they take turns.
          const [width, depth, band] = [widths[turn % 4], depths[turn % 5], BAND_THICKNESS[(turn >> 2) % 5]]
          turn++
          const base = newProject('x').defaults
          const defaults: ConstructionDefaults = {
            ...base, bottomJoint, board: { ...base.board, thickness: board },
            back: { ...base.back, kind, thickness: hdf }, facade: { ...base.facade, kind: facade },
            edge: { ...base.edge, visible: { ...base.edge.visible, thickness: band } },
          }
          const p: FurnitureProject = { ...newProject('x'), defaults, cabinets: [{ ...newCabinet('M1', 0, type), width, height, depth, ...c }] }
          if (validateProject(p).errors.length > 0) continue // too shallow for a slide, too low for its drawers
          built++
          const found = faults(p.cabinets[0], defaults, drilledParts(p, () => defaults), cabinetWarnings(p.cabinets, () => defaults).map((w) => w.code))
          if (found.length > 0) bad.push(`${width}×${height}×${depth} ${JSON.stringify(c)} ${board} ${kind}/${hdf} ${bottomJoint} ${facade} band ${band}: ${found.slice(0, 3).join('; ')}`)
        }
      }
    }
    expect(bad.slice(0, 12)).toEqual([])
    expect(built).toBeGreaterThan(5000)
  })
})
