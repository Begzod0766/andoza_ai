import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WallpaperEditDialog } from './WallpaperEditDialog'
import type { Wallpaper } from '@/lib/api'

const api = vi.hoisted(() => ({ updateWallpaper: vi.fn() }))
vi.mock('@/lib/api', async () => {
  const real = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return { ...real, updateWallpaper: (...a: unknown[]) => api.updateWallpaper(...a) }
})

const wp = (over: Partial<Wallpaper> = {}): Wallpaper => ({
  id: 'w1', name: 'Asl oboy', kind: 'oboy', store_id: null, store_name: null, price_uzs: null,
  description: null, width_cm: 100, height_cm: null, total_length_m: null, url: 'https://x/w.jpg',
  content_type: 'image/jpeg', size_bytes: 1, created_at: '', status: 'approved', moderation_note: null,
  flattened: false, ...over,
})

function renderIt(w: Wallpaper) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <WallpaperEditDialog wallpaper={w} open onOpenChange={() => {}} stores={[]} onError={() => {}} />
    </QueryClientProvider>,
  )
}

beforeEach(() => api.updateWallpaper.mockReset())

// 2026-12-17: «Asl oboy», a shop photo lit in bands, quilted on the wall. The admin can even it out.
describe('admin wallpaper edit: «Fotoni tekislash»', () => {
  it('sends the switch when it was changed', async () => {
    api.updateWallpaper.mockResolvedValue(wp({ flattened: true }))
    renderIt(wp())
    fireEvent.click(screen.getByRole('switch', { name: 'Fotoni tekislash' }))
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateWallpaper).toHaveBeenCalledWith('w1', expect.objectContaining({ flattened: true })))
  })

  it('leaves it out when it was not touched', async () => {
    api.updateWallpaper.mockResolvedValue(wp())
    renderIt(wp({ flattened: true }))
    expect(screen.getByRole('switch', { name: 'Fotoni tekislash' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateWallpaper).toHaveBeenCalled())
    expect(api.updateWallpaper.mock.calls[0][1]).not.toHaveProperty('flattened')
  })
})
