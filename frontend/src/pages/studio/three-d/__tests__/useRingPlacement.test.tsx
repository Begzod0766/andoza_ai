/**
 * What the rings put in the room (useRingPlacement), driven through ThreeDPage: the actions are the
 * ones the page hands buildRadialItems, so the hook and its wiring are both under test.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { StudioContext } from '../../ThreeDPage'
import type { buildRadialItems } from '../radialMenuItems'
import { useRoomStore } from '@/store/roomStore'

const seen = vi.hoisted(() => ({
  ring: null as unknown,
  selectedLightId: null as string | null,
}))

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRooms: vi.fn().mockResolvedValue([]),
  getMaterials: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, per_page: 20 }),
  listStudioWallpapers: vi.fn().mockResolvedValue([]),
  listCatalogFurniture: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, per_page: 100 }),
  listRenders: vi.fn().mockResolvedValue([]),
}))
vi.mock('../ThreeDCanvasScene', () => ({ ThreeDCanvasScene: () => null }))
vi.mock('../DesignPanelDock', () => ({
  DesignPanelDock: (p: { selectedLightId: string | null }) => { seen.selectedLightId = p.selectedLightId; return null },
}))
vi.mock('../radialMenuItems', async (orig) => ({
  ...(await orig<typeof import('../radialMenuItems')>()),
  buildRadialItems: (_r: unknown, deps: unknown) => { seen.ring = deps; return [] },
}))
// The sheets ask for the ring's items on every render, as they do while a ring is open.
vi.mock('../ThreeDOverlaySheets', () => ({
  ThreeDOverlaySheets: (p: { radialItems: (r: unknown) => unknown }) => { p.radialItems({ surface: 'wall', wallId: 'A' }); return null },
}))

import ThreeDPage from '../../ThreeDPage'

const room = (id: string, height: number, type: string) => ({
  id, apartment_id: null, name: 'Xona', room_type: type, length: 4, width: 3, ceiling_height: height, area: 12,
})
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const page = (r: ReturnType<typeof room>) => (
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/studio/r1']}>
      <Routes>
        <Route path="/studio/:roomId" element={<Outlet context={{ room: r, onSave: async () => {}, roomReady: true } as unknown as StudioContext} />}>
          <Route index element={<ThreeDPage />} />
        </Route>
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
)

const ring = () => seen.ring as Parameters<typeof buildRadialItems>[1]
const wall = (id: string) => useRoomStore.getState().geometry.walls.find((w) => w.id === id)!
const setRoom = (id: string, roomType: 'mehmonxona' | 'hammom') => useRoomStore.setState({
  roomId: id, name: 'Xona', roomType, lights: [], electricals: [], plumbing: [],
  geometry: {
    walls: [['A', 4000], ['B', 3000], ['C', 4000], ['D', 3000]].map(([wid, length]) => ({ id: wid, length, elements: [] })),
  } as unknown as ReturnType<typeof useRoomStore.getState>['geometry'],
})

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('studio.tour.v4.done', '1')
  useRoomStore.getState().resetRoom()
  setRoom('r1', 'mehmonxona')
  seen.selectedLightId = null
})

const HERE = { x: 0, y: 1.4, z: -1.5 }
const THERE = { x: 1.2, y: 1.4, z: -1.5 }

describe('a window or door style off the ring', () => {
  it.each([
    ['window', 'createWindowStyled', 'deraza'],
    ['door', 'createDoorStyled', 'eshik'],
  ] as const)('%s: a second style on the same spot restyles that one; another spot adds one', (_n, make, type) => {
    render(page(room('r1', 2.7, 'mehmonxona')))
    act(() => ring()[make]('A', HERE, 'uslub-1'))
    const first = wall('A').elements
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ type, styleId: 'uslub-1' })

    // The page has rendered since: what was last made is remembered across renders.
    act(() => ring()[make]('A', HERE, 'uslub-2'))
    expect(wall('A').elements).toHaveLength(1)
    expect(wall('A').elements[0]).toMatchObject({ id: first[0].id, styleId: 'uslub-2' })

    act(() => ring()[make]('A', THERE, 'uslub-3'))
    expect(wall('A').elements.map((e) => e.styleId)).toEqual(['uslub-2', 'uslub-3'])
  })
})

describe('a light off the ceiling ring', () => {
  it('tapped at a corner of the room, hangs inside it', () => {
    render(page(room('r1', 2.7, 'mehmonxona')))
    act(() => ring().placeLight({ x: 2, y: 2.7, z: 1.5 }, 'lyustra'))
    const [light] = useRoomStore.getState().lights
    expect(light.xMm).toBeGreaterThan(2000)
    expect(light.xMm).toBeLessThan(4000)
    expect(light.zMm).toBeGreaterThan(1500)
    expect(light.zMm).toBeLessThan(3000)
  })

  it('keeps new sockets apart at the same height but allows a switch above them', () => {
    render(page(room('r1', 2.7, 'mehmonxona')))
    for (const type of ['socket1', 'socket2', 'switch1']) {
      act(() => ring().placeElectrical('A', HERE, type, type === 'switch1' ? 900 : 300))
    }
    const [a,b,c] = useRoomStore.getState().electricals
    expect(Math.abs(a.positionMm - b.positionMm)).toBeGreaterThan(116)
    expect(c.positionMm).toBe(a.positionMm)
  })

  it('the same light at the same spot is selected, not added twice', () => {
    render(page(room('r1', 2.7, 'mehmonxona')))
    act(() => ring().placeLight({ x: 0, y: 2.7, z: 0 }, 'lyustra'))
    expect(useRoomStore.getState().lights).toHaveLength(1)
    expect(seen.selectedLightId).toBeNull()
    act(() => ring().placeLight({ x: 0, y: 2.7, z: 0 }, 'lyustra'))
    expect(useRoomStore.getState().lights).toHaveLength(1)
    expect(seen.selectedLightId).toBe(useRoomStore.getState().lights[0].id)
  })
})

describe('another room opened with the page mounted', () => {
  it('placing goes by the new room\'s height and stages', () => {
    const view = render(page(room('r1', 2.7, 'mehmonxona')))
    act(() => { setRoom('r2', 'hammom') })
    view.rerender(page(room('r2', 2.1, 'hammom')))

    // An air conditioner's 2400 mm does not fit under a 2100 mm ceiling.
    act(() => ring().placeElectrical('A', { x: 0, y: 1, z: -1.5 }, 'konditsioner', 2400))
    const [device] = useRoomStore.getState().electricals
    expect(device.heightMm).toBeLessThan(2100)

    // Quvurlar is a stage of a bathroom, not of the living room the page opened on.
    act(() => useRoomStore.getState().setViewStage('demontaj'))
    act(() => ring().placeFixture!('A', { x: 0, y: 0.5, z: -1.5 }, 'cold'))
    expect(useRoomStore.getState().viewStage).toBe('quvurlar')
    expect(useRoomStore.getState().plumbing.at(-1)).toMatchObject({ kind: 'cold', wallId: 'A' })
  })
})
