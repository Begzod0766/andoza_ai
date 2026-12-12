import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  chevronTile, clampPattern, defaultPattern, diagonalTile, patternSwatch, patternTexture, tilePxPerM,
  type WallPattern,
} from './wallPattern'
import { decalPlacement, muralDecal, muralFacets } from './wallMural'
import { coveringFor, effectiveDesignState, fromAnalysis, type ExistingFinish } from './existingFinish'
import type { FinishAnalysis } from './api/rooms'
import type { DesignState } from '@/store/types'

afterEach(() => vi.restoreAllMocks())

const diag: WallPattern = {
  type: 'diagonal', accentColor: '#1A1A1A', accentKind: 'paint', accentWidthM: 0.35, spacingM: 1.2,
  angleDeg: 40, secondColor: '#F2C94C', orientation: 'vertical',
}
const chevron: WallPattern = {
  type: 'chevron', accentColor: '#1A1A1A', accentKind: 'paint', spacingM: 0.45, bandTopM: 0.05,
  bandHeightM: 0.45, points: 'right', orientation: 'vertical',
}

/** A canvas 2D context that records what is drawn. */
function fakeCanvas() {
  const ctx = {
    fillStyle: '', fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    closePath: vi.fn(), fill: vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,D')
  return ctx
}

describe('diagonalTile (pure)', () => {
  it('one period wide and high: spacing / sin and spacing / cos of the angle', () => {
    const t = diagonalTile(diag)
    const a = (40 * Math.PI) / 180
    expect(t.widthM).toBeCloseTo(1.2 / Math.sin(a), 6)
    expect(t.heightM).toBeCloseTo(1.2 / Math.cos(a), 6)
    expect(t.mirrored).toBe(false)
    // The stripe's height straight up is its width over cos; the second colour half a period up.
    expect(t.bands).toHaveLength(2)
    expect(t.bands[0]).toMatchObject({ color: '#1A1A1A', y0M: 0 })
    expect(t.bands[0].riseM).toBeCloseTo(0.35 / Math.cos(a), 6)
    expect(t.bands[1].color).toBe('#F2C94C')
    expect(t.bands[1].y0M).toBeCloseTo(t.heightM / 2, 6)
  })
  it('the edge climbs one tile height over one tile width, so the tile repeats seamlessly', () => {
    const t = diagonalTile(diag)
    expect(t.heightM / t.widthM).toBeCloseTo(Math.tan((40 * Math.PI) / 180), 6)
  })
  it('a negative angle mirrors; the size is clamped to 15–75°; one colour has one band', () => {
    expect(diagonalTile({ ...diag, angleDeg: -40 }).mirrored).toBe(true)
    const steep = diagonalTile({ ...diag, angleDeg: 89, secondColor: undefined })
    expect(steep.heightM / steep.widthM).toBeCloseTo(Math.tan((75 * Math.PI) / 180), 6)
    expect(steep.bands).toHaveLength(1)
  })
})

describe('chevronTile (pure)', () => {
  it('one arrow wide, the wall high, the band below the ceiling', () => {
    const t = chevronTile(chevron, 3.17)
    expect(t).toMatchObject({ widthM: 0.45, heightM: 3.17, bandTopM: 0.05, bandHeightM: 0.45, mirrored: false })
    const ys = t.arrow.map(([, y]) => y)
    expect(Math.max(...ys)).toBeCloseTo(3.12, 6)
    expect(Math.min(...ys)).toBeCloseTo(2.67, 6)
    // A 45° arrow: its tip half the band's height past the half-period.
    expect(Math.max(...t.arrow.map(([x]) => x))).toBeCloseTo(0.45, 6)
  })
  it('keeps the band on the wall and defaults the height without one', () => {
    expect(chevronTile({ ...chevron, bandTopM: 9 }, 2.7).bandTopM).toBeCloseTo(2.25, 6)
    expect(chevronTile(chevron, 0).heightM).toBe(2.7)
    expect(chevronTile({ ...chevron, points: 'left' }).mirrored).toBe(true)
  })
})

describe('patternTexture', () => {
  it('null without a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(patternTexture('#1E9BD7', { ...diag, spacingM: 1.11 })).toBeNull()
  })
  it('a diagonal: the base, then each band drawn at four shifts; size from the pixels', () => {
    const ctx = fakeCanvas()
    const tex = patternTexture('#1E9BD7', { ...diag, spacingM: 1.13 })!
    expect(tex.url).toBe('data:image/png;base64,D')
    const t = diagonalTile({ ...diag, spacingM: 1.13 })
    expect(tex.widthM).toBeCloseTo(t.widthM, 2)
    expect(tex.heightM).toBeCloseTo(t.heightM, 2)
    expect(ctx.fillRect).toHaveBeenCalledTimes(1)
    expect(ctx.fill).toHaveBeenCalledTimes(8)
  })
  it('a chevron tile is the wall high: two arrows (one wrapped), memoised per height', () => {
    const ctx = fakeCanvas()
    const tex = patternTexture('#F2C94C', chevron, 3.17)!
    expect(tex.heightM).toBeCloseTo(3.17, 2)
    expect(tex.widthM).toBeCloseTo(0.45, 2)
    expect(ctx.fill).toHaveBeenCalledTimes(2)
    patternTexture('#F2C94C', chevron, 3.17)
    expect(ctx.fill).toHaveBeenCalledTimes(2)
    expect(patternTexture('#F2C94C', chevron, 2.7)!.heightM).toBeCloseTo(2.7, 2)
  })
  it('stays within 2048 px a side', () => {
    expect(tilePxPerM(1, 2)).toBe(128)
    expect(tilePxPerM(1, 32) * 32).toBe(2048)
  })
})

