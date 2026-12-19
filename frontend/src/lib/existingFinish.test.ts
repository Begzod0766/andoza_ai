import { describe, it, expect, vi, afterEach } from 'vitest'
import { RENO_STAGES } from '@/lib/phases'
import { stagedDesignState } from '@/lib/stageView'
import { DEFAULT_CEILING_DESIGN } from '@/lib/ceilingDesigns'
import type { DesignState } from '@/store/types'
import type { FinishAnalysis } from '@/lib/api/rooms'
import {
  fromAnalysis, coveringFor, effectiveDesignState, floorTypeFor, oldWallOf,
  isWallUntouched, FINISH_CONFIDENCE_MIN, canRestoreExistingFinish, safeHex, PANEL_JOINT_M, type ExistingFinish,
} from './existingFinish'

const stages = RENO_STAGES.map((s) => s.key)
const walls = ['A', 'B', 'C', 'D']

const analysis: FinishAnalysis = {
  source: 'photos',
  analyzed_at: '2026-12-10T10:00:00Z',
  walls: {
    A: { kind: 'oboy', color: '#C8B89A', accent_color: '#8A7A5C', confidence: 0.9 },
    B: { kind: 'tile', color: '#FFFFFF', tile_height_mm: 1500, confidence: 0.7 },
    C: { kind: 'paint', color: '#DDDDDD', confidence: 0.3 },
  },
  floor: { type: 'linoleum', color: '#7A5A3A', confidence: 0.8 },
}

const ef: ExistingFinish = {
  analyzedAt: '2026-12-10T10:00:00Z',
  walls: { ALL: { kind: 'paint', color: '#E0D8C8' }, B: { kind: 'oboy', color: '#C8B89A', accentColor: '#8A7A5C' } },
  floor: { type: 'parquet', color: '#9A6A3A' },
}

function base(over: Partial<DesignState> = {}): DesignState {
  return { wallCoverings: { ALL: { kind: 'plaster' } }, floorType: 'parquet', ...over }
}

afterEach(() => vi.restoreAllMocks())

describe('fromAnalysis', () => {
  it('fromAnalysis keeps only confident items', () => {
    expect(FINISH_CONFIDENCE_MIN).toBe(0.5)
    const out = fromAnalysis(analysis)
    expect(out.analyzedAt).toBe('2026-12-10T10:00:00Z')
    expect(out.walls).toEqual({
      A: { kind: 'oboy', color: '#C8B89A', accentColor: '#8A7A5C' },
      B: { kind: 'tile', color: '#FFFFFF', tileHeightMm: 1500 },
    })
    expect(out.floor).toEqual({ type: 'linoleum', color: '#7A5A3A' })
  })
  it('fromAnalysis with explicit selection', () => {
    const out = fromAnalysis(analysis, { walls: ['C'], floor: false })
    expect(out.walls).toEqual({ C: { kind: 'paint', color: '#DDDDDD' } })
    expect(out.floor).toBeUndefined()
  })
})

describe('coveringFor', () => {
  it('coveringFor maps paint/oboy/tile', () => {
    expect(coveringFor({ kind: 'paint', color: '#111111' })).toEqual({ kind: 'paint', color: '#111111' })
    expect(coveringFor({ kind: 'other', color: '#222222' })).toEqual({ kind: 'paint', color: '#222222' })
    expect(coveringFor({ kind: 'oboy', color: '#333333' })).toEqual({
      kind: 'oboy', patternId: 'tekstura', baseColor: '#333333', accentColor: '#333333',
    })
    expect(coveringFor({ kind: 'oboy', color: '#333333', accentColor: '#444444' })).toMatchObject({ accentColor: '#444444' })
    // jsdom has no canvas: a tile falls back to paint in its colour.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(coveringFor({ kind: 'tile', color: '#ABCDEF' })).toEqual({ kind: 'paint', color: '#ABCDEF' })
    // With a canvas: a baked tile up to its height, paint above.
    const ctx = { fillStyle: '', fillRect: vi.fn() }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,TILE')
    expect(coveringFor({ kind: 'tile', color: '#ABCDEF', tileHeightMm: 1200 })).toEqual({
      kind: 'texture', finish: 'tile', url: 'data:image/png;base64,TILE', color: '#ABCDEF',
      repeatX: 4, repeatY: 4, offsetX: 0, offsetY: 0, rotation: 0, tileHeightMm: 1200, aboveColor: '#F4F2EE',
    })
  })
  it('floorTypeFor: linoleum is laminate', () => {
    expect(floorTypeFor('linoleum')).toBe('laminate')
    expect(floorTypeFor('tile')).toBe('tile')
    expect(floorTypeFor('concrete')).toBe('concrete')
  })
  it('oldWallOf: own key, else ALL; untouched = untagged plaster', () => {
    expect(oldWallOf(ef, 'B')?.kind).toBe('oboy')
    expect(oldWallOf(ef, 'A')?.kind).toBe('paint')
    expect(isWallUntouched(undefined)).toBe(true)
    expect(isWallUntouched({ kind: 'plaster' })).toBe(true)
    expect(isWallUntouched({ kind: 'plaster', stage: 'suvoq' })).toBe(false)
    expect(isWallUntouched({ kind: 'paint', color: '#fff' })).toBe(false)
  })
})

