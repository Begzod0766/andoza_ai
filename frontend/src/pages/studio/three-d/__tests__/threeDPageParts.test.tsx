/**
 * What ThreeDPage hands its scene, sheets and panel, driven through the page itself: the switch to a
 * neighbouring room, deleting a room, the ring's opening level, the stage it opens at, and where the
 * top tools stand.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { StudioContext } from '../../ThreeDPage'
import type { ThreeDCanvasScene } from '../ThreeDCanvasScene'
import type { ThreeDOverlaySheets } from '../ThreeDOverlaySheets'
import type { PhaseKey } from '@/lib/phases'
import { arriveRoomSwitch, beginRoomSwitch, endRoomSwitch, switchCovers } from '@/lib/roomSwitch'
import { rememberStudioPhase, writeStudioResume } from '@/lib/studioResume'
import { useRoomStore } from '@/store/roomStore'

type SceneProps = Parameters<typeof ThreeDCanvasScene>[0]
type SheetProps = Parameters<typeof ThreeDOverlaySheets>[0]
const seen = vi.hoisted(() => ({ scene: null as unknown, sheets: null as unknown, panelPhase: null as string | null }))
const { FLAT, confirm, toast, deleteRoom } = vi.hoisted(() => ({
  FLAT: [['r1', 'Zal'], ['r2', 'Oshxona'], ['r3', 'Yotoqxona']].map(([id, name]) => ({
    id, name, apartment_id: 'a1', room_type: 'mehmonxona', length: 4, width: 3, ceiling_height: 2.7, area: 12,
  })),
  confirm: vi.fn(),
  toast: vi.fn(),
  deleteRoom: vi.fn(),
}))

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => confirm }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  deleteRoom,
  getRooms: vi.fn(async () => FLAT),
  updateRoom: vi.fn().mockResolvedValue({}),
  getMaterials: vi.fn().mockResolvedValue([]),
  listStudioWallpapers: vi.fn().mockResolvedValue([]),
  listCatalogFurniture: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, per_page: 100 }),
  listRenders: vi.fn().mockResolvedValue([]),
}))
vi.mock('../ThreeDCanvasScene', () => ({ ThreeDCanvasScene: (p: unknown) => { seen.scene = p; return null } }))
vi.mock('../ThreeDOverlaySheets', () => ({ ThreeDOverlaySheets: (p: unknown) => { seen.sheets = p; return null } }))
vi.mock('@/features/studio/MebelPlanView', () => ({ MebelPlanView: () => null }))
vi.mock('@/features/studio/ChiroqPlanView', () => ({ ChiroqPlanView: () => null }))
vi.mock('../DesignPanelDock', () => ({
  DesignPanelDock: (p: { activePhase: string }) => { seen.panelPhase = p.activePhase; return null },
}))

import ThreeDPage from '../../ThreeDPage'

const scene = () => seen.scene as SceneProps
const sheets = () => seen.sheets as SheetProps

/** StudioPage's part: the room of the address, and its save. */
let order: string[] = []
const onSave = vi.fn()
function Studio({ roomReady, tabSlot }: { roomReady: boolean; tabSlot?: HTMLDivElement }) {
  const { roomId } = useParams()
  const { pathname, search } = useLocation()
  order.push(`at ${roomId}`)
  return (
    <>
      <p data-testid="address">{pathname + search}</p>
      <Outlet context={{ room: FLAT.find((r) => r.id === roomId), onSave, roomReady, tabSlot } as unknown as StudioContext} />
    </>
  )
}
let client: QueryClient
const tree = (at: string, { roomReady = true, tabSlot }: { roomReady?: boolean; tabSlot?: HTMLDivElement } = {}) => (
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/studio/:roomId" element={<Studio roomReady={roomReady} tabSlot={tabSlot} />}>
          <Route path="ichkarida" element={<ThreeDPage />} />
          <Route path="mebel" element={<ThreeDPage />} />
          <Route path="chiroqlar" element={<ThreeDPage />} />
        </Route>
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
)
async function open(at = '/studio/r1/ichkarida') {
  const view = render(tree(at))
  await waitFor(() => expect(scene().aptRooms).toHaveLength(3))
  return view
}
const address = () => screen.getByTestId('address').textContent

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem('studio.tour.v4.done', '1')
  endRoomSwitch()
  useRoomStore.getState().resetRoom()
  // With a place in the flat already: a room without one is given it and saved as it opens.
  useRoomStore.setState({ roomId: 'r1', name: 'Zal', roomType: 'mehmonxona', layoutPos: { x: 0, z: 0 } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  order = []
  onSave.mockReset().mockImplementation(async () => { order.push('saved') })
  confirm.mockReset().mockResolvedValue(true)
  toast.mockReset()
  deleteRoom.mockReset().mockResolvedValue(undefined)
})

