/** Exploring's borrowed lock and a saved still's object URL (useRenderCapture), driven through ThreeDPage. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { StudioContext } from '../../ThreeDPage'
import { RENDER_ASPECTS, type RenderAspect } from '@/lib/roomCameras'
import { useRoomStore } from '@/store/roomStore'
import { useViewLockStore } from '@/store/viewLockStore'

const seen = vi.hoisted(() => ({
  explore: (() => {}) as (next: 'top' | 'walk') => void,
  capture: (() => {}) as (canvas: HTMLCanvasElement, aspect: unknown, free?: boolean) => void,
  still: null as { url: string; filename: string } | null,
  closeStill: () => {},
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
vi.mock('../ThreeDCanvasScene', () => ({
  ThreeDCanvasScene: (p: { onViewCaptured: typeof seen.capture }) => { seen.capture = p.onViewCaptured; return null },
}))
vi.mock('../DesignPanelDock', () => ({ DesignPanelDock: () => null }))
vi.mock('../ThreeDOverlaySheets', () => ({ ThreeDOverlaySheets: () => null }))
vi.mock('@/components/studio/RenderSheet', () => ({
  RenderSheet: (p: { onExplore: typeof seen.explore }) => { seen.explore = p.onExplore; return null },
}))
vi.mock('@/components/studio/ViewStillSheet', async (orig) => ({
  ...(await orig<typeof import('@/components/studio/ViewStillSheet')>()),
  ViewStillSheet: (p: { still: typeof seen.still; onClose: () => void }) => { seen.still = p.still; seen.closeStill = p.onClose; return null },
}))

import ThreeDPage from '../../ThreeDPage'

const ROOM = { id: 'r1', apartment_id: null, name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 }
const show = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/studio/r1']}>
      <Routes>
        <Route path="/studio/:roomId" element={<Outlet context={{ room: ROOM, onSave: async () => {}, roomReady: true } as unknown as StudioContext} />}>
          <Route index element={<ThreeDPage />} />
        </Route>
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
const locked = () => useViewLockStore.getState().locked

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('studio.tour.v4.done', '1')
  useRoomStore.getState().resetRoom()
  useViewLockStore.setState({ locked: false })
})
afterEach(() => {
  useViewLockStore.setState({ locked: false })
  vi.unstubAllGlobals()
})

describe.each(['top', 'walk'] as const)('exploring (%s)', (mode) => {
  it('locks the view while it lasts and gives the lock back', () => {
    const view = show()
    act(() => seen.explore(mode))
    expect(locked()).toBe(true)
    act(() => view.getByRole('button', { name: i18n.t('renderExperience.exit') }).click())
    expect(locked()).toBe(false)
  })

  it('leaves a lock the user had set', () => {
    useViewLockStore.setState({ locked: true })
    const view = show()
    act(() => seen.explore(mode))
    act(() => view.getByRole('button', { name: i18n.t('renderExperience.exit') }).click())
    expect(locked()).toBe(true)
  })
})

it('a still\'s object URL is revoked when its sheet closes, not before', () => {
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => 'blob:still-1', revokeObjectURL }))
  show()
  const canvas = { toBlob: (done: (b: Blob) => void) => done(new Blob(['png'])) } as unknown as HTMLCanvasElement
  act(() => seen.capture(canvas, RENDER_ASPECTS[0] as RenderAspect, true))
  expect(seen.still?.url).toBe('blob:still-1')
  expect(seen.still?.filename).toMatch(/^Zal-view-/)
  expect(revokeObjectURL).not.toHaveBeenCalled()
  act(() => seen.closeStill())
  expect(seen.still).toBeNull()
  expect(revokeObjectURL.mock.calls).toEqual([['blob:still-1']])
})