describe('effectiveDesignState', () => {
  it('effectiveDesignState shows old finish on an untouched wall at full', () => {
    const ds = base({ existingFinish: ef })
    const out = effectiveDesignState(ds, 'full', stages, walls)
    expect(out.wallCoverings.A).toEqual({ kind: 'paint', color: '#E0D8C8' })
    expect(out.wallCoverings.ALL).toEqual({ kind: 'paint', color: '#E0D8C8' })
    expect(out.wallCoverings.B).toMatchObject({ kind: 'oboy', baseColor: '#C8B89A', accentColor: '#8A7A5C' })
    expect(ds.wallCoverings).toEqual({ ALL: { kind: 'plaster' } })
  })
  it('a new pick wins at full and removing it brings the old back', () => {
    const picked = base({ existingFinish: ef, wallCoverings: { ALL: { kind: 'plaster' }, A: { kind: 'paint', color: '#0000FF' } } })
    const out = effectiveDesignState(picked, 'full', stages, walls)
    expect(out.wallCoverings.A).toEqual({ kind: 'paint', color: '#0000FF' })
    expect(out.wallCoverings.C).toEqual({ kind: 'paint', color: '#E0D8C8' })
    const removed = { ...picked, wallCoverings: { ALL: { kind: 'plaster' as const } } }
    expect(effectiveDesignState(removed, 'full', stages, walls).wallCoverings.A).toEqual({ kind: 'paint', color: '#E0D8C8' })
  })
  it('at Suvoq an unstripped old finish shows even under a new pick', () => {
    const ds = base({ existingFinish: ef, wallCoverings: { ALL: { kind: 'plaster' }, A: { kind: 'paint', color: '#0000FF' } } })
    const out = effectiveDesignState(ds, 'suvoq', stages, walls)
    expect(out.wallCoverings.A).toEqual({ kind: 'paint', color: '#E0D8C8' })
    expect(out.wallCoverings.B).toMatchObject({ kind: 'oboy' })
    // At Bo'yoq the new pick shows.
    expect(effectiveDesignState(ds, 'boyoq', stages, walls).wallCoverings.A).toEqual({ kind: 'paint', color: '#0000FF' })
  })
  it('a ticked strip shows plaster at Demontaj', () => {
    const ds = base({ existingFinish: ef, demolition: { walls: { B: 'paint_wallpaper' } } })
    expect(effectiveDesignState(ds, 'demontaj', stages, walls).wallCoverings.B).toEqual({ kind: 'plaster' })
    expect(effectiveDesignState(ds, 'demontaj', stages, walls).wallCoverings.A).toEqual({ kind: 'paint', color: '#E0D8C8' })
    // From Suvoq on, the staged look (Suvoq's bare plaster).
    const suvoq = effectiveDesignState(ds, 'suvoq', stages, walls)
    expect(suvoq.wallCoverings.B).toEqual(stagedDesignState(ds, 'suvoq', stages).wallCoverings.ALL)
    // A strip on ALL strips every wall.
    const all = base({ existingFinish: ef, demolition: { walls: { ALL: 'paint_wallpaper' } } })
    const dem = effectiveDesignState(all, 'demontaj', stages, walls)
    for (const w of ['ALL', ...walls]) expect(dem.wallCoverings[w]).toEqual({ kind: 'plaster' })
  })
  it('floor: old floor until floorConfigured; hidden-floor stages show the old floor unless stripped', () => {
    const ds = base({ existingFinish: ef })
    const full = effectiveDesignState(ds, 'full', stages, walls)
    expect(full).toMatchObject({ floorType: 'parquet', floorConfigured: true, floorTexture: null, floorPattern: null, renderFloorColor: '#9A6A3A' })
    const early = effectiveDesignState(ds, 'suvoq', stages, walls)
    expect(early).toMatchObject({ floorConfigured: true, renderFloorColor: '#9A6A3A' })
    const stripped = base({ existingFinish: ef, demolition: { floor: 'board' } })
    const s = effectiveDesignState(stripped, 'suvoq', stages, walls)
    expect(s.floorConfigured).toBe(false)
    expect(s.renderFloorColor).toBeUndefined()
    const picked = base({ existingFinish: ef, floorConfigured: true, floorType: 'tile', floorTexture: 'x.jpg' })
    const p = effectiveDesignState(picked, 'pol', stages, walls)
    expect(p).toMatchObject({ floorType: 'tile', floorTexture: 'x.jpg' })
    expect(p.renderFloorColor).toBeUndefined()
    // Early stage, not stripped: the old floor even under a new pick.
    expect(effectiveDesignState(picked, 'quvurlar', stages, walls)).toMatchObject({ floorType: 'parquet', renderFloorColor: '#9A6A3A' })
  })
  it('a stale renderFloorColor never survives when the old floor is not drawn', () => {
    const picked = base({ existingFinish: ef, floorConfigured: true, floorType: 'tile', renderFloorColor: '#111111' })
    expect(effectiveDesignState(picked, 'full', stages, walls).renderFloorColor).toBeUndefined()
    const noFloor = base({ existingFinish: { analyzedAt: 'x', walls: ef.walls }, renderFloorColor: '#111111' })
    expect(effectiveDesignState(noFloor, 'full', stages, walls).renderFloorColor).toBeUndefined()
  })
  it('linoleum draws as laminate with its colour', () => {
    const ds = base({ existingFinish: { analyzedAt: 'x', walls: {}, floor: { type: 'linoleum', color: '#556677' } } })
    expect(effectiveDesignState(ds, 'full', stages, walls)).toMatchObject({ floorType: 'laminate', renderFloorColor: '#556677' })
  })
  it('no existingFinish → identical to stagedDesignState', () => {
    const ds = base({ wallCoverings: { ALL: { kind: 'paint', color: '#123456' } } })
    for (const v of ['full', 'suvoq', 'boyoq', 'pol', 'demontaj'] as const) {
      expect(effectiveDesignState(ds, v, stages, walls)).toEqual(stagedDesignState(ds, v, stages))
    }
    expect(effectiveDesignState(ds, 'full', stages, walls)).toBe(ds)
  })
})

