import type { DesignState, FloorType, WallCovering } from '@/store/types'
import { resolveWallCovering } from '@/store/types'
import type { FinishAnalysis } from '@/lib/api/rooms'
import type { PhaseKey } from '@/lib/phases'
import { drawnAt, stagedDesignState, type ViewStage } from '@/lib/stageView'
import { DEFAULT_CEILING_DESIGN, type CeilingDesignId } from '@/lib/ceilingDesigns'
import { DEFAULT_WALL_HEIGHT_M, patternTexture, type WallPattern } from '@/lib/wallPattern'
import { muralDecal, type WallMural } from '@/lib/wallMural'

/**
 * The room's old finish (spec 2026-12-10, «Hozirgi holat»): what the vision model read off the walls
 * and floor before the renovation. Kept in designState.existingFinish and drawn wherever the user
 * has not picked a new finish. The estimate never reads it.
 */
export interface FinishWall {
  /** panel: decorative wall panels with joints; decor_plaster: venetian / textured decorative
   *  plaster (both since 2026-12-19, office 24fffda9). */
  kind: 'paint' | 'oboy' | 'tile' | 'panel' | 'decor_plaster' | 'other'
  color: string
  accentColor?: string
  tileHeightMm?: number
  /** Strips, panels, diagonal stripes or a chevron band over `color` (paint, panel and other only). */
  pattern?: WallPattern
  /** A picture painted on the wall (since 2026-12-12), drawn over any kind. */
  mural?: WallMural
}

export interface FinishFloor {
  type: 'laminate' | 'parquet' | 'tile' | 'linoleum' | 'concrete' | 'carpet'
  color: string
}

/** The old ceiling (scan ceiling frames, 2026-12-11). Its colour is drawn; a stretch film draws as the
 *  stretch design, a two-level ceiling as the two-level one (oldCeilingDesign). */
export interface FinishCeiling {
  kind: 'plain' | 'grid' | 'panels' | 'stretch' | 'other'
  color: string
  /** A two-level plasterboard ceiling (since 2026-12-19): drawn as the two-level design. */
  tiered?: boolean
}

export interface ExistingFinish {
  analyzedAt: string
  /** By Studio wall id, or "ALL"; a wall's own key wins over "ALL". */
  walls: Record<string, FinishWall>
  floor?: FinishFloor
  ceiling?: FinishCeiling
}

/** Below this the model's guess is not used unless the user picks it (same value as the backend). */
export const FINISH_CONFIDENCE_MIN = 0.5

/** The server's analysis as an ExistingFinish: the confident items, or exactly the ones in `only`. */
export function fromAnalysis(
  a: FinishAnalysis, only?: { walls: string[]; floor: boolean; ceiling?: boolean },
): ExistingFinish {
  const walls: Record<string, FinishWall> = {}
  for (const [id, w] of Object.entries(a.walls ?? {})) {
    if (only ? !only.walls.includes(id) : !(w.confidence >= FINISH_CONFIDENCE_MIN)) continue
    const fw: FinishWall = { kind: w.kind, color: w.color }
    if (w.accent_color) fw.accentColor = w.accent_color
    if (w.tile_height_mm != null) fw.tileHeightMm = w.tile_height_mm
    const p = w.pattern
    if (p) {
      fw.pattern = {
        type: p.type, accentColor: p.accent_color, accentKind: p.accent_kind,
        ...(p.accent_width_m != null ? { accentWidthM: p.accent_width_m } : {}),
        // A diagonal or chevron has no orientation; the type ignores it.
        spacingM: p.spacing_m, orientation: p.orientation ?? 'vertical',
        ...(p.angle_deg != null ? { angleDeg: p.angle_deg } : {}),
        ...(p.second_color ? { secondColor: p.second_color } : {}),
        ...(p.band_top_m != null ? { bandTopM: p.band_top_m } : {}),
        ...(p.band_height_m != null ? { bandHeightM: p.band_height_m } : {}),
        ...(p.points ? { points: p.points } : {}),
      }
    }
    const m = w.mural
    if (m) {
      fw.mural = { x: m.x, y: m.y, width: m.width, height: m.height, colors: m.colors ?? [] }
      if (m.image_url) fw.mural.imageUrl = m.image_url
    }
    walls[id] = fw
  }
  const out: ExistingFinish = { analyzedAt: a.analyzed_at, walls }
  const f = a.floor
  if (f && (only ? only.floor : f.confidence >= FINISH_CONFIDENCE_MIN)) out.floor = { type: f.type, color: f.color }
  const c = a.ceiling
  if (c && (only ? only.ceiling : c.confidence >= FINISH_CONFIDENCE_MIN)) {
    out.ceiling = { kind: c.kind, color: c.color, ...(c.tiered === true ? { tiered: true } : {}) }
  }
  return out
}

/** The Studio design the old ceiling draws as: two-level, a stretch film, else a plain one. */
export function oldCeilingDesign(c: FinishCeiling): CeilingDesignId {
  if (c.tiered) return 'double_layer'
  return c.kind === 'stretch' ? 'stretch' : DEFAULT_CEILING_DESIGN
}

