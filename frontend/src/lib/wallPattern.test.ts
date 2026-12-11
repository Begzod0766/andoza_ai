import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  patternBands, patternTextureUrl, patternSwatch, defaultPattern, clampPattern, PANEL_JOINT_M,
  type WallPattern,
} from './wallPattern'

const stripes: WallPattern = {
  type: 'stripes', accentColor: '#6B4A2E', accentKind: 'wood', accentWidthM: 0.6, spacingM: 2, orientation: 'vertical',
}
const panels: WallPattern = {
  type: 'panels', accentColor: '#222222', accentKind: 'other', spacingM: 1.2, orientation: 'vertical',
}

afterEach(() => vi.restoreAllMocks())

describe('patternBands', () => {
  it('a stripe sits in the middle of its period', () => {
    expect(patternBands(stripes)).toEqual([{ offsetM: 0.7, widthM: 0.6 }])
  })
  it('a panel has one joint at its edge', () => {
    expect(patternBands(panels)).toEqual([{ offsetM: 0, widthM: PANEL_JOINT_M }])
  })
})

describe('patternTextureUrl', () => {
  it('is empty without a canvas (jsdom)', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(patternTextureUrl('#C9C9C6', stripes)).toBe('')
  })
  it('paints the base, then the strip across the period, as a data URL', () => {
    const ctx = { fillStyle: '', fillRect: vi.fn(), globalAlpha: 1 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,P')
    expect(patternTextureUrl('#C9C9C1', { ...stripes, accentKind: 'paint' })).toBe('data:image/png;base64,P')
    const calls = ctx.fillRect.mock.calls
    // 2 m period at 128 px/m = 256 px square; base first, then the 0.6 m strip from 0.7 m.
    expect(calls[0]).toEqual([0, 0, 256, 256])
    expect(calls[1]).toEqual([90, 0, 77, 256])
  })
  it('horizontal stripes run across the width', () => {
    const ctx = { fillStyle: '', fillRect: vi.fn(), globalAlpha: 1 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,H')
    patternTextureUrl('#C9C9C2', { ...stripes, accentKind: 'paint', orientation: 'horizontal' })
    expect(ctx.fillRect.mock.calls[1]).toEqual([0, 90, 256, 77])
  })
})

describe('patternSwatch', () => {
  it('a CSS gradient of base and accent', () => {
    const css = patternSwatch('#C9C9C6', stripes)
    expect(css).toContain('linear-gradient')
    expect(css).toContain('#C9C9C6')
    expect(css).toContain('#6B4A2E')
  })
})

describe('defaultPattern / clampPattern', () => {
  it('stripes start as wood strips 0.5 m every 1.5 m, panels 1.2 m wide', () => {
    expect(defaultPattern('stripes', '#C9C9C6')).toMatchObject({ accentKind: 'wood', accentWidthM: 0.5, spacingM: 1.5, orientation: 'vertical' })
    const p = defaultPattern('panels', '#C9C9C6')
    expect(p).toMatchObject({ type: 'panels', spacingM: 1.2 })
    expect(p.accentWidthM).toBeUndefined()
  })
  it('keeps spacing in 0.1–6 m and a strip narrower than its period', () => {
    expect(clampPattern({ ...stripes, spacingM: 40 }).spacingM).toBe(6)
    expect(clampPattern({ ...stripes, spacingM: 0 }).spacingM).toBe(0.1)
    expect(clampPattern({ ...stripes, accentWidthM: 3, spacingM: 1 }).accentWidthM).toBe(0.99)
    expect(clampPattern({ ...stripes, accentWidthM: 0 }).accentWidthM).toBe(0.02)
  })
})
