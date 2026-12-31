import { describe, expect, it } from 'vitest'
import { computeProject, EMPTY_PRICE_BOOK, resolveDefaults, SLIDE_TYPES } from '../index'
import { workshopRules } from '../rules/workshop'
import { DEFAULTS, newProject } from '../model'
import type { CabinetSpec, ConstructionDefaults, FurnitureProject, Part, SlideType } from '../model'

/** The makers' numbers, written out: what a cabinet is drawn by since 2026-12-31. */
function project(cab: Partial<CabinetSpec> = {}, patch: Partial<ConstructionDefaults> = {}): FurnitureProject {
  const p = newProject('x')
  p.defaults = { ...p.defaults, ...patch }
  p.cabinets = [{ ...p.cabinets[0], id: 'c1', label: 'M1', ...cab }]
  return p
}
const back = (kind: ConstructionDefaults['back']['kind'], thickness: 2.5 | 3 | 4, grooveWidth = 0) =>
  ({ back: { ...DEFAULTS.back, kind, thickness, grooveWidth } })
const run = (p: FurnitureProject) => computeProject(p, EMPTY_PRICE_BOOK, {})
const roles = (p: FurnitureProject, role: Part['role']) => run(p).parts.filter((x) => x.role === role)
const low = (p: Part, a: 'x' | 'y' | 'z') => p.placement[a] - p.placement[({ x: 'sx', y: 'sy', z: 'sz' } as const)[a]] / 2
const high = (p: Part, a: 'x' | 'y' | 'z') => p.placement[a] + p.placement[({ x: 'sx', y: 'sy', z: 'sz' } as const)[a]] / 2
const slideOf = (type: SlideType) => ({ type, narrower: type.startsWith('ball') ? 26 : 25 })

const R = [37, 165, 261]
const HOLES: Record<SlideType, Record<number, number[]>> = {
  ball45: { 250: [37], 300: [37, 261], 350: [37, 261], 400: [37, 261], 450: [37, 261, 389], 500: [37, 261], 550: [37, 261, 389] },
  ball35: { 250: [37], 300: [37], 350: [37], 400: [37], 450: [37], 500: [37], 550: [37] },
  roller11: { 250: [37, 229], 300: R, 350: R, 400: R, 450: [...R, 389], 500: [...R, 389], 550: [...R, 389] },
  roller15: { 250: [37, 229], 300: R, 350: R, 400: R, 450: [...R, 389], 500: [...R, 389], 550: [...R, 389] },
}
/** The hole line above the box side's lower edge, by the HDF under it. */
const LINE: Record<SlideType, Record<2.5 | 3 | 4, number>> = {
  ball45: { 2.5: 32, 3: 32, 4: 32 }, ball35: { 2.5: 32, 3: 32, 4: 32 },
  roller11: { 2.5: 8.5, 3: 8, 4: 7 }, roller15: { 2.5: 12.5, 3: 12, 4: 11 },
}
const WIDTH: Record<SlideType, number> = { ball45: 538, ball35: 538, roller11: 539, roller15: 539 }

describe.each(SLIDE_TYPES)('slides: %s', (type) => {
  const cases = Object.keys(HOLES[type]).map(Number).flatMap((l) => ([2.5, 3, 4] as const).flatMap((hdf) =>
    (['between_sides', 'under_sides'] as const).map((joint) => [l, hdf, joint] as const)))

  it.each(cases)('%s mm long, %s mm HDF, the bottom %s', (l, hdf, bottomJoint) => {
    // the shallowest cabinet it fits: the slide, 10 mm behind it, the HDF nailed on
    const p = project({ drawers: 2, depth: Math.ceil(l + 10 + hdf) }, { ...back('hdf_nailed', hdf), bottomJoint, slide: slideOf(type) })
    const parts = run(p).parts
    const boxes = parts.filter((x) => x.role === 'drawer_side')
    expect(boxes.map((b) => b.finished.length)).toEqual([l, l, l, l])
    for (const role of ['side_left', 'side_right'] as const) {
      const side = parts.find((x) => x.role === role)!
      const holes = side.holes!.filter((h) => h.kind === 'slide')
      // the upper drawer, then the lower
      expect(holes.map((h) => h.v)).toEqual([...HOLES[type][l], ...HOLES[type][l]])
      const lines = [...new Set(holes.map((h) => Math.round((h.u + low(side, 'y')) * 10) / 10))]
      expect(lines).toEqual([low(boxes[0], 'y') + LINE[type][hdf], low(boxes[2], 'y') + LINE[type][hdf]])
      expect(holes.every((h) => h.face === 'A' && h.diameter === 2.5 && h.depth === 10)).toBe(true)
    }
    // the box: 600 − 36 less what the slide takes, level with the cabinet's front edge
    const bottom = parts.find((x) => x.role === 'drawer_bottom')!
    expect(bottom.finished).toEqual({ length: WIDTH[type], width: l })
    expect(parts.find((x) => x.role === 'drawer_end')!.finished.length).toBe(WIDTH[type] - 32)
    expect(high(boxes[0], 'z')).toBe(high(parts.find((x) => x.role === 'side_left')!, 'z'))
    // the drawer's half of a ball slide: a line on the box side
    expect(boxes.map((b) => b.slideLine)).toEqual(Array(4).fill(type.startsWith('ball') ? 32 : undefined))
  })
})

