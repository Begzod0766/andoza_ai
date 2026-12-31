import { describe, it, expect } from 'vitest'
import { computeProject, edgeNames, EMPTY_PRICE_BOOK, startEnd } from '../index'
import { hingeHeights } from '../rules/hinges'
import { newCabinet, newProject } from '../model'
import type { CabinetSpec, ConstructionDefaults, FurnitureProject, Part } from '../model'

function project(cabs: Partial<CabinetSpec>[], patch: Partial<ConstructionDefaults> = {}): FurnitureProject {
  const p = newProject('x')
  p.defaults = { ...p.defaults, ...patch }
  p.cabinets = cabs.map((c, i) => ({ ...newCabinet(`M${i + 1}`, c.position?.x ?? 0, c.type), id: `c${i + 1}`, ...c }))
  return p
}
const run = (p: FurnitureProject, catalog = {}) => computeProject(p, EMPTY_PRICE_BOOK, catalog)
const roles = (ps: Part[], role: Part['role'], cab = 'c1') => ps.filter((p) => p.role === role && p.cabinetId === cab)
const codes = (p: FurnitureProject, catalog = {}) => run(p, catalog).warnings.map((w) => w.code).filter((c) => c !== 'unpriced')
const low = (p: Part, a: 'x' | 'y') => p.placement[a] - p.placement[a === 'x' ? 'sx' : 'sy'] / 2
const high = (p: Part, a: 'x' | 'y') => p.placement[a] + p.placement[a === 'x' ? 'sx' : 'sy'] / 2
const plates = (p: FurnitureProject) => roles(run(p).parts, 'side_left')[0].holes!.filter((h) => h.kind === 'hinge_plate').map((h) => h.u)

describe('the lowest drawer runs clear of the cabinet bottom', () => {
  it.each([
    // bottom panel, HDF → the box starts 10 mm above the panel plus its own HDF; its top stays at 1 + 238 − 20 = 219
    [18, 4, 32, 187], [18, 3, 31, 188], [18, 2.5, 30.5, 188], [16, 4, 30, 189],
  ] as const)('%s mm board, %s mm HDF: starts at %s, %s high', (t, tb, y, h) => {
    const p = project([{ drawers: 3 }], { board: { materialId: null, thickness: t } })
    p.defaults.back.thickness = tb
    const { parts } = run(p)
    const box = roles(parts, 'drawer_side')[4]
    expect(low(box, 'y')).toBe(y)
    expect(box.finished.width).toBe(h)
    expect(low(roles(parts, 'drawer_bottom')[2], 'y') - high(roles(parts, 'bottom')[0], 'y')).toBe(10)
    // its slide is drilled 32 mm above the box's lower edge, so it moves up with the box
    const slides = roles(parts, 'side_left')[0].holes!.filter((o) => o.kind === 'slide').map((o) => o.u)
    expect(Math.min(...slides)).toBe(y + 32)
  })

  it('a box left lower than 80 mm is reported, and the project still computes', () => {
    // four fronts in 490 − 8 = 482: 120, 120, 120 and 122. The upper boxes are 80; the lowest
    // runs from 18 + 10 + 3 = 31 to 1 + 122 − 20 = 103
    const r = run(project([{ height: 490, drawers: 4 }]))
    expect(r.errors).toEqual([])
    expect(r.warnings).toContainEqual({ code: 'drawer_box_low', cabinetId: 'c1', params: { height: 72, min: 80 } })
    expect(codes(project([{ drawers: 4 }]))).toEqual([])
  })
})