/** No new finish picked on this wall: untagged plaster (every room's default), or nothing. */
export function isWallUntouched(c: WallCovering | undefined): boolean {
  return !c || (c.kind === 'plaster' && !c.stage)
}

export function wallTouched(ds: DesignState, wallId: string): boolean {
  return !isWallUntouched(resolveWallCovering(ds.wallCoverings, wallId))
}

export function floorTouched(ds: DesignState): boolean {
  return ds.floorConfigured === true
}

/** A ceiling designed in the Studio: another profile than the default, or a colour of its own. */
export function ceilingTouched(ds: DesignState): boolean {
  const c = ds.ceiling
  return !!c && (c.design !== DEFAULT_CEILING_DESIGN || c.settings?.color != null)
}

/**
 * The ring's «Hozirgi holat» (spec 2026-12-10): `target` (a wall id, 'ALL' or 'floor') has an old finish
 * and a new pick on it, so restoring would change something. For ALL, any wall picked counts.
 */
export function canRestoreExistingFinish(ds: DesignState, target: string, wallIds: readonly string[]): boolean {
  const ef = ds.existingFinish
  if (!ef) return false
  if (target === 'floor') return !!ef.floor && floorTouched(ds)
  if (!oldWallOf(ef, target)) return false
  if (target === 'ALL') return !isWallUntouched(ds.wallCoverings.ALL) || wallIds.some((id) => wallTouched(ds, id))
  return wallTouched(ds, target)
}

/** `hex` as `<input type="color">` takes it: #rrggbb in lower case, #rgb expanded, else `fallback`. */
export function safeHex(hex: string, fallback = '#cccccc'): string {
  const v = (hex ?? '').trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(v)) return v
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : fallback
}

/** The old finish of a wall: its own, else the one read for every wall. */
export function oldWallOf(ef: ExistingFinish, wallId: string): FinishWall | undefined {
  return ef.walls[wallId] ?? ef.walls.ALL
}

/** Paint above an old tile that stops below the ceiling. */
const ABOVE_TILE = '#F4F2EE'

/** How the 3D draws an old wall finish, with its mural (if any) as a decal on top. */
export function coveringFor(w: FinishWall, opts: { wallHeightM?: number; mural?: boolean } = {}): WallCovering {
  const c = baseCoveringFor(w, opts.wallHeightM ?? DEFAULT_WALL_HEIGHT_M)
  const decal = w.mural && opts.mural !== false ? muralDecal(w.mural) : null
  return decal ? { ...c, decals: [decal] } : c
}

/** A tile or a pattern without a canvas (tests) falls back to paint. A pattern is one tile
 *  repeated every widthM along the wall (repeatX is tiles per metre); the texture's aspect makes
 *  it heightM tall. A chevron tile is the wall's height, so its band stays where it was seen. */
function baseCoveringFor(w: FinishWall, wallHeightM: number): WallCovering {
  // A panel wall with nothing more seen on it shows its joints.
  const pattern = w.pattern ?? (w.kind === 'panel' ? panelJoints(w.color) : undefined)
  if (pattern && (w.kind === 'paint' || w.kind === 'other' || w.kind === 'panel')) {
    const tex = patternTexture(w.color, pattern, wallHeightM)
    if (tex) {
      return {
        kind: 'texture', url: tex.url, color: w.color,
        repeatX: 1 / tex.widthM, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0,
      }
    }
  }
  if (w.kind === 'decor_plaster') {
    const url = decorPlasterUrl(w.color, w.accentColor ?? lighter(w.color))
    if (url) {
      return {
        kind: 'texture', url, color: w.color,
        repeatX: 1 / DECOR_PLASTER_TILE_M, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0,
      }
    }
  }
  if (w.kind === 'oboy') {
    return { kind: 'oboy', patternId: 'tekstura', baseColor: w.color, accentColor: w.accentColor ?? w.color }
  }
  if (w.kind === 'tile') {
    const url = genericTileUrl(w.color)
    if (url) {
      const c: WallCovering = {
        kind: 'texture', finish: 'tile', url, color: w.color,
        repeatX: 4, repeatY: 4, offsetX: 0, offsetY: 0, rotation: 0, aboveColor: ABOVE_TILE,
      }
      if (w.tileHeightMm != null) c.tileHeightMm = w.tileHeightMm
      return c
    }
  }
  return { kind: 'paint', color: w.color }
}

/** A panel wall's joints when the scan saw no pattern on it: one joint every this many metres. */
export const PANEL_JOINT_M = 0.9

function panelJoints(color: string): WallPattern {
  return { type: 'panels', accentColor: darker(color), accentKind: 'other', spacingM: PANEL_JOINT_M, orientation: 'vertical' }
}

/** `hex` a little darker, for a panel joint. */
function darker(hex: string, f = 0.7): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#777777'
  const n = parseInt(m[1], 16)
  return '#' + [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * f).toString(16).padStart(2, '0')).join('')
}

/** Decorative plaster's mottle repeats every this many metres along (and up) the wall. */
const DECOR_PLASTER_TILE_M = 1.2
const plasterCache = new Map<string, string>()