describe('canRestoreExistingFinish (the ring\'s «Hozirgi holat»)', () => {
  it('only with an old finish for the target and a new pick on it', () => {
    expect(canRestoreExistingFinish(base(), 'A', walls)).toBe(false)
    const ds = base({ existingFinish: ef })
    expect(canRestoreExistingFinish(ds, 'A', walls)).toBe(false)
    expect(canRestoreExistingFinish(ds, 'floor', walls)).toBe(false)
    const picked = base({ existingFinish: ef, floorConfigured: true, wallCoverings: { ALL: { kind: 'plaster' }, A: { kind: 'paint', color: '#0000FF' } } })
    expect(canRestoreExistingFinish(picked, 'A', walls)).toBe(true)
    expect(canRestoreExistingFinish(picked, 'B', walls)).toBe(false)
    expect(canRestoreExistingFinish(picked, 'ALL', walls)).toBe(true)
    expect(canRestoreExistingFinish(picked, 'floor', walls)).toBe(true)
    const noFloor = { ...picked, existingFinish: { analyzedAt: 'x', walls: { B: ef.walls.B } } }
    expect(canRestoreExistingFinish(noFloor, 'floor', walls)).toBe(false)
    expect(canRestoreExistingFinish(noFloor, 'A', walls)).toBe(false)
  })
})

describe('safeHex', () => {
  it('a #rrggbb value as is (lower case), #rgb expanded, anything else the fallback', () => {
    expect(safeHex('#AABBCC')).toBe('#aabbcc')
    expect(safeHex('#abc')).toBe('#aabbcc')
    expect(safeHex('beige')).toBe('#cccccc')
    expect(safeHex('')).toBe('#cccccc')
  })
})