describe('a tap on a neighbouring room', () => {
  const OFFSET = { offsetXM: 3.85, offsetZM: -1 }
  const TAP = { x: 120, y: 300 }

  it('saves this room, then opens that one with its data in hand, the view\'s shift and the tap to replay', async () => {
    await open()
    useRoomStore.setState({ isDirty: true })
    let switchingDuringSave = false
    onSave.mockImplementation(async () => {
      order.push('saved')
      switchingDuringSave = switchCovers('r2')
    })
    order = []
    await act(async () => { await scene().onSwitchRoom('r2', OFFSET, TAP, true) })
    expect(order.slice(0, 2)).toEqual(['saved', 'at r2'])
    expect(switchingDuringSave).toBe(false)
    expect(client.getQueryData(['room', 'r2'])).toEqual(FLAT[1])
    expect(address()).toBe('/studio/r2/ichkarida')
    expect(arriveRoomSwitch('r2')).toEqual({ toId: 'r2', ...OFFSET, tap: TAP })
  })

  it('leaves a clean room without a new save or timestamp', async () => {
    await open()
    useRoomStore.setState({ isDirty: false })
    await act(async () => { await scene().onSwitchRoom('r2', OFFSET, TAP, true) })
    expect(onSave).not.toHaveBeenCalled()
    expect(address()).toBe('/studio/r2/ichkarida')
  })

  it('stays in the flat view only when asked to', async () => {
    await open()
    act(() => scene().setFocusedRoomId(null))
    await act(async () => { await scene().onSwitchRoom('r2', OFFSET, TAP, true) })
    expect(scene().focusedRoomId).toBeNull()
    await act(async () => { await scene().onSwitchRoom('r3', OFFSET, null) })
    expect(scene().focusedRoomId).toBe('r3')
  })

  it.each([
    ['by its mark', () => scene().onSwitchRoom('r2', OFFSET, null)],
    ['once this one is deleted', () => scene().handleDeleteActiveRoom()],
  ])('opens it %s at its own first view, whatever tap was stopped before', async (_, go) => {
    await open()
    // A tap the unsaved-edits dialog stopped: the page stayed on this room.
    beginRoomSwitch({ toId: 'r2', ...OFFSET, tap: TAP })
    await act(async () => { await go() })
    expect(address()).toBe('/studio/r2/ichkarida')
    expect(switchCovers('r2')).toBe(false)
  })

  it('a later press on the room mark wins over a tap that was waiting for a save', async () => {
    await open()
    useRoomStore.setState({ isDirty: true })
    let finish!: () => void
    onSave.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    const first = scene().onSwitchRoom('r2', OFFSET, TAP, true)
    await act(async () => { await scene().onSwitchRoom('r3', OFFSET, null) })
    await act(async () => { finish(); await first })
    expect(address()).toBe('/studio/r3/ichkarida')
    expect(scene().focusedRoomId).toBe('r3')
    expect(switchCovers('r2')).toBe(false)
  })

  it('opens it offline too', async () => {
    await open()
    useRoomStore.setState({ isDirty: true })
    onSave.mockRejectedValue(new Error('offline'))
    await act(async () => { await scene().onSwitchRoom('r2', OFFSET, TAP) })
    expect(address()).toBe('/studio/r2/ichkarida')
  })
})

describe('deleting a room', () => {
  it('the open one: another opens, and the deleted one is not saved', async () => {
    await open()
    useRoomStore.setState({ isDirty: true })
    await act(async () => { await scene().handleDeleteActiveRoom() })
    expect(deleteRoom.mock.calls).toEqual([['r1']])
    expect(onSave).not.toHaveBeenCalled()
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(address()).toBe('/studio/r2/ichkarida')
  })

  it('the open one, not confirmed or refused by the server: it stays, its edits unsaved', async () => {
    await open()
    useRoomStore.setState({ isDirty: true })
    confirm.mockResolvedValueOnce(false)
    await act(async () => { await scene().handleDeleteActiveRoom() })
    expect(deleteRoom).not.toHaveBeenCalled()
    deleteRoom.mockRejectedValueOnce(new Error('500'))
    await act(async () => { await scene().handleDeleteActiveRoom() })
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'error', description: '500' }))
    expect(useRoomStore.getState().isDirty).toBe(true)
    expect(address()).toBe('/studio/r1/ichkarida')
  })

  it('a neighbour: this room stays open', async () => {
    await open()
    await act(async () => { await scene().handleDeleteSibling('r3', 'Yotoqxona') })
    expect(deleteRoom.mock.calls).toEqual([['r3']])
    expect(address()).toBe('/studio/r1/ichkarida')
  })
})

