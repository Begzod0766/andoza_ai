import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THUMBNAIL_REFRESH_MS, noteRoomSaved, registerThumbnailCapture } from '@/lib/roomThumbnailRefresh'

describe('the room card follows saves (spec 2026-12-19-anjan-wallpaper-render, part 3)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('the first save captures at once', () => {
    const capture = vi.fn()
    const off = registerThumbnailCapture('r1', capture)
    noteRoomSaved('r1')
    expect(capture).toHaveBeenCalledTimes(1)
    off()
  })

  it('a burst of saves uploads once more, after the interval, with the last design', () => {
    const capture = vi.fn()
    const off = registerThumbnailCapture('r1', capture)
    noteRoomSaved('r1')
    vi.advanceTimersByTime(5_000); noteRoomSaved('r1')
    vi.advanceTimersByTime(5_000); noteRoomSaved('r1')
    expect(capture).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(THUMBNAIL_REFRESH_MS)
    expect(capture).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(THUMBNAIL_REFRESH_MS * 3)
    expect(capture).toHaveBeenCalledTimes(2)
    off()
  })

  it('a save of another room, or with no 3D view open, captures nothing', () => {
    const capture = vi.fn()
    const off = registerThumbnailCapture('r1', capture)
    noteRoomSaved('r2')
    off()
    noteRoomSaved('r1')
    vi.advanceTimersByTime(THUMBNAIL_REFRESH_MS * 2)
    expect(capture).not.toHaveBeenCalled()
  })

  it('leaving the 3D view drops a pending capture (leaving captures by itself)', () => {
    const capture = vi.fn()
    const off = registerThumbnailCapture('r1', capture)
    noteRoomSaved('r1'); noteRoomSaved('r1')
    off()
    vi.advanceTimersByTime(THUMBNAIL_REFRESH_MS * 2)
    expect(capture).toHaveBeenCalledTimes(1)
  })
})