describe('hinges clear the shelves', () => {
  it('2100 with two shelves: a plate would sit in the shelf at 1385–1403, so the hinge moves down 20', () => {
    const cab = { type: 'tall', height: 2100, shelves: 2 } as const
    expect(plates(project([cab]))).toEqual([85, 117, 727.7, 759.7, 1330.3, 1362.3, 1983, 2015])
  })

  it('600 with four shelves: the end hinges move 10 mm off the pins', () => {
    expect(plates(project([{ height: 600, shelves: 4 }]))).toEqual([75, 107, 493, 525])
  })

  it('no shelf in the way: exactly where they were', () => {
    expect(plates(project([{}]))).toEqual([85, 117, 603, 635])
    expect(plates(project([{ type: 'tall', height: 1200, shelves: 1 }]))).toEqual([85, 117, 624, 656, 1083, 1115])
    expect(plates(project([{ type: 'tall', height: 2100, shelves: 4 }]))).toEqual([85, 117, 717.7, 749.7, 1350.3, 1382.3, 1983, 2015])
  })

  it('the cups in the door follow the plates', () => {
    const r = run(project([{ type: 'tall', height: 2100, shelves: 2 }]))
    const cups = roles(r.parts, 'door')[0].holes!.map((h) => h.u)
    // the door hangs 1 mm above the cabinet's lower edge
    expect(cups).toEqual([100, 742.7, 1345.3, 1998])
  })

  it('warns when there is no room between the shelves', () => {
    const p = project([{ type: 'wall', height: 300, shelves: 4 }])
    expect(hingeHeights(p.cabinets[0], p.defaults)).toEqual({ heights: [100, 198], fits: false })
    expect(run(p).warnings).toContainEqual({ code: 'hinge_shelf', cabinetId: 'c1' })
    // drawers and an open cabinet have no hinges
    expect(codes(project([{ type: 'wall', height: 300, shelves: 4, doors: 0 }]))).toEqual([])
  })
})

describe('MDF door order', () => {
  const MDF: ConstructionDefaults['facade'] = { kind: 'mdf', materialId: null, thickness: 19, gap: 2 }
  it('gives every hinge height and the side, matching the plates in the cabinet', () => {
    const r = run(project([{ type: 'tall', height: 1200, shelves: 1 }], { facade: MDF }))
    expect(r.facadeOrder).toEqual([
      { id: 'M1-F1', cabinetId: 'c1', length: 1198, width: 598, qty: 1, materialId: null, hinges: { heights: [100, 639, 1098], sides: ['left'] } },
    ])
    expect(plates(project([{ type: 'tall', height: 1200, shelves: 1 }], { facade: MDF }))).toEqual([85, 117, 624, 656, 1083, 1115])
  })
  it('two doors hang on their outer sides; a drawer front has no hinges', () => {
    expect(run(project([{ width: 800 }], { facade: MDF })).facadeOrder[0].hinges).toEqual({ heights: [100, 618], sides: ['left', 'right'] })
    expect(run(project([{ drawers: 2 }], { facade: MDF })).facadeOrder[0].hinges).toBeUndefined()
  })
})

describe('groove for the back', () => {
  const groove: Partial<ConstructionDefaults> = { back: { kind: 'hdf_groove', materialId: null, thickness: 3, grooveDepth: 8, grooveOffset: 16 } }
  const at = (face: 'A' | 'B') => [{ face, fromBack: 16, width: 4, depth: 8 }]

  it('wall cabinet: both sides, the bottom\'s upper face and the top\'s underside', () => {
    const { parts } = run(project([{ type: 'wall' }], groove))
    expect(roles(parts, 'side_left')[0].grooves).toEqual(at('A'))
    expect(roles(parts, 'side_right')[0].grooves).toEqual(at('A'))
    expect(roles(parts, 'bottom')[0].grooves).toEqual(at('A'))
    expect(roles(parts, 'top')[0].grooves).toEqual(at('B'))
    expect(parts.filter((p) => p.grooves).map((p) => p.role)).toHaveLength(4)
    // the back really stands in it: 16 mm off the rear edge, 8 − 1 mm into each side
    const back = roles(parts, 'back')[0]
    expect(back.placement.z - back.placement.sz / 2).toBe(16)
    expect(low(back, 'x')).toBe(18 - 7)
  })

  it('base cabinet: no groove in the rails; none at all with a nailed back', () => {
    const { parts } = run(project([{}], groove))
    expect(parts.filter((p) => p.grooves).map((p) => p.role)).toEqual(['side_left', 'side_right', 'bottom'])
    expect(run(project([{}])).parts.some((p) => 'grooves' in p)).toBe(false)
  })
})

