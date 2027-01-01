import { PerspectiveCamera, Vector3 } from 'three'
import { describe, it, expect, vi } from 'vitest'
import { meshSpecs, COLORS, FOV, fitCamera, type MeshSpec } from './scene'
import { cabinetPicture } from './picture'
import { baseCabinetParts, computeProject, DEFAULTS, EMPTY_PRICE_BOOK, newCabinet, newFreePart, newProject } from '@/features/mebel/engine'

const cab = { id: 'c1', type: 'base' as const, label: 'M1', width: 600, height: 720, depth: 560, shelves: 1, position: { x: 0, z: 0 } }
const parts = baseCabinetParts(cab, DEFAULTS)

describe('meshSpecs', () => {
  it('one box per part, in metres, from the engine placement', () => {
    const specs = meshSpecs(parts, null)
    expect(specs).toHaveLength(parts.length)
    const side = specs.find(s => s.id === 'M1-01')!
    expect(side.size).toEqual([0.018, 0.72, 0.556])
    expect(side.position).toEqual([0.009, 0.36, 0.282])
  })

  it('board, back and the selected part have their own colour', () => {
    const specs = meshSpecs(parts, 'M1-03')
    expect(specs.find(s => s.id === 'M1-01')!.color).toBe(COLORS.board)
    expect(specs.find(s => s.id === 'M1-07')!.color).toBe(COLORS.back)
    expect(specs.find(s => s.id === 'M1-03')!.color).toBe(COLORS.selected)
  })

  it('centres the row on the origin so the camera frames it', () => {
    const two = [...parts, ...baseCabinetParts({ ...cab, id: 'c2', label: 'M2', position: { x: 600, z: 0 } }, DEFAULTS)]
    const xs = meshSpecs(two, null, { center: true }).flatMap(s => [s.position[0] - s.size[0] / 2, s.position[0] + s.size[0] / 2])
    expect(Math.min(...xs)).toBeCloseTo(-0.6, 6)
    expect(Math.max(...xs)).toBeCloseTo(0.6, 6)
  })
  it('lifts wall cabinets to their hanging height', () => {
    const wallCab = { ...cab, id: 'w1', label: 'W1', type: 'wall' as const, depth: 300 }
    const wallParts = baseCabinetParts(wallCab, DEFAULTS)
    const specs = meshSpecs([...parts, ...wallParts], null, { wallLift: (id) => (id === 'w1' ? 1400 : 0) })
    const lowest = Math.min(...specs.filter(s => s.id.startsWith('W1')).map(s => s.position[1] - s.size[1] / 2))
    expect(lowest).toBeCloseTo(1.4, 6)
    const highestBase = Math.max(...specs.filter(s => s.id.startsWith('M1')).map(s => s.position[1] + s.size[1] / 2))
    expect(highestBase).toBeLessThanOrEqual(lowest)
  })

  it('a free part has no place in the room: it is not drawn and moves nothing', () => {
    const p = newProject('x')
    p.cabinets = [{ ...p.cabinets[0], position: { x: 3000, z: 0 } }]
    const alone = meshSpecs(computeProject(p, EMPTY_PRICE_BOOK, {}).parts, null, { center: true })
    p.freeParts = [newFreePart('D1')]
    const { parts } = computeProject(p, EMPTY_PRICE_BOOK, {})
    expect(parts.some(x => x.role === 'free')).toBe(true)
    expect(meshSpecs(parts, null, { center: true })).toEqual(alone)
    p.cabinets = []
    expect(meshSpecs(computeProject(p, EMPTY_PRICE_BOOK, {}).parts, null, { center: true })).toEqual([])
  })

  it('doors have their own colour', () => {
    const door = { ...parts[0], id: 'M1-08', role: 'door' as const, material: 'facade' as const }
    expect(meshSpecs([door], null)[0].color).toBe(COLORS.facade)
  })
})