describe('the stage the page opens at', () => {
  const stage = () => ({ panel: seen.panelPhase, view: useRoomStore.getState().viewStage })

  it('a ?phase= link: the panel is there, the 3D on the finished room, and the address lets go of it', async () => {
    const view = render(tree('/studio/r1/ichkarida?phase=pol&app=1', { roomReady: false }))
    expect(stage()).toEqual({ panel: 'pol', view: 'full' })
    expect(address()).toBe('/studio/r1/ichkarida?app=1')
    view.rerender(tree('/studio/r1/ichkarida', { roomReady: true }))
    await act(async () => {})
    expect(stage()).toEqual({ panel: 'pol', view: 'full' })
  })

  it('a reload: the panel is back at its stage once the room is in, the 3D on the finished room', async () => {
    rememberStudioPhase('r1', 'suvoq')
    writeStudioResume('r1', null)
    const view = render(tree('/studio/r1/ichkarida', { roomReady: false }))
    expect(stage()).toEqual({ panel: 'mebel', view: 'full' })
    view.rerender(tree('/studio/r1/ichkarida', { roomReady: true }))
    await act(async () => {})
    expect(stage()).toEqual({ panel: 'suvoq', view: 'full' })
  })

  it('a reload after a link: the link wins', async () => {
    rememberStudioPhase('r1', 'suvoq')
    writeStudioResume('r1', null)
    await open('/studio/r1/ichkarida?phase=pol')
    expect(stage()).toEqual({ panel: 'pol', view: 'full' })
  })

  it('another room puts the 3D back on the finished room', async () => {
    await open()
    act(() => useRoomStore.getState().setViewStage('suvoq'))
    await act(async () => { await scene().onSwitchRoom('r2', { offsetXM: 0, offsetZM: 0 }, null) })
    expect(stage().view).toBe('full')
  })
})

describe('the ring', () => {
  const tapOn = (surface: 'wall' | 'floor') =>
    act(() => { (scene().holdBind(surface, surface === 'wall' ? 'A' : undefined) as unknown as { onClick: (e: unknown) => void }).onClick({ clientX: 5, clientY: 5 }) })

  it.each<[PhaseKey, 'wall' | 'floor', string | undefined]>([
    ['montaj', 'wall', 'elektr'],
    ['montaj', 'floor', undefined],
    ['pol', 'wall', undefined],
  ])('at %s, a tap on the %s opens it on %s', async (phase, surface, level) => {
    await open(`/studio/r1/ichkarida?phase=${phase}`)
    tapOn(surface)
    expect(sheets().radial?.surface).toBe(surface)
    expect(sheets().radialOpenOn).toBe(level)
    expect(sheets().radialItems(sheets().radial!).length).toBeGreaterThan(1)
  })
})

describe('the camera, AI and lock buttons', () => {
  it('stand at the top right of the view when the header has no slot for them', async () => {
    await open()
    const tools = screen.getByTestId('phone-top-tools')
    expect(tools.parentElement).toHaveClass('absolute', 'right-3', 'top-3', 'z-30')
    expect(tools.parentElement!.parentElement).toHaveAttribute('data-tour', 'scene')
    for (const id of ['camera', 'ai', 'lock']) expect(tools.querySelector(`[data-tour="${id}"]`)).not.toBeNull()
  })

  it('go into the header\'s slot when there is one, and out of the view', async () => {
    const tabSlot = document.createElement('div')
    document.body.appendChild(tabSlot)
    render(tree('/studio/r1/ichkarida', { tabSlot }))
    await act(async () => {})
    expect(screen.getByTestId('phone-top-tools').parentElement).toBe(tabSlot)
    tabSlot.remove()
  })
})

it.each(['mebel', 'chiroqlar'])('pauses the hidden 3D canvas in the %s plan and resumes on return', async tab => {
  await open('/studio/r1/' + tab)
  const toggle = screen.getByRole('switch')
  expect(scene().paused).toBe(false)
  expect(screen.queryByTestId('phone-top-tools')).not.toBeNull()
  act(() => toggle.click())
  expect(scene().paused).toBe(true)
  expect(screen.queryByTestId('phone-top-tools')).toBeNull()
  act(() => toggle.click())
  expect(scene().paused).toBe(false)
  expect(screen.queryByTestId('phone-top-tools')).not.toBeNull()
})