describe('one name for each end', () => {
  it('a wall side: its lower end is banded and, under the sides, drilled: both W2', () => {
    const { parts } = run(project([{ type: 'wall' }]))
    const side = roles(parts, 'side_left')[0]
    expect(side.edges.W2).toMatchObject({ band: 'visible' })
    expect(edgeNames('side_left')).toEqual({ L1: 'front', L2: 'back', W1: 'top', W2: 'bottom' })
    expect(startEnd('side_left')).toBe('W2')
    const under = run(project([{}], { bottomJoint: 'under_sides' })).parts
    const drilled = roles(under, 'side_left')[0].holes!.filter((h) => h.kind === 'confirmat_edge')
    expect(drilled.map((h) => h.face)).toEqual(['W2', 'W2', 'W2'])
  })
  it('u starts at the lower end of an upright part and the left end of a flat one', () => {
    expect((['door', 'side_right'] as const).map(startEnd)).toEqual(['W2', 'W2'])
    expect((['bottom', 'shelf', 'drawer_front', 'drawer_side', 'drawer_end', 'back', 'free'] as const).map(startEnd)).toEqual(Array(7).fill('W1'))
    expect(edgeNames('back')).toBeNull()
  })
})

describe('drawer boxes and hardware', () => {
  it('16 mm boxes are not listed as the chosen 18 mm board', () => {
    const shop = { b18: { name: 'ЛДСП Дуб 18x2070x2800', price: 900000 } }
    const p = project([{ drawers: 3 }], { board: { materialId: 'b18', thickness: 18 } })
    const r = computeProject(p, { ...EMPTY_PRICE_BOOK, sheets: { board16: 480000, board18: 556000, back: null, mdfM2: null } }, shop)
    const lines = r.bom.filter((b) => b.kind === 'board').map((b) => [b.label, b.materialId, b.unitPrice])
    expect(lines).toEqual([['board_18', 'b18', 900000], ['board_16', null, 480000]])
    expect(r.warnings).toContainEqual({ code: 'drawer_board', cabinetId: 'c1', params: { t: 16, board: 18 } })
  })
  it('the chosen sheet decides, not the setting: 16 mm by its name, 18 left in the settings', () => {
    const shop = { b16: { name: 'ЛДСП 16x2070x2800', price: 480000 }, plain: { name: 'ЛДСП Белый', price: 480000 } }
    const p = project([{ drawers: 3 }], { board: { materialId: 'b16', thickness: 18 } })
    const lines = (q: FurnitureProject) => run(q, shop).bom.filter((b) => b.kind === 'board').map((b) => [b.label, b.materialId, b.unitPrice])
    expect(lines(p)).toEqual([['board_18', 'b16', 480000], ['board_16', 'b16', 480000]])
    // the setting is wrong, and only that is said
    expect(codes(p, shop)).toEqual(['thickness_board'])
    // the other way round: an 18 mm sheet, 16 in the settings
    p.defaults.board = { materialId: 'b18', thickness: 16 }
    const r = run(p, { b18: { name: 'ЛДСП 18x2070x2800', price: 1 } })
    expect(r.warnings).toContainEqual({ code: 'drawer_board', cabinetId: 'c1', params: { t: 16, board: 18 } })
    expect(roles(r.parts, 'drawer_side')[0]).toMatchObject({ materialId: null, chosenMaterialId: 'b18' })
    // a name with no thickness: the setting is all there is
    p.defaults.board = { materialId: 'plain', thickness: 18 }
    expect(lines(p)).toEqual([['board_18', 'plain', 480000], ['board_16', null, null]])
    expect(codes(p, shop)).toEqual(['drawer_board'])
  })
  it('a 16 mm offcut of the chosen 16 mm board is used for the boxes', () => {
    const p = project([{ drawers: 1 }], { board: { materialId: 'b16', thickness: 18 }, useOffcuts: true })
    const stock = [{ id: 's1', material: 'board' as const, materialId: 'b16', thickness: 16, length: 2000, width: 1000 }]
    const r = computeProject(p, EMPTY_PRICE_BOOK, { b16: { name: 'ЛДСП 16x2070x2800', price: 1 } }, stock)
    expect(r.nesting.find((n) => n.thickness === 16)!.sheets.map((s) => s.stockId)).toEqual(['s1'])
  })
  it('says when the confirmats from both sides of a narrow box would meet', () => {
    const narrow = (width: number, t: 16 | 18) => run(project([{ width, drawers: 2 }], { board: { materialId: null, thickness: t } })).warnings.filter((w) => w.code === 'drawer_narrow')
    // 150 − 36 − 26 − 32 = 56 mm between the box sides, 34 mm of screw from each
    expect(narrow(150, 18)).toEqual([{ code: 'drawer_narrow', cabinetId: 'c1', params: { length: 56, screw: 50, short: 40 } }])
    expect([163, 164].map((w) => narrow(w, 18).length)).toEqual([1, 0])
    expect([159, 160].map((w) => narrow(w, 16).length)).toEqual([1, 0])
  })
  it('a 16 mm board is what the boxes are cut from: one line, no warning', () => {
    const p = project([{ drawers: 3 }], { board: { materialId: 'b16', thickness: 16 } })
    const shop = { b16: { name: 'ЛДСП 16x2070x2800', price: 700000 } }
    expect(run(p, shop).bom.filter((b) => b.kind === 'board').map((b) => [b.label, b.materialId])).toEqual([['board_16', 'b16']])
    expect(codes(p, shop)).toEqual([])
  })
  it.each([
    ['wall 300 deep', { type: 'wall' }, 8, 27], ['base 560 deep', {}, 14, 27], ['base 400 deep', { depth: 400 }, 12, 27],
    // three boxes × 4 joints × 2, and 21 nails round each 538 × 500 bottom
    ['base with three drawers', { drawers: 3 }, 14 + 24, 27 + 63],
  ] as const)('%s: %s confirmats and nails in the list are those drilled and nailed', (_n, cab, confirmat, nail) => {
    const r = run(project([cab as Partial<CabinetSpec>]))
    const qty = (l: string) => r.bom.find((b) => b.label === l)!.qty
    const holes = (kind: string) => r.parts.flatMap((p) => p.holes ?? []).filter((h) => h.kind === kind).length
    expect([qty('confirmat'), qty('nail')]).toEqual([confirmat, nail])
    expect(holes('confirmat')).toBe(confirmat)
    expect(holes('confirmat_edge')).toBe(confirmat)
  })
})

