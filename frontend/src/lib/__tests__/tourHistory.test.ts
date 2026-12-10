import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { removePracticeOutOfHistory } from '@/lib/tourHistory'
import { withFixturePoints } from '@/lib/plumbingPoints'
import { useRoomStore } from '@/store/roomStore'
import type { CatalogFurniture } from '@/lib/api/catalog'
import type { PlacedFurniture, RoomGeometry } from '@/store/types'

// Tour QA 2026-12-01: after the tour took its practice furniture out, undo stayed lit with one
// step that changed nothing. The room's plumbing came from the server, whose JSONB keeps an
// object's keys in its own order; the removal recomputes the same points in the code's order,
// and the history's comparison read the two as different rooms.

const geometry = {
  walls: [
    { id: 'A', length: 2500, elements: [] },
    { id: 'B', length: 2000, elements: [] },
    { id: 'C', length: 2500, elements: [] },
    { id: 'D', length: 2000, elements: [] },
  ],
  vertices: [[0, 0], [2500, 0], [2500, 2000], [0, 2000]],
} as unknown as RoomGeometry

const catalog = [
  { id: 'sink', category: 'boshqa', name_uz: 'Rakovina 3', footprint_w: 41, footprint_d: 62 },
  { id: 'shelf', category: 'boshqa', name_uz: 'Stellaj', footprint_w: 72, footprint_d: 38 },
] as unknown as CatalogFurniture[]

const sink: PlacedFurniture = { id: 'sink-1', furniture_id: 'sink', x: 750, y: 650, rotation: Math.PI }
const shelf: PlacedFurniture = { id: 'practice-1', furniture_id: 'shelf', x: 0, y: 0, rotation: 0 }

/** The same object with its keys in another order, as a JSONB column hands it back. */
const reordered = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).reverse()) as T

const history = () => useRoomStore.temporal.getState()

describe('removePracticeOutOfHistory', () => {
  let now = Date.now() + 3_600_000
  // A beat apart, so the store's 400 ms coalescing keeps each as its own undo step.
  const step = (fn: () => void) => { now += 1000; vi.setSystemTime(now); fn() }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    useRoomStore.getState().resetRoom()
    const saved = withFixturePoints([], [sink], catalog, geometry).map(reordered)
    expect(saved.length).toBeGreaterThan(0)
    useRoomStore.setState({ geometry, catalogFurniture: catalog, furniture: [sink], plumbing: saved })
    history().clear()
  })
  afterEach(() => { vi.useRealTimers() })

  it('leaves no step behind when the saved plumbing has its keys in another order', () => {
    step(() => useRoomStore.getState().placeFurniture(shelf))
    expect(history().pastStates).toHaveLength(1)

    removePracticeOutOfHistory([shelf.id])

    expect(useRoomStore.getState().furniture.map((f) => f.id)).toEqual(['sink-1'])
    expect(history().pastStates).toHaveLength(0)
    expect(history().futureStates).toHaveLength(0)
  })

  // Scan QA 2026-12-10: «Xonaga qo'shish» during the tour, then «Olib tashlash», erased the owner's pieces.
  it("never takes out the owner's own («Sizniki») pieces, even from an older record", () => {
    const own: PlacedFurniture = { id: 'own-1', furniture_id: 'shelf', x: 500, y: 0, rotation: 0, owned: true }
    step(() => useRoomStore.getState().importScanItems({ furniture: [own], washers: [] }))
    step(() => useRoomStore.getState().placeFurniture(shelf))

    removePracticeOutOfHistory([own.id, shelf.id])

    const f = useRoomStore.getState().furniture
    expect(f.map((x) => x.id)).toEqual(['sink-1', 'own-1'])
    expect(f[1].removed).toBeUndefined()
  })

  // Prod QA 2026-12-03 (#459): in a bathroom the practice piece can be a fixture. Its steps also
  // wrote its own water points into plumbing, which stayed in the history once the furniture was
  // stripped, so undo stayed lit after «Olib tashlash».
  it('leaves no step behind when the practice piece was a fixture that was moved', () => {
    const practiceSink: PlacedFurniture = { id: 'practice-sink', furniture_id: 'sink', x: 1750, y: 650, rotation: Math.PI }
    step(() => useRoomStore.getState().placeFurniture(practiceSink))
    step(() => useRoomStore.getState().moveFurniture(practiceSink.id, 1600, 650, Math.PI))
    step(() => useRoomStore.getState().moveFurniture(practiceSink.id, 1600, 650, Math.PI / 2))
    expect(history().pastStates).toHaveLength(3)

    removePracticeOutOfHistory([practiceSink.id])

    expect(useRoomStore.getState().plumbing.some((p) => p.fixtureId === practiceSink.id)).toBe(false)
    expect(history().pastStates).toHaveLength(0)
    expect(history().futureStates).toHaveLength(0)
  })

  it('still keeps a real step whose plumbing differs in content', () => {
    step(() => useRoomStore.getState().moveFurniture(sink.id, 900, 650, Math.PI))
    step(() => useRoomStore.getState().placeFurniture(shelf))

    removePracticeOutOfHistory([shelf.id])

    expect(history().pastStates).toHaveLength(1)
    expect(useRoomStore.getState().furniture.find((f) => f.id === sink.id)?.x).toBe(900)
  })
})
