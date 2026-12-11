import type { DesignState, WallCovering } from '@/store/types'
import { resolveWallCovering } from '@/store/types'
import {
  withFloorStrip, withWallStrip, withWallStripHeight,
  type DemolitionSuggestions, type FloorStrip, type WallStrip,
} from '@/lib/demolition'
import { floorTouched, oldWallOf, wallTouched, type FinishFloor, type FinishWall } from '@/lib/existingFinish'

export type { DemolitionSuggestions }

/**
 * «AI taklifi» in Demontaj (spec 2026-12-10): when a new finish goes over an old one, the stripping
 * it needs is suggested in designState.demolitionSuggestions. Only ticking a row copies it into
 * designState.demolition, which the estimate prices.
 */

/** The strip a new wall finish over `old` needs (the spec's rule table); `picked` does not change it today. */
export function wallSuggestion(old: FinishWall['kind'], _picked: WallCovering): WallStrip | null {
  if (old === 'oboy') return 'paint_wallpaper'
  if (old === 'tile') return 'tile'
  return null
}

export function floorSuggestion(old: FinishFloor['type']): FloorStrip | null {
  if (old === 'laminate' || old === 'parquet' || old === 'linoleum' || old === 'carpet') return 'board'
  if (old === 'tile') return 'tile'
  return null
}

function tidy(s: DemolitionSuggestions): DemolitionSuggestions | null {
  const out: DemolitionSuggestions = {}
  if (s.walls && Object.keys(s.walls).length > 0) out.walls = s.walls
  if (s.floor) out.floor = s.floor
  if (s.dismissed && s.dismissed.length > 0) out.dismissed = s.dismissed
  return out.walls || out.floor || out.dismissed ? out : null
}

/** The suggestions as they stand now, worked out from scratch: so removing the new finish removes an unticked one. */
export function deriveSuggestions(ds: DesignState, wallIds: readonly string[]): DemolitionSuggestions | null {
  const ef = ds.existingFinish
  const dismissed = ds.demolitionSuggestions?.dismissed ?? []
  const walls: Record<string, WallStrip> = {}
  let floor: FloorStrip | undefined
  if (ef) {
    for (const id of wallIds) {
      const old = oldWallOf(ef, id)
      if (!old || !wallTouched(ds, id)) continue
      if (dismissed.includes(`wall:${id}`)) continue
      const strip = wallSuggestion(old.kind, resolveWallCovering(ds.wallCoverings, id))
      // Already stripped the way the old finish needs (its own key, else ALL): nothing to suggest.
      // A different strip (ALL = paint_wallpaper over an old tile) still gets the suggestion.
      if (strip && (ds.demolition?.walls?.[id] ?? ds.demolition?.walls?.ALL) !== strip) walls[id] = strip
    }
    if (ef.floor && floorTouched(ds) && !ds.demolition?.floor && !dismissed.includes('floor')) {
      floor = floorSuggestion(ef.floor.type) ?? undefined
    }
  }
  return tidy({ walls, floor, dismissed: [...dismissed] })
}

function without(s: DemolitionSuggestions | null | undefined, key: string): DemolitionSuggestions {
  const next: DemolitionSuggestions = { ...s, walls: { ...(s?.walls ?? {}) } }
  if (key === 'floor') delete next.floor
  else delete next.walls![key.slice('wall:'.length)]
  return next
}

/** Ticking an «AI taklifi» row: the strip goes into demolition (a tile one with the old tile's height). */
export function acceptSuggestion(ds: DesignState, key: string): Pick<DesignState, 'demolition' | 'demolitionSuggestions'> {
  const s = ds.demolitionSuggestions
  let demolition = ds.demolition ?? null
  if (key === 'floor') {
    if (s?.floor) demolition = withFloorStrip(demolition, s.floor)
  } else {
    const id = key.slice('wall:'.length)
    const strip = s?.walls?.[id]
    if (strip) {
      demolition = withWallStrip(demolition, id, strip)
      const mm = strip === 'tile' && ds.existingFinish ? oldWallOf(ds.existingFinish, id)?.tileHeightMm : undefined
      if (mm != null) demolition = withWallStripHeight(demolition, id, mm)
    }
  }
  return { demolition, demolitionSuggestions: tidy(without(s, key)) }
}

/** Dismissing a row: it goes and stays away. */
export function dismissSuggestion(ds: DesignState, key: string): Pick<DesignState, 'demolitionSuggestions'> {
  const next = without(ds.demolitionSuggestions, key)
  const dismissed = next.dismissed ?? []
  next.dismissed = dismissed.includes(key) ? dismissed : [...dismissed, key]
  return { demolitionSuggestions: tidy(next) }
}