describe('slides', () => {
  it.each([
    // a box side this high: the line of a 45 mm slide, of a 35 mm one
    [30, 23, 18], [40, 23, 20], [46, 23, 23], [50, 25, 25], [59, 29.5, 29.5], [60, 32, 32], [80, 32, 32], [250, 32, 32],
  ] as const)('a ball slide on a side %s mm high', (h, at45, at35) => {
    const line = (type: SlideType) => workshopRules({ ...DEFAULTS, slide: slideOf(type) }).slideLine(h)
    expect([line('ball45'), line('ball35')]).toEqual([at45, at35])
  })

  it.each([24, 25, 26, 27])('the box %s mm narrower than the inside, as set', (narrower) => {
    for (const type of SLIDE_TYPES) {
      const p = project({ drawers: 3 }, { slide: { type, narrower } })
      const [a, b] = roles(p, 'drawer_side')
      expect(roles(p, 'drawer_bottom')[0].finished.length).toBe(564 - narrower)
      expect([low(a, 'x') - 18, 582 - high(b, 'x')]).toEqual([narrower / 2, narrower / 2])
    }
  })

  it('a stored setting that is none of those offered counts as not chosen', () => {
    const was = run(project({ drawers: 3 })).parts
    const odd = { slide: { type: 'magnit' as SlideType, narrower: 3 }, back: { ...DEFAULTS.back, thickness: 3 as const, grooveWidth: 1 } }
    expect(run(project({ drawers: 3 }, odd)).parts).toEqual(was)
    // a type whose number is odd takes its own
    expect(workshopRules({ ...DEFAULTS, slide: { type: 'roller11', narrower: 3 } }).narrower).toBe(25)
  })

  it('the hardware list names the type; the price stays one', () => {
    const lines = SLIDE_TYPES.map((type) => computeProject(project({ drawers: 3 }, { slide: slideOf(type) }),
      { ...EMPTY_PRICE_BOOK, hardware: { ...EMPTY_PRICE_BOOK.hardware, slide: 45000 } }, {}).bom.filter((b) => b.label.startsWith('slide_')))
    expect(lines.map((l) => l.map((b) => [b.label, b.qty, b.unitPrice]))).toEqual([
      [['slide_ball45_500', 3, 45000]], [['slide_ball35_500', 3, 45000]], [['slide_roller11_500', 3, 45000]], [['slide_roller15_500', 3, 45000]],
    ])
  })

  it('a cabinet\'s own slides go over the project\'s, and are bought apart', () => {
    const p = project({ drawers: 2 })
    p.cabinets.push({ ...p.cabinets[0], id: 'c2', label: 'M2', position: { x: 600, z: 0 }, overrides: { slide: { type: 'roller15', narrower: 25 } } })
    expect(resolveDefaults(p, p.cabinets[1]).slide).toEqual({ type: 'roller15', narrower: 25 })
    expect(run(p).bom.filter((b) => b.label.startsWith('slide_')).map((b) => [b.label, b.qty])).toEqual([['slide_ball45_500', 2], ['slide_roller15_500', 2]])
  })
})

