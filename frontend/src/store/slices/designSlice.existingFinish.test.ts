/** The store side of «Hozirgi holat» (spec 2026-12-10): suggestions follow the picks, restoring brings the old finish back. */
import { describe, it, expect, beforeEach } from 'vitest'
import type { WallCovering } from '@/store/types'
import type { ExistingFinish } from '@/lib/existingFinish'
import { acceptSuggestion } from '@/lib/demolitionSuggestions'
import { useRoomStore } from '@/store/roomStore'

const PAINT: WallCovering = { kind: 'paint', color: '#0000FF' }
const ef: ExistingFinish = {
  analyzedAt: '2026-12-10T10:00:00Z',
  walls: { ALL: { kind: 'oboy', color: '#C8B89A', accentColor: '#8A7A5C' } },
  floor: { type: 'laminate', color: '#7A5A3A' },
}
const st = () => useRoomStore.getState()
const wall = (id: string) => ({ id, length: 3000, elements: [] })

beforeEach(() => {
  useRoomStore.setState({ geometry: { walls: ['A', 'B', 'C', 'D'].map(wall) } })
  st().resetDesignState()
  st().setExistingFinish(ef)
  useRoomStore.setState({ isDirty: false })
})

describe('designSlice and the existing finish', () => {
  it('picking a new covering over old oboy writes a suggestion', () => {
    expect(st().designState.existingFinish).toEqual(ef)
    expect(st().designState.demolitionSuggestions ?? null).toBeNull()
    st().setWallCovering('A', PAINT)
    expect(st().designState.demolitionSuggestions).toEqual({ walls: { A: 'paint_wallpaper' } })
    // Never written to demolition by itself: only ticking does that.
    expect(st().designState.demolition ?? null).toBeNull()
    st().setDesignState({ floorConfigured: true, floorType: 'tile' })
    expect(st().designState.demolitionSuggestions).toEqual({ walls: { A: 'paint_wallpaper' }, floor: 'board' })
  })

  it('restoreExistingFinish brings the old finish back and drops the unticked suggestion', () => {
    st().setWallCovering('A', PAINT)
    st().setDesignState({ floorConfigured: true, floorType: 'tile', floorTexture: 'x.jpg' })
    useRoomStore.setState({ isDirty: false })
    st().restoreExistingFinish('A')
    expect(st().designState.wallCoverings.A).toEqual({ kind: 'plaster' })
    expect(st().designState.demolitionSuggestions).toEqual({ floor: 'board' })
    expect(st().isDirty).toBe(true)
    st().restoreExistingFinish('floor')
    expect(st().designState).toMatchObject({ floorConfigured: false, floorTexture: null, floorPattern: null })
    expect(st().designState.demolitionSuggestions ?? null).toBeNull()
    // ALL clears the per-wall overrides, as setWallCovering('ALL') does.
    st().setWallCovering('ALL', PAINT)
    st().setWallCovering('B', PAINT)
    st().restoreExistingFinish('ALL')
    expect(st().designState.wallCoverings).toEqual({ ALL: { kind: 'plaster' } })
    expect(st().designState.demolitionSuggestions ?? null).toBeNull()
  })

  it('ticked strip survives restoring', () => {
    st().setWallCovering('A', PAINT)
    st().setDesignState(acceptSuggestion(st().designState, 'wall:A'))
    expect(st().designState.demolition).toEqual({ walls: { A: 'paint_wallpaper' } })
    st().restoreExistingFinish('A')
    expect(st().designState.demolition).toEqual({ walls: { A: 'paint_wallpaper' } })
    expect(st().designState.demolitionSuggestions ?? null).toBeNull()
  })

  it('setExistingFinish(null) drops the suggestions it caused', () => {
    st().setWallCovering('A', PAINT)
    st().setExistingFinish(null)
    expect(st().designState.existingFinish).toBeNull()
    expect(st().designState.demolitionSuggestions ?? null).toBeNull()
  })

  it('a room without an existing finish never gains a demolitionSuggestions key', () => {
    st().resetDesignState()
    st().setWallCovering('A', PAINT)
    expect('demolitionSuggestions' in st().designState).toBe(false)
  })

  it('the saved designState never carries the render-only floor colour', () => {
    st().setDesignState({ renderFloorColor: '#111111', floorType: 'tile' })
    expect('renderFloorColor' in st().designState).toBe(false)
    expect(st().designState.floorType).toBe('tile')
  })
})
