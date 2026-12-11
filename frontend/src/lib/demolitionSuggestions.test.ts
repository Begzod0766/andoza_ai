import { describe, it, expect } from 'vitest'
import type { DesignState, WallCovering } from '@/store/types'
import type { ExistingFinish } from './existingFinish'
import { withWallStrip, withWallStripHeight } from './demolition'
import {
  wallSuggestion, floorSuggestion, deriveSuggestions, acceptSuggestion, dismissSuggestion,
} from './demolitionSuggestions'

const paint: WallCovering = { kind: 'paint', color: '#FFFFFF' }
const oboy: WallCovering = { kind: 'oboy', patternId: 'p', baseColor: '#EEE', accentColor: '#CCC' }
const tile: WallCovering = {
  kind: 'texture', finish: 'tile', url: 't.jpg', color: '#FFF', repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0,
}

describe('wall rules', () => {
  it('oboy → paint: strip paint_wallpaper', () => expect(wallSuggestion('oboy', paint)).toBe('paint_wallpaper'))
  it('oboy → tile pick: strip paint_wallpaper', () => expect(wallSuggestion('oboy', tile)).toBe('paint_wallpaper'))
  it('tile → paint: strip tile', () => expect(wallSuggestion('tile', paint)).toBe('tile'))
  it('tile → oboy: strip tile', () => expect(wallSuggestion('tile', oboy)).toBe('tile'))
  it('tile → new tile: strip tile', () => expect(wallSuggestion('tile', tile)).toBe('tile'))
  it('paint → paint: none', () => expect(wallSuggestion('paint', paint)).toBeNull())
  it('paint → oboy: none', () => expect(wallSuggestion('paint', oboy)).toBeNull())
})

describe('floor rules', () => {
  it('laminate/parquet/linoleum → board', () => {
    expect(floorSuggestion('laminate')).toBe('board')
    expect(floorSuggestion('parquet')).toBe('board')
    expect(floorSuggestion('linoleum')).toBe('board')
  })
  it('floor tile → tile', () => expect(floorSuggestion('tile')).toBe('tile'))
  it('carpet comes up like a sheet floor → board', () => expect(floorSuggestion('carpet')).toBe('board'))
  it('concrete → none', () => expect(floorSuggestion('concrete')).toBeNull())
})

const ef: ExistingFinish = {
  analyzedAt: 'x',
  walls: { ALL: { kind: 'oboy', color: '#C8B89A' }, B: { kind: 'tile', color: '#FFFFFF', tileHeightMm: 1500 } },
  floor: { type: 'laminate', color: '#7A5A3A' },
}
const ids = ['A', 'B', 'C']
function ds(over: Partial<DesignState> = {}): DesignState {
  return { wallCoverings: { ALL: { kind: 'plaster' } }, floorType: 'parquet', existingFinish: ef, ...over }
}

describe('deriveSuggestions', () => {
  it('no suggestion on an untouched wall', () => {
    expect(deriveSuggestions(ds(), ids)).toBeNull()
  })
  it('a touched wall and floor get suggestions', () => {
    const s = deriveSuggestions(ds({ wallCoverings: { ALL: { kind: 'plaster' }, A: paint, B: paint }, floorConfigured: true }), ids)
    expect(s).toEqual({ walls: { A: 'paint_wallpaper', B: 'tile' }, floor: 'board' })
  })
  it('removing the new finish removes an unticked suggestion', () => {
    const picked = ds({ wallCoverings: { ALL: { kind: 'plaster' }, A: paint } })
    const s = deriveSuggestions(picked, ids)
    expect(s?.walls?.A).toBe('paint_wallpaper')
    const removed = { ...picked, wallCoverings: { ALL: { kind: 'plaster' as const } }, demolitionSuggestions: s }
    expect(deriveSuggestions(removed, ids)).toBeNull()
  })
  it('a wall already stripped by ALL (the strip it needs) gets no suggestion', () => {
    const s = deriveSuggestions(ds({ wallCoverings: { ALL: paint }, demolition: { walls: { ALL: 'paint_wallpaper' } } }), ['A', 'C'])
    expect(s).toBeNull()
  })
})