describe('fitCamera', () => {
  const box = (x: number, y: number, w: number, h: number) => ({ id: 'b', position: [x, y, 0] as [number, number, number], size: [w, h, 0.56] as [number, number, number], color: '' })

  it('looks at the middle of the whole height, tall and wall cabinets included', () => {
    const { target } = fitCamera([box(0, 0.36, 2.4, 0.72), box(1, 1.05, 0.6, 2.1)], 40, 1.6)
    expect(target[1]).toBeCloseTo(1.05, 2)
  })

  it('stands back far enough that every box is in view', () => {
    const fov = 40, aspect = 2
    const specs = [box(-1.5, 0.36, 0.6, 0.72), box(1.5, 0.36, 0.6, 0.72), box(0, 1.8, 3.6, 0.72)]
    const { position, target } = fitCamera(specs, fov, aspect)
    const dist = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2])
    const halfW = 1.8, halfH = (2.16 - 0) / 2
    const vt = Math.tan((fov * Math.PI) / 360)
    expect(dist).toBeGreaterThanOrEqual(halfW / (vt * aspect))
    expect(dist).toBeGreaterThanOrEqual(halfH / vt)
  })

  /** How far out of the middle of the view a box's worst corner is: 1 is the edge. */
  const reach = (specs: MeshSpec[], aspect: number) => {
    const { position, target } = fitCamera(specs, FOV, aspect)
    const camera = new PerspectiveCamera(FOV, aspect, 0.01, 1000)
    camera.position.set(...position)
    camera.lookAt(...target)
    camera.updateMatrixWorld()
    return Math.max(...specs.flatMap(({ position: p, size: s }) => [-1, 1].flatMap(i => [-1, 1].flatMap(j => [-1, 1].map(k => {
      const at = new Vector3(p[0] + i * s[0] / 2, p[1] + j * s[1] / 2, p[2] + k * s[2] / 2).project(camera)
      return at.z > 1 ? Infinity : Math.max(Math.abs(at.x), Math.abs(at.y))
    })))))
  }

  it('every corner of every box is in the picture, whatever the cabinets and the shape of the view', () => {
    const rows = ([['tall'], ['base'], ['base', 'base', 'tall'], ['wall'], ['base', 'base', 'base', 'base', 'base', 'base', 'tall', 'wall']] as const).map(types => {
      const p = newProject('x')
      p.cabinets = types.map((type, i) => ({ ...newCabinet(`M${i + 1}`, 0, type), width: 1200, depth: type === 'wall' ? 400 : 650, position: { x: i * 1200, z: 0 } }))
      return meshSpecs(computeProject(p, EMPTY_PRICE_BOOK, {}).parts, null, { center: true, wallLift: id => (p.cabinets.find(c => c.id === id)!.type === 'wall' ? 1400 : 0) })
    })
    // a phone's tall strip, a square, the worker's page, the editor's view at 1440 px, the PDF's picture
    for (const aspect of [0.45, 1, 1.2, 1.78, 3.2, 5]) for (const specs of rows) {
      const worst = reach(specs, aspect)
      expect(worst, `${aspect}`).toBeLessThanOrEqual(1)
      // and not from across the street
      if (specs === rows[4] && aspect > 1) expect(worst).toBeGreaterThan(0.75)
    }
  })

  it('a wider row moves the camera further out', () => {
    const near = fitCamera([box(0, 0.36, 0.6, 0.72)], 40, 1.6)
    const far = fitCamera([box(0, 0.36, 4.2, 0.72)], 40, 1.6)
    expect(Math.abs(far.position[2])).toBeGreaterThan(Math.abs(near.position[2]))
  })
})

describe('cabinetPicture', () => {
  it('is none where there is nothing to draw, or no WebGL to draw it with', () => {
    expect(cabinetPicture([])).toBeNull()
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(cabinetPicture(meshSpecs(parts, null))).toBeNull() // jsdom has no WebGL
    quiet.mockRestore()
  })
})
