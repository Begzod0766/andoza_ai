import { describe, expect, it } from 'vitest'
import { equipmentMeshes, equipmentSummary, scanBoxMeshes, SCAN_BOX_COLOR } from '../scanEquipment'
import { alongRow, buildScanEntries, isTaken, scanIndicesOf } from '../scanImport'
import type { ScanEquipmentBox, ScanMatchItem } from '@/lib/api/rooms'

const VERTS: [number, number][] = [[0, 0], [6000, 0], [6000, 4000], [0, 4000]] // mean (3, 2) m

const box = (over: Partial<ScanEquipmentBox> = {}): ScanEquipmentBox => ({
  type: 'whiteboard', label: 'Doska', x: 3, y: 0.02, width: 1.8, depth: 0.03, height: 1.2,
  elevation: 0.9, rotation: 0, wall_id: '0', ...over,
})

describe('equipmentMeshes', () => {
  it('centres the scan frame on the vertices and lifts the box to its elevation', () => {
    const [m] = equipmentMeshes([box()], VERTS)
    expect(m.x).toBeCloseTo(0)
    expect(m.z).toBeCloseTo(-1.98)
    expect(m.y).toBeCloseTo(0.9 + 0.6)
    expect(m.width).toBe(1.8)
  })

  it('draws the desk RoomPlan missed', () => {
    const [m] = equipmentMeshes([box({ type: 'desk', width: 2.3, depth: 0.6, height: 0.75, elevation: 0 })], VERTS)
    expect(m.y).toBeCloseTo(0.375)
    expect(m.color).toBe('#55585d')
  })

  it('turns the other way round about +Y (three.js)', () => {
    const [m] = equipmentMeshes([box({ rotation: Math.PI / 2 })], VERTS)
    expect(m.rotationY).toBeCloseTo(-Math.PI / 2)
  })

  it('keeps a piece under a ceiling lowered since the scan', () => {
    const [m] = equipmentMeshes([box({ type: 'ac', height: 0.3, elevation: 2.6 })], VERTS, 2.5)
    expect(m.y + m.height / 2).toBeCloseTo(2.5)
  })

  it('skips junk and unknown types, and is empty without equipment', () => {
    const bad = [box({ x: NaN }), box({ width: 0 }), { ...box(), type: 'laptop' } as unknown as ScanEquipmentBox]
    expect(equipmentMeshes(bad, VERTS)).toEqual([])
    expect(equipmentMeshes(undefined, VERTS)).toEqual([])
    expect(equipmentMeshes([], VERTS)).toEqual([])
  })
})

describe('equipmentSummary', () => {
  it('counts each type in the order it first comes', () => {
    const eq = [box({ type: 'monitor', label: 'Monitor' }), box(), box({ type: 'monitor', label: 'Monitor' }),
      box({ type: 'desk', label: 'Stol' })]
    expect(equipmentSummary(eq)).toEqual([
      { type: 'monitor', label: 'Monitor', count: 2 },
      { type: 'whiteboard', label: 'Doska', count: 1 },
    ])
    expect(equipmentSummary(null)).toEqual([])
  })
})

describe('scan lines of a joined desk row', () => {
  it('stand for all their tables, so an imported piece of the row hides the row', () => {
    const row = { index: 2, merged_from: [2, 6, 7] }
    expect(scanIndicesOf(row)).toEqual([2, 6, 7])
    expect(scanIndicesOf({ index: 4 })).toEqual([4])
    expect(isTaken(row, new Set([6]))).toBe(true)
    expect(isTaken(row, new Set([5]))).toBe(false)
  })
})

const rowItem = (over: Partial<ScanMatchItem> = {}): ScanMatchItem => ({
  index: 2, category: 'table', kind: 'furniture', label: 'Stol', size_m: { width: 5.0, depth: 0.8, height: 0.8 },
  confidence: 'high', default_checked: true, size_differs: true, x_mm: 1000, y_mm: -500, rotation: 0,
  scale: null, wall_id: null, position_mm: null, merged_from: [2, 6, 7],
  match: { furniture_id: 'desk', name: 'Parta', category: 'stol', placement: 'pol', footprint_w: 120, footprint_d: 60,
    height_cm: 75, price_uzs: 1, thumbnail_url: null },
  alternatives: [], ...over,
})

