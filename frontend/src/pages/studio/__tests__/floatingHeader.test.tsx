import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { StudioContext } from '../ThreeDPage'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return {
    StudioMenu: React.forwardRef(({ children, onOpenChange }: { children: React.ReactNode; onOpenChange?: (o: boolean) => void }, _ref) => (
      <div><button type="button" onClick={() => onOpenChange?.(true)}>menu-open</button>{children}</div>
    )),
  }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: vi.fn().mockResolvedValue({ id: 'r1', apartment_id: 'a1', name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 }),
}))

import StudioPage from '../StudioPage'

/** A studio tab that asks for the floating header, as the live 3D view does. */
function SceneTab() {
  const { setOverlayHeader } = useOutletContext<StudioContext>()
  useEffect(() => {
    setOverlayHeader?.(true)
    return () => setOverlayHeader?.(false)
  }, [setOverlayHeader])
  return <p>scene</p>
}

function renderAt(url: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/studio/:roomId" element={<StudioPage />}>
            <Route index element={<SceneTab />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

/** A browser window as wide (or narrow) as a phone: matchMedia answers the compact query. */
function stubPhoneWidth(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

describe('the studio header over the 3D view', () => {
  it('floats over it with no background inside the native app', async () => {
    renderAt('/studio/r1?app=1')
    await screen.findByText('scene')
    const header = document.querySelector('header')!
    await waitFor(() => expect(header.className).toContain('absolute'))
    expect(header.className).not.toContain('bg-card')
  })

  it('floats in a phone-width browser too', async () => {
    stubPhoneWidth(true)
    renderAt('/studio/r1')
    await screen.findByText('scene')
    await waitFor(() => expect(document.querySelector('header')!.className).toContain('absolute'))
  })

  // 2026-12-06: the studio is the phone's layout on every width.
  it('floats in a wide browser too', async () => {
    stubPhoneWidth(false)
    renderAt('/studio/r1')
    await screen.findByText('scene')
    await waitFor(() => expect(document.querySelector('header')!.className).toContain('absolute'))
  })

  // Spec 2026-12-01: on a phone's 3D view undo/redo stand at the foot (ThreeDPage), under the thumb.
  it('floating_no_header_undo: the floating header leaves undo to the 3D view\'s bottom row', async () => {
    stubPhoneWidth(true)
    renderAt('/studio/r1')
    await screen.findByText('scene')
    await waitFor(() => expect(document.querySelector('header [data-tour="undo"]')).toBeNull())
    expect(document.querySelector('header [data-tour="help"]')).not.toBeNull()
  })

  it('wide_header_undo: a wide browser leaves undo to the 3D view\'s bottom row too', async () => {
    stubPhoneWidth(false)
    renderAt('/studio/r1')
    await screen.findByText('scene')
    await waitFor(() => expect(document.querySelector('header [data-tour="undo"]')).toBeNull())
  })

  it('floating_slot_passes_taps: the header\'s middle slot lets taps through to the scene', async () => {
    stubPhoneWidth(true)
    renderAt('/studio/r1')
    await screen.findByText('scene')
    const slot = document.querySelector('header [data-testid="header-tab-slot"]') as HTMLElement
    await waitFor(() => expect(slot.className).toContain('!pointer-events-none'))
    expect(slot.className).toContain('[&>*]:pointer-events-auto')
  })
  // Prod QA #453 (master): an open list stands over every label the 3D floats (drei <Html>, z up
  // to 210) and under the tour (z 300). On a phone the stage and room-kind lists are rows of the ⋮
  // menu now, so the floating header rises while the menu is open.
  it('floating_menu_over_labels: the open ⋮ menu lifts the floating header over the 3D labels', async () => {
    stubPhoneWidth(true)
    renderAt('/studio/r1')
    await screen.findByText('scene')
    const header = document.querySelector('header')!
    const z = () => Number(/(?:^|\s)z-\[(\d+)\]/.exec(header.className)?.[1] ?? /(?:^|\s)z-(\d+)/.exec(header.className)?.[1])
    expect(z()).toBeLessThan(90)
    fireEvent.click(screen.getByRole('button', { name: 'menu-open' }))
    expect(z()).toBeGreaterThan(210)
    expect(z()).toBeLessThan(300)
  })
})