describe('the groove for an HDF back', () => {
  it.each([
    // HDF, as set → its width; the free depth of a 560 mm cabinet: 560 − 16 − it
    [2.5, 0, 4, 540], [3, 0, 4, 540], [4, 0, 5, 539], [3, 3.2, 3.2, 540.8], [3, 4.5, 4.5, 539.5], [3, 5, 5, 539], [4, 4, 4, 540],
  ] as const)('%s mm HDF, set to %s: %s mm wide', (hdf, set, width, free) => {
    const p = project({ shelves: 1 }, back('hdf_groove', hdf, set))
    const parts = run(p).parts
    const grooved = parts.filter((x) => x.grooves)
    expect(grooved.map((x) => x.role)).toEqual(['side_left', 'side_right', 'bottom'])
    for (const x of grooved) expect(x.grooves).toEqual([{ face: 'A', fromBack: 16, width, depth: 8 }])
    // the shelf stops 20 mm behind the front, at the groove's front wall
    const shelf = parts.find((x) => x.role === 'shelf')!
    expect(shelf.finished.width).toBeCloseTo(free - 20, 6)
    expect(low(shelf, 'z')).toBeCloseTo(16 + width, 6)
    expect(low(parts.find((x) => x.role === 'rail_back')!, 'z')).toBeCloseTo(16 + width, 6)
    // the sheet keeps its size and its place
    const sheet = parts.find((x) => x.role === 'back')!
    expect(sheet.finished).toEqual({ length: 578, width: 708 })
    expect([low(sheet, 'z'), high(sheet, 'z')]).toEqual([16, 16 + hdf])
  })

  it('the slide\'s length follows: 530 − 16 − 5 = 509 leaves room for 450 only', () => {
    const length = (depth: number) => roles(project({ depth, drawers: 2 }, back('hdf_groove', 4)), 'drawer_side')[0].finished.length
    expect([530, 531].map(length)).toEqual([450, 500])
  })

  it.each([
    [2.5, 3.2, false], [3, 3.2, true], [3, 4, false], [4, 4, true], [4, 4.5, false], [4, 3.2, true], [4, 0, false], [3, 0, false],
  ] as const)('%s mm HDF in a groove set to %s: warned %s', (hdf, set, warned) => {
    const p = project({}, back('hdf_groove', hdf, set))
    p.cabinets.push({ ...p.cabinets[0], id: 'c2', label: 'M2', position: { x: 600, z: 0 } })
    // once for the project, not for every cabinet
    expect(run(p).warnings.filter((w) => w.code === 'groove_narrow'))
      .toEqual(warned ? [{ code: 'groove_narrow', params: { groove: set, hdf, min: hdf + 0.5 } }] : [])
    p.defaults.back.kind = 'hdf_nailed'
    expect(run(p).warnings.filter((w) => w.code === 'groove_narrow')).toEqual([])
  })
})

describe('drilling depths', () => {
  it('cups 13 mm, pilots 40 mm; in a short panel they stop short of each other', () => {
    const depths = (p: FurnitureProject, role: Part['role'], kind: string) =>
      [...new Set(roles(p, role).flatMap((x) => x.holes!.filter((h) => h.kind === kind).map((h) => h.depth)))]
    expect(depths(project(), 'door', 'hinge_cup')).toEqual([13])
    expect(depths(project(), 'bottom', 'confirmat_edge')).toEqual([40])
    expect(depths(project({ drawers: 2 }), 'drawer_end', 'confirmat_edge')).toEqual([40])
    expect(depths(project({}, { bottomJoint: 'under_sides' }), 'side_left', 'confirmat_edge')).toEqual([40])
    // 150 − 36 − 26 − 32 = 56 between the box sides: 28 − 2
    expect(depths(project({ width: 150, drawers: 2 }), 'drawer_end', 'confirmat_edge')).toEqual([26])
  })

  it.each([
    // four drawers, so that the lowest box comes out this high: its confirmats, from the top
    [498, 74, [18.5, 55.5]], [512, 76, [19, 57]], [528, 80, [25, 55]], [568, 90, [25, 65]], [648, 110, [27.5, 82.5]],
  ] as const)('a cabinet %s mm high, the lowest box %s: confirmats at %s', (height, h, at) => {
    const p = project({ height, drawers: 4 })
    const boxes = roles(p, 'drawer_side')
    const side = boxes[boxes.length - 1]
    expect(side.finished.width).toBe(h)
    expect([...new Set(side.holes!.map((x) => x.v))]).toEqual(at)
    const ends = roles(p, 'drawer_end')
    expect([...new Set(ends[ends.length - 1].holes!.map((x) => x.u))]).toEqual(at)
    expect(side.holes).toHaveLength(4)
  })
})

describe('the side a single door hangs on', () => {
  const MDF = { facade: { kind: 'mdf', materialId: null, thickness: 19, gap: 2 } } as const
  it('MDF: the order names it, and the plates are on that side', () => {
    expect([undefined, 'left', 'right'].map((hinge) => run(project({ hinge: hinge as 'left' }, MDF)).facadeOrder[0].hinges!.sides)).toEqual([['left'], ['left'], ['right']])
    const p = project({ hinge: 'right' }, MDF)
    const plates = (role: Part['role']) => roles(p, role)[0].holes!.filter((h) => h.kind === 'hinge_plate').length
    expect([plates('side_left'), plates('side_right')]).toEqual([0, 4])
  })
  it('two doors, and drawers, take no notice of it', () => {
    for (const cab of [{ doors: 2 as const }, { drawers: 2 as const }]) {
      expect(run(project({ ...cab, hinge: 'right' })).parts).toEqual(run(project(cab)).parts)
    }
    expect(run(project({ width: 800, hinge: 'right' }, MDF)).facadeOrder[0].hinges!.sides).toEqual(['left', 'right'])
  })
})