describe('alongRow', () => {
  it('lays copies of the desk end to end along the row, centred on it', () => {
    let i = 0
    const out = buildScanEntries([rowItem()], [{ index: 2, furnitureId: 'desk' }], [], () => `id${i++}`)
    // rotation 0: the front faces +z, so the row runs along x; 5 m / 1.2 m -> 4 desks 1.25 m apart
    expect(out.furniture).toHaveLength(4)
    const xs = out.furniture.map((f) => f.x)
    expect(xs).toEqual([-875, 375, 1625, 2875])
    expect(out.furniture.every((f) => f.y === -500 && f.owned && f.scanIndex === 2)).toBe(true)
    expect(new Set(out.furniture.map((f) => f.id)).size).toBe(4)
  })

  it('a row of one desk stays one entry, and a row turned 90° runs along z', () => {
    const one = rowItem({ size_m: { width: 1.3, depth: 0.7, height: 0.8 } })
    const e = { id: 'a', furniture_id: 'desk', x: 0, y: 0, rotation: Math.PI / 2 }
    expect(alongRow(e, one, 1200, () => 'b')).toEqual([e])
    const turned = alongRow(e, rowItem({ rotation: Math.PI / 2, size_m: { width: 2.4, depth: 0.7, height: 0.8 } }), 1200, () => 'b')
    expect(turned.map((f) => [f.x, f.y])).toEqual([[0, 600], [0, -600]])
  })
})


describe('scan boxes and the radiator (2026-12-19)', () => {
  it('draws a radiator, white, and counts it in the summary', () => {
    const r = box({ type: 'radiator', label: 'Radiator', width: 0.8, depth: 0.1, height: 0.55, elevation: 0.12 })
    const [m] = equipmentMeshes([r], VERTS)
    expect(m.type).toBe('radiator')
    expect(m.color).toBe('#f1f1ef')
    expect(equipmentSummary([r])).toEqual([{ type: 'radiator', label: 'Radiator', count: 1 }])
  })

  it('a generic line picked as a box becomes a plain box of the scanned size where the scan saw it', () => {
    const it0 = {
      index: 4, category: 'table', kind: 'furniture', label: 'Stol', size_m: { width: 1.571, depth: 1.177, height: 0.465 },
      confidence: 'high', default_checked: false, size_differs: false, x_mm: 465, y_mm: 301, rotation: 0.3, scale: null,
      wall_id: null, position_mm: null, match: null, alternatives: [], generic: true,
    } as ScanMatchItem
    let n = 0
    const r = buildScanEntries([it0], [{ index: 4, furnitureId: null, box: true }], [], () => `b${++n}`)
    expect(r.furniture).toEqual([])
    expect(r.boxes).toEqual([{ id: 'b1', scanIndex: 4, xMm: 465, yMm: 301, rotation: 0.3, widthMm: 1571, depthMm: 1177, heightMm: 465, category: 'table' }])
    // no box asked for: nothing, as before
    expect(buildScanEntries([it0], [{ index: 4, furnitureId: null }], [], () => 'x').boxes).toEqual([])
    const [m] = scanBoxMeshes(r.boxes)
    expect(m).toMatchObject({ x: 0.465, z: 0.301, width: 1.571, depth: 1.177, rotationY: 0.3, color: SCAN_BOX_COLOR })
    expect(m.y).toBeCloseTo(0.2325)
  })

  it('a box stays under a lowered ceiling and junk is dropped', () => {
    const b = { id: 'b', scanIndex: 1, xMm: 0, yMm: 0, rotation: 0, widthMm: 500, depthMm: 500, heightMm: 3000 }
    expect(scanBoxMeshes([b], 2.5)[0].height).toBe(2.5)
    expect(scanBoxMeshes([{ ...b, widthMm: 0 }, { ...b, xMm: Number.NaN }])).toEqual([])
    expect(scanBoxMeshes(undefined)).toEqual([])
  })
})
