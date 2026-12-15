/**
 * «Рассчитать» opens the estimate OVER the studio (?smeta=1), so the 3D scene underneath stays
 * mounted: going 3D → Smeta → 3D no longer loads the room's models, textures and camera again
 * (owner's list 2026-12-15, from the demo video). History back closes the estimate, and the old
 * /smeta/:roomId link still opens the estimate page on its own.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useRoomStore } from '@/store/roomStore'
import { useSmetaOverlay } from '@/lib/smetaOverlay'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))
vi.mock('@/pages/smeta/SmetaPage', () => ({
  default: ({ onClose }: { onClose?: () => void }) => (
    <div data-testid="smeta-page">
      smeta
      {onClose && <button onClick={onClose}>yopish</button>}
    </div>
  ),
}))

const server = {
  id: 'A', apartment_id: 'apt', name: 'Hammom', room_type: 'hammom', state: { name: 'Hammom' },
  updated_at: '2026-12-15T10:00:00Z', length: 3, width: 2, ceiling_height: 2.7, area: 6,
}
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: async () => structuredClone(server),
  updateRoom: async () => structuredClone(server),
}))

import StudioPage from '../StudioPage'

let mounts = 0
let unmounts = 0
/** Stands in for ThreeDPage: counts how often the scene is mounted and torn down. */
function Scene() {
  const { openSmeta } = useSmetaOverlay()
  useEffect(() => {
    mounts++
    return () => { unmounts++ }
  }, [])
  return <button onClick={openSmeta}>Рассчитать</button>
}

let go: ReturnType<typeof useNavigate> = () => {}
let where = ''
function Probe() {
  go = useNavigate()
  const loc = useLocation()
  where = loc.pathname + loc.search
  return null
}

function renderApp(entry = '/studio/A/ichkarida') {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/projects', entry]} initialIndex={1}>
        <Probe />
        <Routes>
          <Route path="/projects" element={<p>projects</p>} />
          <Route path="/studio/:roomId" element={<StudioPage />}>
            <Route path="ichkarida" element={<Scene />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  mounts = 0
  unmounts = 0
  localStorage.clear()
  useRoomStore.getState().resetRoom()
})

describe('the estimate over the studio', () => {
  it('opens over the scene and closes again without unmounting it', async () => {
    renderApp()
    fireEvent.click(await screen.findByText('Рассчитать'))
    expect(await screen.findByTestId('smeta-page')).toBeInTheDocument()
    expect(where).toBe('/studio/A/ichkarida?smeta=1')
    // The studio under it is hidden, not taken down.
    expect(screen.getByTestId('studio-root')).toHaveAttribute('aria-hidden', 'true')

    fireEvent.click(screen.getByText('yopish'))
    await waitFor(() => expect(screen.queryByTestId('smeta-page')).not.toBeInTheDocument())
    expect(where).toBe('/studio/A/ichkarida')
    expect(screen.getByTestId('studio-root')).not.toHaveAttribute('aria-hidden')
    expect(mounts).toBe(1)
    expect(unmounts).toBe(0)
  })

  it('history back (the phone\'s back) closes the estimate and stays in the studio', async () => {
    renderApp()
    fireEvent.click(await screen.findByText('Рассчитать'))
    await screen.findByTestId('smeta-page')

    act(() => go(-1))
    await waitFor(() => expect(screen.queryByTestId('smeta-page')).not.toBeInTheDocument())
    expect(where).toBe('/studio/A/ichkarida')
    expect(screen.getByText('Рассчитать')).toBeInTheDocument()
    expect(mounts).toBe(1)
    expect(unmounts).toBe(0)
  })

  it('a link that already carries ?smeta=1 closes to the studio instead of leaving it', async () => {
    renderApp('/studio/A/ichkarida?smeta=1')
    await screen.findByTestId('smeta-page')
    fireEvent.click(screen.getByText('yopish'))
    await waitFor(() => expect(screen.queryByTestId('smeta-page')).not.toBeInTheDocument())
    expect(where).toBe('/studio/A/ichkarida')
    expect(screen.getByText('Рассчитать')).toBeInTheDocument()
  })
})

describe('the old /smeta/:roomId link', () => {
  it('is still a route of its own', async () => {
    const { router } = await import('@/router')
    const paths = (router.routes[0].children ?? []).map((r) => r.path)
    expect(paths).toContain('/smeta/:roomId')
  })
})
