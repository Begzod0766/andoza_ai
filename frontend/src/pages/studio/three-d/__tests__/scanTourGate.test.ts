/** The Studio tour waits for the scan review sheet (scan QA 2026-12-10: both showed at once at 375 px). */
import { describe, it, expect } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { RoomScan } from '@/lib/api/rooms'
import { scanHoldsTour, scanNeedsReview, useScanHoldsTour } from '../scanTourGate'

const scan = (over: Partial<RoomScan> = {}) => ({ objects: [{ category: 'sofa' }], ...over }) as unknown as RoomScan

describe('scanHoldsTour', () => {
  it('holds while the sheet is open, and while an unanswered scan is still to be shown', () => {
    expect(scanHoldsTour({ needsReview: false, sheetOpen: true, sheetSeen: false })).toBe(true)
    expect(scanHoldsTour({ needsReview: true, sheetOpen: false, sheetSeen: false })).toBe(true)
    expect(scanHoldsTour({ needsReview: true, sheetOpen: false, sheetSeen: true })).toBe(false)
    expect(scanHoldsTour({ needsReview: false, sheetOpen: false, sheetSeen: false })).toBe(false)
  })
  it('a scan needs review only with objects and no answer yet', () => {
    expect(scanNeedsReview(scan())).toBe(true)
    expect(scanNeedsReview(scan({ review_done: true }))).toBe(false)
    expect(scanNeedsReview(scan({ objects: [] }))).toBe(false)
    expect(scanNeedsReview(null)).toBe(false)
    // a finish analysis not reviewed yet holds the tour too, even with no objects (2026-12-10)
    const fa = { source: 'photos', analyzed_at: 'x', walls: {}, floor: null } as const
    expect(scanNeedsReview(scan({ objects: [], finish_analysis: fa }))).toBe(true)
    expect(scanNeedsReview(scan({ objects: [], finish_analysis: fa, finish_review_done: true }))).toBe(false)
  })
})

describe('useScanHoldsTour', () => {
  it('lets the tour go once the auto-opened sheet is closed', () => {
    const { result, rerender } = renderHook(({ open }) => useScanHoldsTour('r1', scan(), open), { initialProps: { open: false } })
    expect(result.current).toBe(true)
    rerender({ open: true })
    expect(result.current).toBe(true)
    rerender({ open: false })
    expect(result.current).toBe(false)
  })
  it('never holds a room without a scan to review', () => {
    const { result } = renderHook(() => useScanHoldsTour('r1', null, false))
    expect(result.current).toBe(false)
  })
})