/** Decorative plaster: `color` with soft irregular `accent` patches (the silvery clouds of a
 *  venetian plaster), always the same for a colour pair; memoised. '' when there is no canvas. */
export function decorPlasterUrl(color: string, accent: string): string {
  const key = `${color}|${accent}`
  const hit = plasterCache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return ''
  try {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    ctx.fillStyle = color
    ctx.fillRect(0, 0, size, size)
    // A fixed pseudo-random walk (no Math.random): the same wall looks the same on every load.
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    ctx.fillStyle = accent
    for (let i = 0; i < 60; i++) {
      const x = rnd() * size, y = rnd() * size
      const rx = 6 + rnd() * 26, ry = 4 + rnd() * 16
      ctx.globalAlpha = 0.25 + rnd() * 0.45
      const turn = rnd() * Math.PI
      // drawn again one tile over on every side, so the tile repeats without a seam
      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          ctx.beginPath()
          ctx.ellipse(x + dx, y + dy, rx, ry, turn, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
    ctx.globalAlpha = 1
    const url = canvas.toDataURL('image/png')
    if (!url || url === 'data:,') return ''
    plasterCache.set(key, url)
    return url
  } catch {
    return ''
  }
}

const tileCache = new Map<string, string>()

/** `hex` halfway to white, for the grout. */
function lighter(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#F4F4F4'
  const n = parseInt(m[1], 16)
  const ch = (s: number) => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) / 2)
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')
}

/** A plain square tile in `color` with a 4 px lighter grout, as a data URL (memoised by colour).
 *  '' when there is no canvas (jsdom): callers then draw paint. */
export function genericTileUrl(color: string): string {
  const hit = tileCache.get(color)
  if (hit) return hit
  if (typeof document === 'undefined') return ''
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 200
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    ctx.fillStyle = lighter(color)
    ctx.fillRect(0, 0, 200, 200)
    ctx.fillStyle = color
    // 2 px each side: 4 px of grout between two tiles once repeated.
    ctx.fillRect(2, 2, 196, 196)
    const url = canvas.toDataURL('image/png')
    if (!url || url === 'data:,') return ''
    tileCache.set(color, url)
    return url
  } catch {
    return ''
  }
}

/** There is no linoleum or carpet floor type: linoleum draws with the laminate look, carpet as a
 *  plain floor (the concrete look) in its colour. */
export function floorTypeFor(t: FinishFloor['type']): FloorType {
  if (t === 'linoleum') return 'laminate'
  if (t === 'carpet') return 'concrete'
  return t
}

/**
 * The design as the 3D draws it at `view`, with the old finish where it still stands (spec
 * "Stage views"): at the early stages an old finish shows unless its strip is ticked (bare plaster
 * at Demontaj itself); from Bo'yoq (walls) and Pol (floor) on, the new pick if any, else the old.
 * Never changes `ds`; without an existingFinish it is stagedDesignState.
 */
export function effectiveDesignState(
  ds: DesignState, view: ViewStage, stages: readonly PhaseKey[], wallIds: readonly string[],
  wallHeightM: number = DEFAULT_WALL_HEIGHT_M,
): DesignState {
  const staged = stagedDesignState(ds, view, stages)
  const ef = ds.existingFinish
  if (!ef) return staged
  const out: DesignState = { ...staged, wallCoverings: { ...staged.wallCoverings } }

  const wallsEarly = !drawnAt('boyoq', view, stages)
  for (const id of ['ALL', ...wallIds.filter((w) => w !== 'ALL')]) {
    const old = oldWallOf(ef, id)
    if (!old) continue
    const stagedC = resolveWallCovering(staged.wallCoverings, id)
    // A mural belongs to one wall: one read for every wall (photos, "ALL") draws none.
    const opts = { wallHeightM, mural: id !== 'ALL' && !!ef.walls[id] }
    let c: WallCovering
    if (wallsEarly) {
      const stripped = !!(ds.demolition?.walls?.[id] ?? ds.demolition?.walls?.ALL)
      c = !stripped ? coveringFor(old, opts) : view === 'demontaj' ? { kind: 'plaster' } : stagedC
    } else {
      c = wallTouched(ds, id) ? stagedC : coveringFor(old, opts)
    }
    out.wallCoverings[id] = c
  }

  const showOld = !!ef.floor && (!drawnAt('pol', view, stages) ? !ds.demolition?.floor : !floorTouched(ds))
  if (ef.floor && showOld) {
    out.floorType = floorTypeFor(ef.floor.type)
    out.floorConfigured = true
    out.floorTexture = null
    out.floorPattern = null
    out.renderFloorColor = ef.floor.color
  } else {
    // Render-only: never carried over from `ds` when the old floor is not what is drawn.
    delete out.renderFloorColor
  }

  // The ceiling has no strip: the old one stands until a new ceiling is built (Bo'yoq on).
  if (ef.ceiling && (!drawnAt('boyoq', view, stages) || !ceilingTouched(ds))) {
    out.ceiling = { design: oldCeilingDesign(ef.ceiling), settings: { color: ef.ceiling.color } }
  }
  return out
}