describe('clampPattern / defaultPattern for the new types', () => {
  it('a diagonal keeps its angle sign and fits two strips in a period', () => {
    const c = clampPattern({ ...diag, angleDeg: -88, accentWidthM: 0.9 })
    expect(c.angleDeg).toBe(-75)
    expect(c.accentWidthM).toBe(0.59)
    expect(clampPattern({ ...diag, secondColor: undefined, accentWidthM: 0.9 }).accentWidthM).toBe(0.9)
  })
  it('a chevron band is 0.1–1.5 m; stripe fields are dropped', () => {
    const c = clampPattern({ ...chevron, bandHeightM: 4, bandTopM: -1, accentWidthM: 0.3, angleDeg: 30 })
    expect(c).toMatchObject({ bandHeightM: 1.5, bandTopM: 0, points: 'right' })
    expect(c.accentWidthM).toBeUndefined()
    expect(c.angleDeg).toBeUndefined()
    expect(defaultPattern('chevron', '#F2C94C')).toMatchObject({ bandHeightM: 0.4, points: 'right' })
    expect(defaultPattern('diagonal', '#1E9BD7')).toMatchObject({ angleDeg: 45 })
  })
  it('swatches', () => {
    expect(patternSwatch('#1E9BD7', diag)).toContain('repeating-linear-gradient(140deg')
    expect(patternSwatch('#F2C94C', chevron)).toContain('#1A1A1A')
  })
})

describe('mural decal', () => {
  it('decalPlacement: centre from the wall centre (x right, y up), clipped', () => {
    expect(decalPlacement({ x: 0.55, y: 0.15, w: 0.3, h: 0.5 }, 6, 3)).toEqual({
      cxM: expect.closeTo(1.2, 6), cyM: expect.closeTo(0.3, 6), wM: expect.closeTo(1.8, 6), hM: 1.5,
    })
    expect(decalPlacement({ x: 0.9, y: 0, w: 0.3, h: 2 }, 6, 3)).toMatchObject({
      cxM: expect.closeTo(2.1, 6), wM: expect.closeTo(1.8, 6), hM: 3,
    })
  })
  it('muralFacets: fixed, every colour index in range', () => {
    const a = muralFacets(4)
    expect(a).toEqual(muralFacets(4))
    expect(a.every((f) => f.color >= 0 && f.color < 4)).toBe(true)
  })
  it('muralDecal: the crop with the colours as its fallback; none without either', () => {
    fakeCanvas()
    const m = { x: 0.5, y: 0.1, width: 0.3, height: 0.5, colors: ['#E63946', '#2A9D8F'] }
    expect(muralDecal({ ...m, imageUrl: 'https://cdn.test/x.jpg' })).toEqual({
      url: 'https://cdn.test/x.jpg', fallbackUrl: 'data:image/png;base64,D', x: 0.5, y: 0.1, w: 0.3, h: 0.5,
    })
    expect(muralDecal(m)!.url).toBe('data:image/png;base64,D')
    vi.restoreAllMocks()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(muralDecal({ ...m, colors: ['#010101'] })).toBeNull()
  })
})

