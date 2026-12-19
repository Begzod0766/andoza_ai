import { describe, it, expect, vi } from 'vitest'
import type { FinishAnalysis, ScanCheck } from '@/lib/api/rooms'
import type { RoomGeometry } from '@/store/types'
import type { ExistingFinish } from '@/lib/existingFinish'
import { applyCheckAnswer, checkKey, findCheckedOpening, openChecks, type CheckStore } from '../scanChecks'

const window: ScanCheck = {
  code: 'window_floor_to_ceiling', status: 'unconfirmed', stage: 'geometry',
  target: { type: 'opening', wall_id: '1', element_id: 'api-id', kind: 'deraza' },
  values: { width_m: 2.533, height_m: 2.344, sill_m: 0, ceiling_m: 2.51 },
}
const tile: ScanCheck = {
  code: 'tile_in_dry_room', status: 'unconfirmed', stage: 'finish',
  target: { type: 'wall_finish', wall_id: '2' }, values: { room_type: 'mehmonxona', kind: 'tile' },
}

const el = (id: string, type: 'deraza' | 'eshik', width: number, height: number) =>
  ({ id, type, width, height, sill_height: 0, position: 300 })

const geometry: RoomGeometry = {
  walls: [
    { id: '0', length: 4850, elements: [el('d', 'eshik', 920, 2050)] },
    { id: '1', length: 3350, elements: [el('small', 'deraza', 900, 1400), el('big', 'deraza', 2530, 2340)] },
    { id: '2', length: 4850, elements: [] },
  ],
}

function store(ef: ExistingFinish | null = null): CheckStore {
  return {
    geometry, designState: { existingFinish: ef },
    removeElement: vi.fn(), updateElement: vi.fn(), setExistingFinish: vi.fn(),
  }
}

describe('openChecks', () => {
  it('keeps the unconfirmed checks of a known kind', () => {
    const answered = { ...tile, status: 'answered', answer: 'oboy' }
    const unknown = { ...tile, code: 'something_new' }
    expect(openChecks([window, answered, unknown, tile])).toEqual([window, tile])
    expect(openChecks(undefined)).toEqual([])
  })

  it('gives each check a key of its own', () => {
    expect(checkKey(window)).toBe('window_floor_to_ceiling:1:api-id')
    expect(checkKey(tile)).toBe('tile_in_dry_room:2:')
  })
})

describe('findCheckedOpening', () => {
  it('finds the window of that size on the check wall (Studio ids are its own)', () => {
    expect(findCheckedOpening(geometry, window)?.id).toBe('big')
  })

  it('takes the wall only window, and none when the wall has none', () => {
    const one = { walls: [{ id: '1', length: 3000, elements: [el('only', 'deraza', 1000, 1000)] }] }
    expect(findCheckedOpening(one, window)?.id).toBe('only')
    expect(findCheckedOpening(geometry, { ...window, target: { ...window.target, wall_id: '2' } })).toBeNull()
  })
})

describe('applyCheckAnswer', () => {
  it('a curtain takes the window away', () => {
    const st = store()
    expect(applyCheckAnswer(st, window, 'curtain', null)).toBe(true)
    expect(st.removeElement).toHaveBeenCalledWith('1', 'big')
  })

  // The office daa356c3 (2026-12-19): the curtain over the window wall read as a 3.35 m window off
  // the floor. «Parda» leaves the real, narrower window behind it, centred where the curtain was.
  const curtain: ScanCheck = {
    code: 'window_floor_to_ceiling', status: 'unconfirmed', stage: 'geometry', hint: 'curtain',
    target: { type: 'opening', wall_id: '1', element_id: 'api-id', kind: 'deraza' },
    values: { width_m: 2.53, height_m: 2.34, sill_m: 1.1, ceiling_m: 2.85, wall_m: 3.35,
      reasons: ['wall_wide'], window_guess: { width_m: 1.4, height_m: 1.75, sill_m: 0.8 } },
  }

  it('a curtain over a window leaves the window behind it, narrower, centred', () => {
    const st = store()
    expect(applyCheckAnswer(st, curtain, 'curtain', null)).toBe(true)
    expect(st.removeElement).not.toHaveBeenCalled()
    // the big one: 2530 wide from 300 → centre 1565; 1400 wide → left edge 865
    expect(st.updateElement).toHaveBeenCalledWith('1', 'big',
      { width: 1400, height: 1750, sill_height: 800, position: 865 })
  })

  it('a guess with junk in it falls back to taking the curtain away', () => {
    const st = store()
    const junk = { ...curtain, values: { ...curtain.values, window_guess: { width_m: 'x' } } }
    applyCheckAnswer(st, junk, 'curtain', null)
    expect(st.removeElement).toHaveBeenCalledWith('1', 'big')
  })

  it('a balcony door turns the window into one, from the floor', () => {
    const st = store()
    applyCheckAnswer(st, window, 'balcony_door', null)
    expect(st.updateElement).toHaveBeenCalledWith('1', 'big', { type: 'balkon', sill_height: 0 })
  })

  it('a window stays as it is', () => {
    const st = store()
    expect(applyCheckAnswer(st, window, 'window', null)).toBe(false)
    expect(st.removeElement).not.toHaveBeenCalled()
    expect(st.updateElement).not.toHaveBeenCalled()
  })

  const analysis: FinishAnalysis = {
    source: 'scan_frames', analyzed_at: '2026-12-19T10:00:00Z', floor: null,
    walls: {
      '0': { kind: 'oboy', color: '#EEE5D8', confidence: 0.9 },
      '2': { kind: 'oboy', color: '#E8E2D6', confidence: 0.9 },
    },
  }

  it('wallpaper: the wall old finish becomes wallpaper and is ticked, the others kept', () => {
    const st = store({ analyzedAt: 'x', walls: { '0': { kind: 'oboy', color: '#EEE5D8' } } })
    expect(applyCheckAnswer(st, tile, 'oboy', analysis)).toBe(true)
    expect(st.setExistingFinish).toHaveBeenCalledWith({
      analyzedAt: 'x',
      walls: { '0': { kind: 'oboy', color: '#EEE5D8' }, '2': { kind: 'oboy', color: '#E8E2D6' } },
    })
  })

  it('tile keeps the tile height; other drops it', () => {
    const tiled: FinishAnalysis = { ...analysis, walls: { '2': { kind: 'tile', color: '#DDD', tile_height_mm: 2500, confidence: 0.9 } } }
    const st = store(null)
    applyCheckAnswer(st, tile, 'tile', tiled)
    expect(vi.mocked(st.setExistingFinish).mock.calls[0][0]!.walls['2']).toEqual({ kind: 'tile', color: '#DDD', tileHeightMm: 2500 })
    const st2 = store(null)
    applyCheckAnswer(st2, tile, 'other', tiled)
    expect(vi.mocked(st2.setExistingFinish).mock.calls[0][0]!.walls['2']).toEqual({ kind: 'other', color: '#DDD' })
  })

  it('without an analysis, the wall already in the old finish is changed', () => {
    const st = store({ analyzedAt: 'x', walls: { '2': { kind: 'tile', color: '#DDD', tileHeightMm: 2500 } } })
    applyCheckAnswer(st, tile, 'oboy', null)
    expect(vi.mocked(st.setExistingFinish).mock.calls[0][0]!.walls['2']).toEqual({ kind: 'oboy', color: '#DDD' })
    expect(applyCheckAnswer(store(null), tile, 'oboy', null)).toBe(false)
  })
})