describe('floor and ceiling from scan frames (2026-12-11)', () => {
  const scanned: FinishAnalysis = {
    source: 'scan_frames',
    analyzed_at: '2026-12-11T10:00:00Z',
    walls: {},
    floor: { type: 'carpet', color: '#9A9A98', confidence: 0.8 },
    ceiling: { kind: 'grid', color: '#1C1C1C', confidence: 0.7 },
  }
  const withCeiling = (over: Partial<DesignState> = {}) => base({
    existingFinish: fromAnalysis(scanned), ceiling: { design: DEFAULT_CEILING_DESIGN }, ...over,
  })

  it('fromAnalysis keeps a confident ceiling, and only the picked one with `only`', () => {
    expect(fromAnalysis(scanned).ceiling).toEqual({ kind: 'grid', color: '#1C1C1C' })
    expect(fromAnalysis({ ...scanned, ceiling: { kind: 'plain', color: '#FFFFFF', confidence: 0.3 } }).ceiling).toBeUndefined()
    expect(fromAnalysis(scanned, { walls: [], floor: false }).ceiling).toBeUndefined()
    expect(fromAnalysis(scanned, { walls: [], floor: false, ceiling: true }).ceiling).toEqual({ kind: 'grid', color: '#1C1C1C' })
    // An analysis from before the ceiling existed.
    expect(fromAnalysis(analysis).ceiling).toBeUndefined()
  })
  it('carpet draws as a plain floor in its colour', () => {
    expect(floorTypeFor('carpet')).toBe('concrete')
    expect(effectiveDesignState(withCeiling(), 'full', stages, walls)).toMatchObject({ floorType: 'concrete', renderFloorColor: '#9A9A98' })
  })
  it('the old ceiling draws in its colour until a ceiling is designed', () => {
    const full = effectiveDesignState(withCeiling(), 'full', stages, walls)
    expect(full.ceiling).toEqual({ design: DEFAULT_CEILING_DESIGN, settings: { color: '#1C1C1C' } })
    // Before Bo'yoq the staged view has no ceiling design: the old one still shows.
    expect(effectiveDesignState(withCeiling(), 'suvoq', stages, walls).ceiling).toEqual(full.ceiling)
    // A designed ceiling (another profile, or a colour of its own) wins from Bo'yoq on.
    const designed = withCeiling({ ceiling: { design: 'border' } })
    expect(effectiveDesignState(designed, 'full', stages, walls).ceiling).toEqual({ design: 'border' })
    const painted = withCeiling({ ceiling: { design: DEFAULT_CEILING_DESIGN, settings: { color: '#FAFAFA' } } })
    expect(effectiveDesignState(painted, 'full', stages, walls).ceiling?.settings?.color).toBe('#FAFAFA')
    // …but not before Bo'yoq, where the new ceiling is not built yet.
    expect(effectiveDesignState(designed, 'suvoq', stages, walls).ceiling).toEqual(full.ceiling)
  })
  it('a stretch ceiling draws as the stretch design', () => {
    const ds = base({ existingFinish: { analyzedAt: 'x', walls: {}, ceiling: { kind: 'stretch', color: '#FFFFFF' } } })
    expect(effectiveDesignState(ds, 'full', stages, walls).ceiling).toEqual({ design: 'stretch', settings: { color: '#FFFFFF' } })
  })
  it('a two-level ceiling (f6bae692) draws as the two-level design and keeps its flag', () => {
    const tiered = { ...scanned, ceiling: { kind: 'plain' as const, color: '#F7F5F0', confidence: 0.8, tiered: true } }
    expect(fromAnalysis(tiered).ceiling).toEqual({ kind: 'plain', color: '#F7F5F0', tiered: true })
    // an older analysis (no flag) or a flat one: no flag at all
    expect(fromAnalysis(scanned).ceiling).not.toHaveProperty('tiered')
    const ds = base({ existingFinish: fromAnalysis(tiered) })
    expect(effectiveDesignState(ds, 'full', stages, walls).ceiling).toEqual({ design: 'double_layer', settings: { color: '#F7F5F0' } })
  })
  it('no old ceiling → the staged ceiling as before', () => {
    const ds = base({ existingFinish: ef, ceiling: { design: 'border' } })
    expect(effectiveDesignState(ds, 'full', stages, walls).ceiling).toEqual({ design: 'border' })
    expect(effectiveDesignState(ds, 'suvoq', stages, walls).ceiling).toBeUndefined()
  })
})