describe('deriveSuggestions: a strip that does not fit the old finish', () => {
  it('ALL stripped as paint_wallpaper still suggests tile on the old-tile wall', () => {
    const s = deriveSuggestions(ds({ wallCoverings: { ALL: paint }, demolition: { walls: { ALL: 'paint_wallpaper' } } }), ids)
    expect(s).toEqual({ walls: { B: 'tile' } })
  })
  it('its own key with the needed strip suppresses it; a different one does not', () => {
    const own = deriveSuggestions(ds({ wallCoverings: { ALL: paint }, demolition: { walls: { ALL: 'paint_wallpaper', B: 'tile' } } }), ids)
    expect(own).toBeNull()
    const wrong = deriveSuggestions(ds({ wallCoverings: { ALL: { kind: 'plaster' }, A: paint }, demolition: { walls: { A: 'tile' } } }), ids)
    expect(wrong).toEqual({ walls: { A: 'paint_wallpaper' } })
  })
})

describe('accept / dismiss', () => {
  it('accept copies into demolition and the suggestion goes', () => {
    const d = ds({ wallCoverings: { ALL: { kind: 'plaster' }, A: paint }, floorConfigured: true })
    const withS = { ...d, demolitionSuggestions: deriveSuggestions(d, ids) }
    const a = acceptSuggestion(withS, 'wall:A')
    expect(a.demolition).toEqual({ walls: { A: 'paint_wallpaper' } })
    expect(a.demolitionSuggestions).toEqual({ floor: 'board' })
    const after = { ...withS, ...a }
    const f = acceptSuggestion(after, 'floor')
    expect(f.demolition).toEqual({ walls: { A: 'paint_wallpaper' }, floor: 'board' })
    expect(f.demolitionSuggestions).toBeNull()
    // Removing the new finish keeps the ticked strip: it is the user's now.
    const removed = { ...after, ...f, wallCoverings: { ALL: { kind: 'plaster' as const } }, floorConfigured: false }
    expect(deriveSuggestions(removed, ids)).toBeNull()
    expect(removed.demolition).toEqual({ walls: { A: 'paint_wallpaper' }, floor: 'board' })
  })
  it('accept tile carries the tile height', () => {
    const d = ds({ wallCoverings: { ALL: { kind: 'plaster' }, B: oboy } })
    const withS = { ...d, demolitionSuggestions: deriveSuggestions(d, ids) }
    const a = acceptSuggestion(withS, 'wall:B')
    expect(a.demolition).toEqual({ walls: { B: 'tile' }, wallStripHeightMm: { B: 1500 } })
  })
  it('dismiss keeps it away', () => {
    const d = ds({ wallCoverings: { ALL: { kind: 'plaster' }, A: paint } })
    const withS = { ...d, demolitionSuggestions: deriveSuggestions(d, ids) }
    const x = dismissSuggestion(withS, 'wall:A')
    expect(x.demolitionSuggestions).toEqual({ dismissed: ['wall:A'] })
    expect(deriveSuggestions({ ...withS, ...x }, ids)).toEqual({ dismissed: ['wall:A'] })
  })
})

describe('demolition strip height', () => {
  it('withWallStrip removing a strip drops its height', () => {
    const s = withWallStripHeight(withWallStrip(null, 'B', 'tile'), 'B', 1500)
    expect(s).toEqual({ walls: { B: 'tile' }, wallStripHeightMm: { B: 1500 } })
    expect(withWallStrip(s, 'B', null)).toBeNull()
    expect(withWallStrip(s, 'B', 'paint_wallpaper')).toEqual({ walls: { B: 'paint_wallpaper' } })
    expect(withWallStripHeight(s, 'B', null)).toEqual({ walls: { B: 'tile' } })
  })
})
