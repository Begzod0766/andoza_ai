import { describe, it, expect } from 'vitest'
import { BACK_THICKNESS, BAND_THICKNESS, BOARD_THICKNESS } from '../model'
import {
  drilledParts, edgeNames, GROOVE_WIDTHS, LIMITS_BY_TYPE, newCabinet, newProject, SLIDE_NARROWER, SLIDE_TYPES, startEnd, validateProject,
} from '../index'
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

/** How far a slide's metal reaches from its screw line, down and up, mm (the makers' sheets). */
const SLIDE_BODY = { ball45: [23, 23], ball35: [17.5, 17.5], roller11: [16, 19], roller15: [18.5, 16.5] } as const

/** Each box in its opening, on its slides: the slides clear of the cabinet's bottom and of each other, the box clear of
 *  the sides by what the slides take, level with the front edge, and within the depth in front of the back. */
function slideFaults(cab: CabinetSpec, d: ConstructionDefaults, parts: Part[]): string[] {
  const boxes = parts.filter((p) => p.role === 'drawer_side')
  if (boxes.length === 0) return []
  const bad: string[] = []
  const [left, right] = (['side_left', 'side_right'] as const).map((r) => parts.find((p) => p.role === r)!)
  const floor = hi(parts.find((p) => p.role === 'bottom')!, 'y')
  const [down, up] = SLIDE_BODY[d.slide.type]
  const drilled = (side: Part) => (side.holes ?? []).filter((h) => h.kind === 'slide').map((h) => ({ y: lo(side, 'y') + h.u, z: h.v }))
  if (JSON.stringify(drilled(left)) !== JSON.stringify(drilled(right))) bad.push('the two sides are drilled apart')
  const lines = [...new Set(drilled(left).map((h) => h.y))].sort((a, b) => a - b)
  if (lines.length !== cab.drawers) bad.push(`${lines.length} slide lines for ${cab.drawers} drawers`)
  lines.forEach((y, i) => {
    const under = i === 0 ? floor : lines[i - 1] + up
    if (y - down < under - 1e-6) bad.push(`the slide at ${y} reaches ${under - y + down} mm too low`)
    const own = drilled(left).filter((h) => h.y === y).map((h) => h.z)
    if (own[0] !== 37 || Math.max(...own) > boxes[0].finished.length - 5) bad.push(`slide holes at ${own} for ${boxes[0].finished.length}`)
  })
  if (lines[lines.length - 1] + up > cab.height) bad.push('the top slide stands above the cabinet')
  const ends = parts.filter((p) => p.role === 'drawer_end')
  const back = parts.find((p) => p.role === 'back')
  const behind = d.back.kind === 'none' ? lo(left, 'z') : d.back.kind === 'hdf_nailed' ? hi(back!, 'z')
    : lo(left, 'z') + left.grooves![0].fromBack + left.grooves![0].width
  for (let i = 0; i < boxes.length; i += 2) {
    const [a, b] = [boxes[i], boxes[i + 1]]
    const clear = [lo(a, 'x') - hi(left, 'x'), lo(right, 'x') - hi(b, 'x')]
    if (clear.some((v) => Math.abs(v - d.slide.narrower / 2) > 1e-6)) bad.push(`${a.id} stands ${clear} from the sides`)
    if (Math.abs(hi(a, 'z') - hi(left, 'z')) > 1e-6) bad.push(`${a.id} is not level with the front edge`)
    if (lo(a, 'z') - behind < 10 - 1e-6) bad.push(`${a.id} ends ${lo(a, 'z') - behind} in front of the back`)
    // the drawer's half of a ball slide is on the cabinet's line; the metal stays on the box side
    const at = lines[lines.length - 1 - i / 2]
    if (d.slide.type.startsWith('ball')) {
      if (a.slideLine !== b.slideLine || Math.abs(lo(a, 'y') + a.slideLine! - at) > EPS) bad.push(`${a.id}'s line at ${a.slideLine}, the cabinet's at ${at}`)
      if (a.slideLine! < down || a.slideLine! + up > a.finished.width) bad.push(`${a.id}: the slide hangs off a ${a.finished.width} mm side`)
    } else if (a.slideLine != null) bad.push(`${a.id} has a line for a roller slide`)
    if (ends.some((e) => e.finished.length + 32 + d.slide.narrower !== cab.width - 2 * left.thickness)) bad.push('box ends')
  }
  return bad
}

function faults(cab: CabinetSpec, d: ConstructionDefaults, parts: Part[], warned: string[]): string[] {
  const bad = [...crossings(parts, d), ...parts.flatMap((p) => holeFaults(p, warned.includes('hinge_shelf'))), ...unmatched(parts)]
  const span = (a: Axis, ps: Part[]) => Math.max(...ps.map((p) => hi(p, a))) - Math.min(...ps.map((p) => lo(p, a)))
  const carcass = parts.filter((p) => !['door', 'drawer_front', 'drawer_front_vertical'].includes(p.role))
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
  bad.push(...slideFaults(cab, d, parts))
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

describe('random cabinets with drawers fit their slides', () => {
  // the same ones every time
  let seed = 20261231
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1))
  const pick = <T,>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]

  it.each(SLIDE_TYPES)('%s', { timeout: 60_000 }, (type) => {
    const lim = LIMITS_BY_TYPE.base
    const bad: string[] = []
    const lengths = new Set<number>()
    let built = 0
    for (let i = 0; i < 4000; i++) {
      const base = newProject('x').defaults
      const defaults: ConstructionDefaults = {
        ...base, bottomJoint: pick(['between_sides', 'under_sides'] as const),
        board: { ...base.board, thickness: pick(BOARD_THICKNESS) },
        back: { ...base.back, kind: pick(KINDS), thickness: pick(BACK_THICKNESS), grooveWidth: pick([0, 0, ...GROOVE_WIDTHS]) },
        facade: { ...base.facade, kind: pick(['ldsp', 'mdf', 'none'] as const), gap: int(0, 5) },
        edge: { ...base.edge, visible: { ...base.edge.visible, thickness: pick(BAND_THICKNESS) } },
        slide: { type, narrower: pick(SLIDE_NARROWER) },
        drawerGrain: pick(['vertical', 'horizontal'] as const),
      }
      const cab: CabinetSpec = {
        ...newCabinet('M1', 0, 'base'), width: int(...lim.width), height: int(...lim.height), depth: int(...lim.depth), drawers: pick([1, 2, 3, 4] as const),
      }
      const p: FurnitureProject = { ...newProject('x'), defaults, cabinets: [cab] }
      if (validateProject(p).errors.length > 0) continue
      built++
      const parts = drilledParts(p, () => defaults)
      lengths.add(parts.find((q) => q.role === 'drawer_side')!.finished.length)
      const warned = cabinetWarnings(p.cabinets, () => defaults).map((w) => w.code)
      // a groove the sheet does not fit is said (groove_narrow); its back stands in the wall by as much
      const found = faults(cab, defaults, parts, warned).filter((f) => !(warned.includes('groove_narrow') && / back:| back /.test(f)))
      if (found.length > 0) bad.push(`${cab.width}×${cab.height}×${cab.depth}, ${cab.drawers} drawers, ${JSON.stringify(defaults.back)} ${defaults.bottomJoint}: ${found.slice(0, 3).join('; ')}`)
    }
    expect(bad.slice(0, 12)).toEqual([])
    expect(built).toBeGreaterThan(2500)
    expect([...lengths].sort()).toEqual([250, 300, 350, 400, 450, 500, 550])
  })
})
