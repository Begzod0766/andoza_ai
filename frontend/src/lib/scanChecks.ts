/**
 * The scan's doubtful results (backend room_scan_checks, spec 2026-12-19-scan-studio): a window from
 * the floor to the ceiling (a curtain? a balcony door?) and tile in a dry room (marble wallpaper?).
 * The review sheet shows each open one as a card; the owner's answer is saved on the server
 * (answerScanCheck) and applied here to the Studio's own geometry and old finish.
 */
import type { FinishAnalysis, ScanCheck, ScanCheckAnswer } from '@/lib/api/rooms'
import type { RoomGeometry, WallElement } from '@/store/types'
import { fromAnalysis, type ExistingFinish, type FinishWall } from '@/lib/existingFinish'

/** The answers each card offers, in the order its buttons show them. */
export const CHECK_ANSWERS: Record<string, readonly ScanCheckAnswer[]> = {
  window_floor_to_ceiling: ['window', 'curtain', 'balcony_door'],
  tile_in_dry_room: ['oboy', 'tile', 'other'],
}

/** The checks still waiting for the owner, of a kind this Studio can ask about. */
export function openChecks(checks: readonly ScanCheck[] | null | undefined): ScanCheck[] {
  return (checks ?? []).filter((c) =>
    !!c && c.status === 'unconfirmed' && c.code in CHECK_ANSWERS && typeof c.target?.wall_id === 'string')
}

/** One stable key per check: the open-question key of the sheet and a React key. */
export function checkKey(c: ScanCheck): string {
  return [c.code, c.target.wall_id, c.target.element_id ?? ''].join(':')
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * The Studio's window a `window_floor_to_ceiling` check is about. The Studio mints its own element ids
 * when it loads a room, so the window is found on the check's wall by its scanned size (the closest
 * window to it), or the wall's only window.
 */
export function findCheckedOpening(geometry: RoomGeometry, check: ScanCheck): WallElement | null {
  const wall = geometry.walls.find((w) => w.id === check.target.wall_id)
  const windows = wall?.elements.filter((e) => e.type === 'deraza') ?? []
  if (windows.length <= 1) return windows[0] ?? null
  const w = num(check.values.width_m), h = num(check.values.height_m)
  const off = (e: WallElement) =>
    (w === null ? 0 : Math.abs(e.width - w * 1000)) + (h === null ? 0 : Math.abs(e.height - h * 1000))
  return windows.reduce((a, b) => (off(b) < off(a) ? b : a))
}

/**
 * The window behind the curtain a check guessed (`values.window_guess`, metres) in the Studio's
 * millimetres, or null when the check has none (a curtain from the floor: nothing behind it).
 */
export function windowGuess(check: ScanCheck): { width: number; height: number; sill_height: number } | null {
  const g = check.values.window_guess as Record<string, unknown> | null | undefined
  if (!g || typeof g !== 'object') return null
  const w = num(g.width_m), h = num(g.height_m), s = num(g.sill_m)
  if (w === null || h === null || s === null || w <= 0 || h <= 0 || s < 0) return null
  return { width: Math.round(w * 1000), height: Math.round(h * 1000), sill_height: Math.round(s * 1000) }
}

/** What the store's actions the answer needs: the slice of RoomStore it touches. */
export interface CheckStore {
  geometry: RoomGeometry
  designState: { existingFinish?: ExistingFinish | null }
  removeElement(wallId: string, elementId: string): void
  updateElement(wallId: string, elementId: string, patch: Partial<Omit<WallElement, 'id'>>): void
  setExistingFinish(ef: ExistingFinish | null): void
}

/**
 * The answer applied to the Studio: a curtain takes the window away (or, when the check guessed the
 * window behind it, leaves that one), a balcony door turns it into one
 * (from the floor), a window stays. A wall answer gives that wall's old finish the owner's kind, ticked
 * (`analysis` is the server's rewritten one when there is one). Returns whether anything changed.
 */
export function applyCheckAnswer(
  st: CheckStore, check: ScanCheck, answer: ScanCheckAnswer, analysis: FinishAnalysis | null | undefined,
): boolean {
  if (check.code === 'window_floor_to_ceiling') {
    if (answer === 'window') return false
    const el = findCheckedOpening(st.geometry, check)
    if (!el) return false
    if (answer === 'curtain') {
      const guess = windowGuess(check)
      if (!guess) st.removeElement(check.target.wall_id, el.id)
      else {
        // The curtain hung over a real window (office daa356c3): the window behind it, centred there.
        const centre = el.position + el.width / 2
        st.updateElement(check.target.wall_id, el.id,
          { ...guess, position: Math.max(0, Math.round(centre - guess.width / 2)) })
      }
    } else st.updateElement(check.target.wall_id, el.id, { type: 'balkon', sill_height: 0 })
    return true
  }
  if (check.code === 'tile_in_dry_room') {
    const wallId = check.target.wall_id
    const kind: FinishWall['kind'] = answer === 'oboy' || answer === 'tile' ? answer : 'other'
    const cur = st.designState.existingFinish
    const base = analysis
      ? fromAnalysis(analysis, { walls: [wallId], floor: false }).walls[wallId]
      : cur?.walls[wallId]
    if (!base) return false
    const wall: FinishWall = { ...base, kind }
    if (kind !== 'tile') delete wall.tileHeightMm
    st.setExistingFinish({
      ...(cur ?? { analyzedAt: analysis?.analyzed_at ?? '', walls: {} }),
      walls: { ...(cur?.walls ?? {}), [wallId]: wall },
    })
    return true
  }
  return false
}
