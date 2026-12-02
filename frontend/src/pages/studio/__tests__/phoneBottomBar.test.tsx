/**
 * The phone's 3D controls, laid out again (owner's brief 2026-12-02):
 *  A. bottom row: the stage pill at the left with the room chip over it, undo/redo in the middle,
 *     the corner menu's circles (QuarterArcMenu `row`) at the right end;
 *  B. a flat of several rooms: move-rooms is a ⋮ row with a «Siljitish rejimi · Tayyor» bar while on,
 *     the Flat toggle is the chip's «Butun kvartira», and no second row of buttons is left at the top.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { StudioContext } from '../ThreeDPage'
import { useRoomStore } from '@/store/roomStore'
import { useRoomMoveStore } from '@/store/roomMoveStore'
import { arcRowWidth } from '@/lib/arcMenu'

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
}))
vi.mock('../three-d/ThreeDCanvasScene', () => ({
  ThreeDCanvasScene: ({ focusedRoomId }: { focusedRoomId: string | null }) => <p data-testid="focus">{String(focusedRoomId)}</p>,
}))
vi.mock('@/components/studio/SurfaceRadialMenu', async (orig) => ({
  ...(await orig<typeof import('@/components/studio/SurfaceRadialMenu')>()),
  default: () => null,
}))
let arcProps: { row?: boolean; categories: unknown[]; className?: string } | null = null
vi.mock('@/components/studio/QuarterArcMenu', () => ({
  QuarterArcMenu: (p: { row?: boolean; categories: unknown[]; className?: string; tourId?: string }) => {
    arcProps = p
    return <div data-testid="arc" data-tour={p.tourId} />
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
  arcProps = null
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ roomId: 'r1', name: 'Zal', roomType: 'mehmonxona' })
  useRoomMoveStore.getState().set(false)
  slot = document.createElement('div')
  document.body.appendChild(slot)
})
afterEach(() => { slot.remove() })

const chipName = () => `${i18n.t('rooms.type_label')}: ${i18n.t('rooms.type.mehmonxona')}`

describe('the phone bottom row (A)', () => {
  it('stands the chip over the stage pill, undo/redo in the middle, room for the corner circles at the right', async () => {
    render(page(slot))
    const bar = await screen.findByTestId('phone-bottom-bar')
    expect(bar.className).toContain('right-3')
    const chip = within(bar).getByRole('button', { name: chipName() })
    const stage = bar.querySelector('[data-tour="stage"]')!
    const undo = bar.querySelector('[data-tour="undo"]')!
    // DOM order is the reading order: chip, then the row's stage pill, then undo.
    expect(chip.compareDocumentPosition(stage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(stage.compareDocumentPosition(undo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const row = screen.getByTestId('phone-bottom-row')
    expect(row.contains(stage) && row.contains(undo)).toBe(true)
    expect(undo.parentElement!.className).toContain('justify-center')
    expect(arcProps?.row).toBe(true)
    expect(screen.getByTestId('arc-room').style.width).toBe(`${arcRowWidth(arcProps!.categories.length)}px`)
  })

  it('a one-room project: the chip lists only the kinds, no move-rooms row', async () => {
    render(page(slot))
    fireEvent.click(await screen.findByRole('button', { name: chipName() }))
    expect(screen.queryByRole('button', { name: i18n.t('studio.three_d.butun_kvartira') })).toBeNull()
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

  it('the chip switches the whole flat and lists the other rooms', async () => {
    render(page(slot))
    await within(slot).findByRole('button', { name: i18n.t('studio.three_d.siljitish') })
    expect(screen.getByTestId('focus')).toHaveTextContent('r1')
    fireEvent.click(screen.getByRole('button', { name: chipName() }))
    expect(within(screen.getByTestId('room-chip-menu')).getByRole('button', { name: 'Xona B' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.three_d.butun_kvartira') }))
    expect(screen.getByTestId('focus')).toHaveTextContent('null')
  })
})
