/**
 * «✨ Render» in the camera list (mobile brief 2026-12-05): the render was four taps away — the
 * list, «Atrofga qarash», the Render button under it, then the sheet's own button. The list's row
 * now stands at the 360 camera and opens the render sheet at once, on the phone and on a desktop.
 * #365 holds: the row sends nothing — the credit is spent only by the sheet's own button.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { StudioContext } from '../ThreeDPage'
import { useRoomStore } from '@/store/roomStore'
import { useRoomMoveStore } from '@/store/roomMoveStore'

const { ROOM, screenKind, paid } = vi.hoisted(() => ({
  ROOM: { id: 'r1', apartment_id: 'a1', name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 },
  screenKind: { compact: true },
  paid: {
    createRender: vi.fn(), createRelight: vi.fn(), createUpscale: vi.fn(),
    waitForRender: vi.fn(), panoramaJpeg: vi.fn(),
  },
}))

vi.mock('@/lib/compactStudio', async (orig) => ({
  ...(await orig<typeof import('@/lib/compactStudio')>()),
  useCompactStudio: () => screenKind.compact,
}))
vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: vi.fn().mockResolvedValue(ROOM),
  getRooms: vi.fn(() => Promise.resolve([ROOM])),
  listCatalogFurniture: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, per_page: 100 }),
  getCatalogFurniture: vi.fn(),
  updateRoom: vi.fn().mockResolvedValue({}),
  listRenders: vi.fn().mockResolvedValue([]),
  createRender: paid.createRender,
  createRelight: paid.createRelight,
  createUpscale: paid.createUpscale,
  waitForRender: paid.waitForRender,
}))
vi.mock('@/lib/panoramaSnap', () => ({ panoramaJpeg: paid.panoramaJpeg }))
vi.mock('../three-d/ThreeDCanvasScene', () => ({ ThreeDCanvasScene: () => null }))
vi.mock('@/components/studio/SurfaceRadialMenu', async (orig) => ({
  ...(await orig<typeof import('@/components/studio/SurfaceRadialMenu')>()),
  default: () => null,
}))
vi.mock('@/components/studio/QuarterArcMenu', () => ({ QuarterArcMenu: () => null }))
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
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ roomId: 'r1', name: 'Zal', roomType: 'mehmonxona' })
  useRoomMoveStore.getState().set(false)
  for (const f of Object.values(paid)) f.mockReset()
  paid.panoramaJpeg.mockResolvedValue(new Blob(['pano']))
  paid.createRender.mockResolvedValue({ job_id: 'j1' })
  paid.waitForRender.mockReturnValue(new Promise(() => {}))
  slot = document.createElement('div')
  document.body.appendChild(slot)
})
afterEach(() => { slot.remove() })

const noPaidCall = () => { for (const f of Object.values(paid)) expect(f).not.toHaveBeenCalled() }

describe.each([['phone', true], ['desktop', false]])('«✨ Render» in the camera list (%s)', (_name, compact) => {
  beforeEach(() => { screenKind.compact = compact })

  it('stands in «Rasm uchun» right after «Shu ko\'rinishni rasmga olish», saying it costs 1 credit', async () => {
    render(page(slot))
    fireEvent.click(await screen.findByRole('button', { name: i18n.t('studio.three_d.kameralar') }))
    const pics = within(screen.getByTestId('camera-list')).getByRole('group', { name: 'Rasm uchun' })
    const buttons = within(pics).getAllByRole('button')
    expect(buttons[0]).toHaveAccessibleName("Shu ko'rinishni rasmga olish")
    expect(buttons[1]).toHaveTextContent('Render')
    expect(buttons[1]).toHaveTextContent('1 kredit')
    // «Atrofga qarash» stays: the 360 camera for looking round, with no render.
    expect(within(pics).getByRole('button', { name: /Atrofga qarash/ })).toBeInTheDocument()
  })

  it('goes to the 360 camera and opens the render sheet, sending nothing; only the sheet\'s button renders', async () => {
    render(page(slot))
    fireEvent.click(await screen.findByRole('button', { name: i18n.t('studio.three_d.kameralar') }))
    fireEvent.click(screen.getByTestId('camera-list-render'))

    // The list closed, the sheet is open, and it is at the 360 camera (its button is not disabled).
    expect(screen.queryByTestId('camera-list')).toBeNull()
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Fotorealistik render')).toBeInTheDocument()
    const start = within(sheet).getByRole('button', { name: 'Render yaratish · 1 kredit' })
    expect(start).toBeEnabled()
    expect(within(sheet).queryByText(i18n.t('render.kamera_kerak'))).toBeNull()
    // The 360 camera is the one on: its own Render button stands in the camera row.
    expect(screen.getByRole('button', { name: 'Render — kredit sarflanadi', hidden: true })).toBeInTheDocument()

    await new Promise((r) => setTimeout(r, 20))
    noPaidCall()

    fireEvent.click(start)
    await waitFor(() => expect(paid.createRender).toHaveBeenCalledTimes(1))
    expect(paid.panoramaJpeg).toHaveBeenCalledTimes(1)
  })
})