describe('the bottom under the sides: its confirmats keep clear of the lowest slide', () => {
  const none = { kind: 'none', materialId: null, thickness: 3, grooveDepth: 8, grooveOffset: 16 } as const
  it.each([
    // slide screws 37 and 261 mm from the front, 45 up the side; confirmats would stand at 50, 258.5 and 467
    ['520 deep, 3 mm nailed HDF', { depth: 520 }, {}, [50, 251, 467]],
    ['520 deep, roller slides 21 up the side', { depth: 520 }, { slide: { type: 'roller11', narrower: 25 } }, [50, 251, 467]],
    // Ls 550: 37, 261 and 389; confirmats at 50, 280 and 510. Nothing in the way: they stay where they were
    ['560 deep, no back', { depth: 560 }, { back: { ...none } }, [50, 280, 510]],
    ['560 deep, 3 mm nailed HDF', { depth: 560 }, {}, [50, 278.5, 507]],
    ['no drawers', { depth: 520, drawers: 0 }, {}, [50, 258.5, 467]],
  ] as const)('%s', (_n, cab, patch, want) => {
    const { parts } = run(project([{ drawers: 3, ...cab } as Partial<CabinetSpec>], { bottomJoint: 'under_sides', ...patch }))
    for (const role of ['side_left', 'side_right'] as const) {
      expect(roles(parts, role)[0].holes!.filter((h) => h.kind === 'confirmat_edge').map((h) => h.u)).toEqual(want)
    }
    // the holes through the bottom moved with them
    const through = roles(parts, 'bottom')[0].holes!.filter((h) => h.kind === 'confirmat')
    expect([...new Set(through.map((h) => h.v))]).toEqual(want)
  })
})