describe('existing finish with decor', () => {
  const analysis: FinishAnalysis = {
    source: 'scan_frames', analyzed_at: '2026-12-12T06:34:54Z', floor: null,
    walls: {
      '2': { kind: 'paint', color: '#F2C94C', confidence: 0.9, pattern: {
        type: 'chevron', accent_color: '#1A1A1A', accent_kind: 'paint', spacing_m: 0.45,
        band_top_m: 0.05, band_height_m: 0.45, points: 'right' } },
      '3': { kind: 'paint', color: '#1E9BD7', confidence: 0.9, pattern: {
        type: 'diagonal', accent_color: '#1A1A1A', accent_kind: 'paint', accent_width_m: 0.35,
        spacing_m: 1.2, angle_deg: 40, second_color: '#F2C94C' } },
      '0': { kind: 'paint', color: '#F2C94C', confidence: 0.9, mural: {
        x: 0.55, y: 0.15, width: 0.3, height: 0.5, colors: ['#E63946'], image_key: 'k', image_url: 'https://cdn.test/x.jpg' } },
    },
  }

  it('fromAnalysis carries the new fields', () => {
    const ef = fromAnalysis(analysis)
    expect(ef.walls['2'].pattern).toEqual({
      type: 'chevron', accentColor: '#1A1A1A', accentKind: 'paint', spacingM: 0.45, orientation: 'vertical',
      bandTopM: 0.05, bandHeightM: 0.45, points: 'right',
    })
    expect(ef.walls['3'].pattern).toMatchObject({ type: 'diagonal', angleDeg: 40, secondColor: '#F2C94C', accentWidthM: 0.35 })
    expect(ef.walls['0'].mural).toEqual({ x: 0.55, y: 0.15, width: 0.3, height: 0.5, colors: ['#E63946'], imageUrl: 'https://cdn.test/x.jpg' })
  })

  it('an old analysis (no mural, stripes only) reads as before', () => {
    const old: FinishAnalysis = { source: 'scan_frames', analyzed_at: 'x', floor: null, walls: {
      '4': { kind: 'paint', color: '#00BFFF', confidence: 0.9, pattern: {
        type: 'stripes', accent_color: '#FFFF00', accent_kind: 'paint', accent_width_m: 0.1, spacing_m: 0.9, orientation: 'vertical' } },
    } }
    expect(fromAnalysis(old).walls['4']).toEqual({ kind: 'paint', color: '#00BFFF', pattern: {
      type: 'stripes', accentColor: '#FFFF00', accentKind: 'paint', accentWidthM: 0.1, spacingM: 0.9, orientation: 'vertical' } })
  })

  it('coveringFor: a chevron tile is the wall high; a mural rides on any kind as a decal', () => {
    fakeCanvas()
    const ef = fromAnalysis(analysis)
    const c = coveringFor(ef.walls['2'], { wallHeightM: 3.17 })
    expect(c).toMatchObject({ kind: 'texture', color: '#F2C94C', repeatY: 1 })
    expect(c.kind === 'texture' && 1 / c.repeatX).toBeCloseTo(0.45, 2)
    expect(coveringFor(ef.walls['0'])).toMatchObject({ kind: 'paint', decals: [{ url: 'https://cdn.test/x.jpg', x: 0.55 }] })
    expect(coveringFor(ef.walls['0'], { mural: false }).decals).toBeUndefined()
  })

  it('effectiveDesignState: the mural only on its own wall, never from "ALL"', () => {
    fakeCanvas()
    const mural = { x: 0.1, y: 0.1, width: 0.3, height: 0.3, colors: ['#E63946'] }
    const ef: ExistingFinish = { analyzedAt: 'x', walls: {
      ALL: { kind: 'paint', color: '#F2C94C', mural }, '0': { kind: 'paint', color: '#F2C94C', mural },
    } }
    const ds = { wallCoverings: {}, existingFinish: ef } as unknown as DesignState
    const out = effectiveDesignState(ds, 'full', [], ['0', '1'], 3.17)
    expect(out.wallCoverings['0'].decals).toHaveLength(1)
    expect(out.wallCoverings['1'].decals).toBeUndefined()
    expect(out.wallCoverings.ALL.decals).toBeUndefined()
  })
})

describe('the 3D keeps the decal through its per-wall shading', () => {
  it('shadeCovering carries decals on paint', async () => {
    const { shadeCovering } = await import('@/pages/studio/three-d/helpers')
    const decals = [{ url: 'u', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }]
    const out = shadeCovering({ kind: 'paint', color: '#F2C94C', decals }, 0.9)
    expect(out.decals).toBe(decals)
    expect(shadeCovering({ kind: 'paint', color: '#F2C94C' }, 0.9).decals).toBeUndefined()
  })
})
