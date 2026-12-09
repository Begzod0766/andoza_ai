import { describe, it, expect } from 'vitest'
import { ownedStatus, isHidden, ownedChoiceLabel } from '@/lib/ownedItems'
import { saneWashers, washerPoints } from '@/lib/washer'
import { withFixturePoints } from '@/lib/plumbingPoints'
import { roomModel } from '@/lib/aiDesignLayout'
import { wallWalk } from '@/lib/plumbingRuns'
import type { RoomGeometry, PlacedFurniture } from '@/store/types'
import type { CatalogFurniture } from '@/lib/api'

describe('ownedStatus', () => {
  it('maps the fields to a status', () => {
    expect(ownedStatus({})).toBeNull()
    expect(ownedStatus({ removed: true, replacedBy: 'x' })).toBeNull()
    expect(ownedStatus({ owned: true })).toBe('stays')
    expect(ownedStatus({ owned: true, replacedBy: 'n' })).toBe('replaced')
    expect(ownedStatus({ owned: true, removed: true })).toBe('removed')
    expect(ownedStatus({ owned: true, removed: true, replacedBy: 'n' })).toBe('removed')
  })
  it('hides only owned pieces that do not stay', () => {
    expect(isHidden({ owned: true })).toBe(false)
    expect(isHidden({ owned: true, removed: true })).toBe(true)
    expect(isHidden({ owned: true, replacedBy: 'n' })).toBe(true)
    expect(isHidden({ removed: true })).toBe(false)
    expect(ownedChoiceLabel.replaced).toBe('Almashtiriladi')
  })
})

describe('owned washers and fixtures', () => {
  it('saneWashers keeps owned fields', () => {
    const [m] = saneWashers([{ id: 'a', wallId: 'w', positionMm: 100, owned: true, scanIndex: 3, removed: true, replacedBy: 'b' }])
    expect(m).toMatchObject({ owned: true, scanIndex: 3, removed: true, replacedBy: 'b' })
  })
  const geometry = { walls: ['A', 'B', 'C', 'D'].map((id, i) => ({ id, length: i % 2 ? 2000 : 2500, elements: [] })) } as unknown as RoomGeometry
  it('washer points skip an owned washer', () => {
    const w = wallWalk(geometry)[0]
    const mk = (owned?: true) => ({ id: 'm', wallId: w.id, positionMm: 1000, ...(owned ? { owned } : {}) })
    expect(washerPoints([mk()], geometry).length).toBeGreaterThan(0)
    expect(washerPoints([mk(true)], geometry)).toEqual([])
  })
  it('withFixturePoints gives an owned toilet no points', () => {
    const catalog = [] as CatalogFurniture[]
    const w = roomModel(geometry).walls.find((x) => x.id === 'A')!
    const toilet = (owned?: true): PlacedFurniture => ({
      id: 't', furniture_id: 'unitaz_01', x: (w.midX + w.nx * 0.34) * 1000, y: (w.midZ + w.nz * 0.34) * 1000,
      rotation: Math.atan2(w.nx, w.nz), ...(owned ? { owned } : {}),
    })
    expect(withFixturePoints([], [toilet()], catalog, geometry).length).toBeGreaterThan(0)
    expect(withFixturePoints([], [toilet(true)], catalog, geometry)).toEqual([])
  })
})