describe('wall patterns (#4, 2026-12-11)', () => {
  const stripesApi = {
    type: 'stripes' as const, accent_color: '#6B4A2E', accent_kind: 'wood' as const,
    accent_width_m: 0.6, spacing_m: 2, orientation: 'vertical' as const,
  }
  it('fromAnalysis carries the pattern; a wall without one has none', () => {
    const a: FinishAnalysis = {
      source: 'scan_frames', analyzed_at: '2026-12-11T12:00:00Z', floor: null,
      walls: {
        '0': { kind: 'other', color: '#C9C9C6', pattern: stripesApi, confidence: 0.8 },
        '1': { kind: 'paint', color: '#444444', confidence: 0.8 },
      },
    }
    const out = fromAnalysis(a)
    expect(out.walls['0']).toEqual({
      kind: 'other', color: '#C9C9C6',
      pattern: { type: 'stripes', accentColor: '#6B4A2E', accentKind: 'wood', accentWidthM: 0.6, spacingM: 2, orientation: 'vertical' },
    })
    expect(out.walls['1']).toEqual({ kind: 'paint', color: '#444444' })
  })
  it('coveringFor draws a pattern as a texture repeating every spacing_m', () => {
    const ctx = { fillStyle: '', fillRect: vi.fn(), globalAlpha: 1 }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,PAT')
    const pattern = { type: 'panels' as const, accentColor: '#111111', accentKind: 'other' as const, spacingM: 1.25, orientation: 'vertical' as const }
    expect(coveringFor({ kind: 'other', color: '#555555', pattern })).toEqual({
      kind: 'texture', url: 'data:image/png;base64,PAT', color: '#555555',
      repeatX: 0.8, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0,
    })
  })
  it('coveringFor: without a canvas a pattern falls back to paint; tile and oboy ignore it', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const pattern = { type: 'panels' as const, accentColor: '#111111', accentKind: 'other' as const, spacingM: 1.2, orientation: 'vertical' as const }
    expect(coveringFor({ kind: 'paint', color: '#555555', pattern })).toEqual({ kind: 'paint', color: '#555555' })
    expect(coveringFor({ kind: 'oboy', color: '#555555', pattern })).toMatchObject({ kind: 'oboy' })
  })
  // office 24fffda9 (2026-12-19): grey stone-look panels and silver decorative plaster
  it('fromAnalysis keeps a panel wall and decorative plaster with its pattern colour', () => {
    const a: FinishAnalysis = {
      source: 'scan_frames', analyzed_at: '2026-12-19T13:30:00Z',
      walls: {
        '5': { kind: 'panel', color: '#C8C8C4', confidence: 0.8 },
        '4': { kind: 'decor_plaster', color: '#D0D0D0', accent_color: '#EEEEEA', confidence: 0.9 },
      },
    }
    const out = fromAnalysis(a)
    expect(out.walls['5']).toEqual({ kind: 'panel', color: '#C8C8C4' })
    expect(out.walls['4']).toEqual({ kind: 'decor_plaster', color: '#D0D0D0', accentColor: '#EEEEEA' })
  })
  it('coveringFor draws a panel wall with its joints and decorative plaster as a texture', () => {
    const ctx = { fillStyle: '', fillRect: vi.fn(), globalAlpha: 1, beginPath: vi.fn(), ellipse: vi.fn(), fill: vi.fn() }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,TEX')
    const panel = coveringFor({ kind: 'panel', color: '#C8C8C4' })
    expect(panel).toMatchObject({ kind: 'texture', url: 'data:image/png;base64,TEX', color: '#C8C8C4' })
    expect((panel as { repeatX: number }).repeatX).toBeCloseTo(1 / PANEL_JOINT_M)
    // slats seen on a panel wall are drawn as its pattern
    const slats = { type: 'stripes' as const, accentColor: '#3B2A20', accentKind: 'wood' as const, accentWidthM: 0.1, spacingM: 0.2, orientation: 'vertical' as const }
    expect(coveringFor({ kind: 'panel', color: '#C8C8C4', pattern: slats })).toMatchObject({ kind: 'texture', repeatX: 5 })
    const plaster = coveringFor({ kind: 'decor_plaster', color: '#D0D0D0', accentColor: '#EEEEEA' })
    expect(plaster).toMatchObject({ kind: 'texture', url: 'data:image/png;base64,TEX', color: '#D0D0D0' })
  })
  it('coveringFor: without a canvas panel and decorative plaster are paint in their colour', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(coveringFor({ kind: 'panel', color: '#C8C8C5' })).toEqual({ kind: 'paint', color: '#C8C8C5' })
    expect(coveringFor({ kind: 'decor_plaster', color: '#D0D0D1' })).toEqual({ kind: 'paint', color: '#D0D0D1' })
  })
})
