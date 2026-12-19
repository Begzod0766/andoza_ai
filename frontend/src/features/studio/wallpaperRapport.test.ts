import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import { wallpaperRepeatX } from '@/lib/shopSurfaceTexture'

vi.mock('@/lib/shopSurfaceTexture', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopSurfaceTexture')>()),
  loadImageAspect: vi.fn(async () => 1),
}))

import { applyWallpaperRapport } from './wallpaperRapport'

const paper = (url: string, repeatY = 1) => ({
  kind: 'texture' as const, url, color: '#ffffff', repeatX: wallpaperRepeatX(53), repeatY, offsetX: 0, offsetY: 0, rotation: 0,
})

describe('applyWallpaperRapport', () => {
  beforeEach(() => {
    const s = useRoomStore.getState()
    s.setWallCovering('ALL', paper('/p.jpg'))
    s.setWallCovering('B', paper('/other.jpg'))
    s.setWallCovering('C', paper('/p.jpg', 2))
  })

  it('sets the repeat height on the walls still showing the paper as put on', async () => {
    await applyWallpaperRapport('/p.jpg', 53, 64)
    const c = useRoomStore.getState().designState.wallCoverings
    expect(c.ALL.kind === 'texture' && c.ALL.repeatX * c.ALL.repeatY).toBeCloseTo(100 / 64)
    // Another paper, and one the user stretched, are left alone.
    expect(c.B).toMatchObject({ url: '/other.jpg', repeatY: 1 })
    expect(c.C).toMatchObject({ repeatY: 2 })
  })

  it('does nothing without a rapport', async () => {
    await applyWallpaperRapport('/p.jpg', 53, null)
    expect(useRoomStore.getState().designState.wallCoverings.ALL).toMatchObject({ repeatY: 1 })
  })
})
