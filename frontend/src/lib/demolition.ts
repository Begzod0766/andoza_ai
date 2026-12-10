/**
 * The old finish the client strips before the renovation (spec 2026-12-05, part C), chosen in the
 * studio's «Demontaj» stage and kept in designState.demolition. The estimate reads it (backend
 * smeta._extra_work_lines) and lists the stripping by the chosen walls' net area and the floor's,
 * plus carting the debris away. Nothing chosen: no key, no line.
 */
export type WallStrip = 'paint_wallpaper' | 'tile'
export type FloorStrip = 'board' | 'tile'

export const WALL_STRIPS: readonly WallStrip[] = ['paint_wallpaper', 'tile']
export const FLOOR_STRIPS: readonly FloorStrip[] = ['board', 'tile']

export interface DemolitionState {
  /** By wall id, or "ALL" for every wall; a wall's own key wins over "ALL". */
  walls?: Record<string, WallStrip>
  floor?: FloorStrip
  /** A tile strip's height, mm from the floor, by wall id (an old tile that stops below the ceiling). */
  wallStripHeightMm?: Record<string, number>
}

/** What the AI suggests stripping in Demontaj (lib/demolitionSuggestions, spec 2026-12-10). Not priced:
 *  ticking a row copies it into DemolitionState. `dismissed` keys are "wall:<id>" / "floor". */
export interface DemolitionSuggestions {
  walls?: Record<string, WallStrip>
  floor?: FloorStrip
  dismissed?: string[]
}

/** `state` with wall `key` (a wall id or "ALL") set to `strip`, or its key taken out when null.
 *  Null when nothing is left, so a room the client changed their mind on stores nothing. */
export function withWallStrip(state: DemolitionState | null | undefined, key: string, strip: WallStrip | null): DemolitionState | null {
  const walls = { ...(state?.walls ?? {}) }
  if (strip) walls[key] = strip
  else delete walls[key]
  const heights = { ...(state?.wallStripHeightMm ?? {}) }
  if (strip !== 'tile') delete heights[key]
  return tidy({ ...state, walls, wallStripHeightMm: heights })
}

/** `state` with wall `key`'s tile strip height set, or taken out when null. Only a `tile` strip has one. */
export function withWallStripHeight(state: DemolitionState | null | undefined, key: string, mm: number | null): DemolitionState | null {
  if (!state) return null
  const heights = { ...(state.wallStripHeightMm ?? {}) }
  if (mm != null && state.walls?.[key] === 'tile') heights[key] = mm
  else delete heights[key]
  return tidy({ ...state, wallStripHeightMm: heights })
}

/** `state` with the floor's strip set, or taken out when null. */
export function withFloorStrip(state: DemolitionState | null | undefined, strip: FloorStrip | null): DemolitionState | null {
  const next: DemolitionState = { ...state }
  if (strip) next.floor = strip
  else delete next.floor
  return tidy(next)
}

function tidy(state: DemolitionState): DemolitionState | null {
  const out: DemolitionState = {}
  if (state.walls && Object.keys(state.walls).length > 0) out.walls = state.walls
  if (state.floor) out.floor = state.floor
  if (out.walls && state.wallStripHeightMm && Object.keys(state.wallStripHeightMm).length > 0) out.wallStripHeightMm = state.wallStripHeightMm
  return out.walls || out.floor ? out : null
}

/** The floor screed (Pol stage, «Styajka kerak»): designState.screed, null when not needed. */
export interface ScreedState {
  thicknessMm: number
}
export const SCREED_CM_MIN = 3
export const SCREED_CM_MAX = 10
export const SCREED_CM_DEFAULT = 5
