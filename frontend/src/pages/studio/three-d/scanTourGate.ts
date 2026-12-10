import { useEffect, useRef, useState } from 'react'
import type { RoomScan } from '@/lib/api/rooms'

/**
 * Whether the scan review sheet holds the Studio tour back: a user with a scan sees «Skanerda
 * topildi» first, and the tour opens only once the sheet has been shown and closed (or there is
 * nothing to review). Both on screen at once overlapped at 375 px (scan QA 2026-12-10).
 */
export function scanHoldsTour({ needsReview, sheetOpen, sheetSeen }: {
  needsReview: boolean
  sheetOpen: boolean
  sheetSeen: boolean
}): boolean {
  if (sheetOpen) return true
  return needsReview && !sheetSeen
}

/** A scan with objects nobody has answered yet, or a finish analysis not reviewed yet: the sheet
 *  opens by itself on entry. */
export const scanNeedsReview = (scan: RoomScan | null | undefined): boolean =>
  ((scan?.objects?.length ?? 0) > 0 && scan?.review_done !== true)
  || (!!scan?.finish_analysis && scan?.finish_review_done !== true)

/** The page's side: remembers, per room, that the sheet was shown and closed on this visit. */
export function useScanHoldsTour(roomId: string, scan: RoomScan | null | undefined, sheetOpen: boolean): boolean {
  const [seenFor, setSeenFor] = useState<string | null>(null)
  const wasOpen = useRef(sheetOpen)
  useEffect(() => {
    if (wasOpen.current && !sheetOpen) setSeenFor(roomId)
    wasOpen.current = sheetOpen
  }, [sheetOpen, roomId])
  return scanHoldsTour({ needsReview: scanNeedsReview(scan), sheetOpen, sheetSeen: seenFor === roomId })
}