describe('fronts line up', () => {
  it('door, drawers, door: 2 mm between all of them, tops and bottoms level', () => {
    const at = (x: number) => ({ position: { x, z: 0 } })
    const { parts } = run(project([at(0), { ...at(600), drawers: 3 }, { ...at(1200), drawers: 1 }, at(1800)]))
    const fronts = parts.filter((p) => p.role === 'door' || p.role === 'drawer_front_vertical')
    const byCab = ['c1', 'c2', 'c3', 'c4'].map((id) => fronts.filter((f) => f.cabinetId === id))
    for (const own of byCab) {
      expect(Math.min(...own.map((f) => low(f, 'y')))).toBe(1)
      expect(Math.max(...own.map((f) => high(f, 'y')))).toBe(719)
    }
    for (let i = 1; i < byCab.length; i++) expect(low(byCab[i][0], 'x') - high(byCab[i - 1][0], 'x')).toBe(2)
    const [a, b, c] = byCab[1]
    expect([low(a, 'y') - high(b, 'y'), low(b, 'y') - high(c, 'y')]).toEqual([2, 2])
  })
})

describe('wide fronts and overlapping cabinets', () => {
  it('one door over 600 mm, a drawer box over 600 mm', () => {
    expect(codes(project([{ width: 600, doors: 1 }]))).toEqual([])
    expect(run(project([{ width: 700, doors: 1 }])).warnings).toContainEqual({ code: 'door_wide', cabinetId: 'c1', params: { width: 698, max: 600 } })
    expect(codes(project([{ width: 1200, doors: 2, shelves: 0 }]))).toEqual([])
    // the door's own width counts: 602 leaves a 600 mm door, 603 one of 601
    expect([601, 602, 603].map((width) => codes(project([{ width, doors: 1 }])))).toEqual([[], [], ['door_wide']])
    // the box: 662 − 36 − 26 = 600
    expect(codes(project([{ width: 662, drawers: 2 }]))).toEqual([])
    expect(run(project([{ width: 663, drawers: 2 }])).warnings).toContainEqual({ code: 'drawer_bottom_wide', cabinetId: 'c1', params: { width: 601, max: 600 } })
    expect(codes(project([{ width: 1000, drawers: 2 }]))).toEqual(['drawer_bottom_wide'])
  })

  const at = (x: number, o: Partial<CabinetSpec> = {}) => ({ position: { x, z: 0 }, ...o })
  it('names the cabinet pushed into its neighbour, and by how much', () => {
    expect(run(project([at(0, { width: 900, doors: 2 }), at(600)])).warnings)
      .toContainEqual({ code: 'overlap', cabinetId: 'c2', params: { other: 'M1', mm: 300 } })
    expect(codes(project([at(0), at(600)]))).toEqual([])
  })
  it('a wall cabinet hangs over a base one but runs into a tall one', () => {
    expect(codes(project([at(0), at(0, { type: 'wall' })]))).toEqual([])
    expect(codes(project([at(0, { type: 'tall' }), at(300, { type: 'wall' })]))).toEqual(['overlap'])
    // a floor cabinet too low to reach the wall row
    expect(codes(project([at(0, { type: 'tall', height: 1300 }), at(300, { type: 'wall' })]))).toEqual([])
    // one standing in front of the other
    expect(codes(project([at(0), { position: { x: 0, z: 1000 } }]))).toEqual([])
  })
})
