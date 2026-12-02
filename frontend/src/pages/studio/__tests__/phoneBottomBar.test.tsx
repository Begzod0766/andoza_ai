/**
 * The phone's 3D controls, laid out again (owner's brief 2026-12-02, «ha, topshir»):
 *  A. bottom row: undo/redo alone, in the middle. The stage pill and the room-type chip that stood
 *     there are rows of the ⋮ menu now («Bosqich: 7/7 ›», «Xona turi …»), each opening its list in
 *     place; nothing of either is lost. No corner menu at all (2026-12-02, «Butunlay olib tashla»).
 *  B. a flat of several rooms: «Butun kvartira» and the other rooms are in the ⋮ menu too, and
 *     move-rooms is a ⋮ row with a «Siljitish rejimi · Tayyor» bar while on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { StudioContext } from '../ThreeDPage'
import { useRoomStore } from '@/store/roomStore'
import { useRoomMoveStore } from '@/store/roomMoveStore'

vi.mock('@/lib/compactStudio', async (orig) => ({
  ...(await orig<typeof import('@/lib/compactStudio')>()),
  useCompactStudio: () => true,
}))
vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))
const { ROOM, flat } = vi.hoisted(() => {
  const ROOM = { id: 'r1', apartment_id: 'a1', name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 }
  return { ROOM, flat: { rooms: [ROOM] as unknown[] } }
})
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: vi.fn().mockResolvedValue(ROOM),
  getRooms: vi.fn(() => Promise.resolve(flat.rooms)),
  listCatalogFurniture: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, per_page: 100 }),
  getCatalogFurniture: vi.fn(),
  updateRoom: vi.fn().mockResolvedValue({}),
}))
vi.mock('../three-d/ThreeDCanvasScene', () => ({
  ThreeDCanvasScene: ({ focusedRoomId }: { focusedRoomId: string | null }) => <p data-testid="focus">{String(focusedRoomId)}</p>,
}))
vi.mock('@/components/studio/SurfaceRadialMenu', async (orig) => ({
  ...(await orig<typeof import('@/components/studio/SurfaceRadialMenu')>()),
  default: () => null,
}))
let arcRendered = false
vi.mock('@/components/studio/QuarterArcMenu', () => ({
  QuarterArcMenu: () => {
    arcRendered = true
    return <div data-testid="arc" />
  },
}))
vi.mock('../three-d/DesignPanelDock', () => ({ DesignPanelDock: () => null }))

import ThreeDPage from '../ThreeDPage'

function page(menuSlot: HTMLDivElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/studio/r1']}>
        <Routes>
          <Route path="/studio/:roomId" element={<Outlet context={{ room: ROOM, onSave: async () => {}, roomReady: true, menuSlot, closeMenu: () => {} } as unknown as StudioContext} />}>
            <Route index element={<ThreeDPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

let slot: HTMLDivElement
beforeEach(() => {
  flat.rooms = [ROOM]
  arcRendered = false
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ roomId: 'r1', name: 'Zal', roomType: 'mehmonxona' })
  useRoomMoveStore.getState().set(false)
  slot = document.createElement('div')
  document.body.appendChild(slot)
})
afterEach(() => { slot.remove() })

const typeRow = (type = 'mehmonxona') => `${i18n.t('rooms.type_label')}: ${i18n.t(`rooms.type.${type}`)}`
const stageRow = () => within(slot).getByRole('button', { name: new RegExp(`^${i18n.t('studio.stage_view.stage')}:`) })

describe('the phone bottom row (A)', () => {
  it('holds undo/redo alone, in the middle: no stage pill, no room chip, no corner circles', async () => {
    render(page(slot))
    const bar = await screen.findByTestId('phone-bottom-bar')
    const row = screen.getByTestId('phone-bottom-row')
    const undo = row.querySelector('[data-tour="undo"]')!
    expect(row.children).toHaveLength(1)
    expect(row.className).toContain('justify-center')
    expect(row.firstElementChild).toBe(undo)
    expect(bar.querySelector('[data-tour="stage"]')).toBeNull()
    expect(bar.querySelector('[data-tour="room-chip"]')).toBeNull()
    expect(within(bar).queryByRole('button', { name: typeRow() })).toBeNull()
    expect(screen.queryByTestId('arc')).toBeNull()
    expect(arcRendered).toBe(false)
  })
})

describe('the stage and the room kind in the ⋮ menu (A)', () => {
  it('«Bosqich: k/N» opens the stages in place; a pick shows that stage and folds the list', async () => {
    render(page(slot))
    await screen.findByTestId('phone-bottom-row')
    const row = stageRow()
    expect(row).toHaveTextContent(/\d+\/\d+/)
    expect(row).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    const list = within(slot).getByTestId('menu-stage-list')
    const first = within(list).getAllByRole('button')[0]
    fireEvent.click(first)
    expect(within(slot).queryByTestId('menu-stage-list')).toBeNull()
    expect(stageRow()).toHaveTextContent(/1\//)
    // «Tayyor xona» is still a choice
    fireEvent.click(stageRow())
    expect(within(within(slot).getByTestId('menu-stage-list')).getByRole('button', { name: i18n.t('studio.stage_view.full') })).toBeInTheDocument()
  })

  it('«Xona turi: …» opens the kinds in place; a pick is the room\'s kind', async () => {
    render(page(slot))
    await screen.findByTestId('phone-bottom-row')
    fireEvent.click(within(slot).getByRole('button', { name: typeRow() }))
    fireEvent.click(within(slot).getByRole('option', { name: i18n.t('rooms.type.hammom') }))
    expect(useRoomStore.getState().roomType).toBe('hammom')
    expect(within(slot).getByRole('button', { name: typeRow('hammom') })).toBeInTheDocument()
    expect(within(slot).queryByRole('listbox')).toBeNull()
  })

  it('a room of no kind: «Xona turini tanlang» stands out in the menu', async () => {
    useRoomStore.setState({ roomId: 'r1', name: 'Xona', roomType: null })
    render(page(slot))
    await screen.findByTestId('phone-bottom-row')
    expect(within(slot).getByRole('button', { name: i18n.t('rooms.type_choose') })).toHaveAttribute('data-attention')
  })

  it('a one-room project: no «Butun kvartira», no move-rooms row', async () => {
    render(page(slot))
    await screen.findByTestId('phone-bottom-row')
    expect(within(slot).queryByRole('button', { name: i18n.t('studio.three_d.butun_kvartira') })).toBeNull()
    expect(within(slot).queryByRole('button', { name: i18n.t('studio.three_d.siljitish') })).toBeNull()
  })
})

describe('a flat of several rooms on a phone (B)', () => {
  beforeEach(() => {
    flat.rooms = [ROOM, { ...ROOM, id: 'r2', name: 'Xona B' }]
  })

  it('has no move-rooms button over the 3D; it is a ⋮ row with a top bar while on', async () => {
    render(page(slot))
    const row = await within(slot).findByRole('button', { name: i18n.t('studio.three_d.siljitish') })
    expect(within(screen.getByTestId('camera-bar')).queryByRole('button', { name: i18n.t('studio.three_d.siljitish') })).toBeNull()
    expect(screen.queryByTestId('move-mode-bar')).toBeNull()
    fireEvent.click(row)
    const bar = screen.getByTestId('move-mode-bar')
    expect(bar).toHaveTextContent(i18n.t('studio.three_d.siljitish_rejimi'))
    fireEvent.click(within(bar).getByRole('button', { name: i18n.t('studio.three_d.siljitish_tayyor') }))
    expect(screen.queryByTestId('move-mode-bar')).toBeNull()
    expect(useRoomMoveStore.getState().active).toBe(false)
  })

  it('the ⋮ menu switches the whole flat and lists the other rooms', async () => {
    render(page(slot))
    await within(slot).findByRole('button', { name: i18n.t('studio.three_d.siljitish') })
    expect(screen.getByTestId('focus')).toHaveTextContent('r1')
    expect(within(slot).getByRole('button', { name: /Xona B/ })).toBeInTheDocument()
    fireEvent.click(within(slot).getByRole('button', { name: i18n.t('studio.three_d.butun_kvartira') }))
    expect(screen.getByTestId('focus')).toHaveTextContent('null')
    expect(within(slot).getByRole('button', { name: i18n.t('studio.three_d.butun_kvartira') })).toHaveAttribute('aria-pressed', 'true')
  })
})

// The owner's call (2026-12-02, «Butunlay olib tashla»): the corner menu is on no phone room at all.
describe('no corner menu on a phone, whatever the room', () => {
  const noArc = () => {
    expect(screen.queryByTestId('arc')).toBeNull()
    expect(screen.queryByTestId('arc-room')).toBeNull()
    expect(document.querySelector('[data-tour="arc"]')).toBeNull()
    expect(arcRendered).toBe(false)
  }

  it('a room of known kind', async () => {
    render(page(slot))
    await screen.findByTestId('phone-bottom-row')
    noArc()
  })

  it('a room whose kind is not picked yet', async () => {
    useRoomStore.setState({ roomId: 'r1', name: 'Xona', roomType: null })
    render(page(slot))
    await screen.findByTestId('phone-bottom-row')
    noArc()
  })

  it('the whole flat («Butun kvartira»)', async () => {
    flat.rooms = [ROOM, { ...ROOM, id: 'r2', name: 'Xona B' }]
    render(page(slot))
    await within(slot).findByRole('button', { name: i18n.t('studio.three_d.siljitish') })
    fireEvent.click(within(slot).getByRole('button', { name: i18n.t('studio.three_d.butun_kvartira') }))
    expect(screen.getByTestId('focus')).toHaveTextContent('null')
    noArc()
  })
})
