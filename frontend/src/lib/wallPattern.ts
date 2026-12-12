/**
 * A composite old wall (scan gap #4, 2026-12-11): strips of a second finish over the base colour
 * (the owner's office: grey concrete-look panels with walnut strips), or large panels with
 * visible joints. Drawn as a procedural texture of ONE period, repeated every `spacingM`.
 *
 * Since 2026-12-12 (the computer classroom, scan 44ef415a): `diagonal` stripes at `angleDeg` from
 * the floor, optionally alternating with `secondColor`, and a `chevron` band of arrows
 * `bandHeightM` high whose top is `bandTopM` below the ceiling. A diagonal repeats in a tile one
 * stripe across; a chevron tile is one arrow wide and the whole wall high, so the band stays put.
 */
export type PatternType = 'stripes' | 'panels' | 'diagonal' | 'chevron'
export type AccentKind = 'wood' | 'paint' | 'stone' | 'other'
export type PatternOrientation = 'vertical' | 'horizontal'
export type ChevronPoints = 'left' | 'right'

export interface WallPattern {
  type: PatternType
  /** The strip or joint colour; the wall's own colour is the base. */
  accentColor: string
  accentKind: AccentKind
  /** One strip's width, stripes only. */
  accentWidthM?: number
  /** Stripes and diagonal: centre to centre (across the stripes). Panels: one panel's width.
   *  Chevron: one arrow's width along the band. */
  spacingM: number
  /** Stripes and panels only; the others ignore it. */
  orientation: PatternOrientation
  /** Diagonal: degrees from the floor, 15–75 by size; negative falls to the right. */
  angleDeg?: number
  /** Diagonal: a second stripe colour, half a period from the first. */
  secondColor?: string
  /** Chevron: metres from the ceiling down to the band's top. */
  bandTopM?: number
  /** Chevron: the band's height in metres. */
  bandHeightM?: number
  /** Chevron: where the arrows point, as seen facing the wall. */
  points?: ChevronPoints
}

export const PATTERN_TYPES: PatternType[] = ['stripes', 'panels', 'diagonal', 'chevron']
export const ACCENT_KINDS: AccentKind[] = ['wood', 'paint', 'stone', 'other']
/** The joint between two panels. */
export const PANEL_JOINT_M = 0.01
const SPACING_MIN = 0.1
const SPACING_MAX = 6
const WIDTH_MIN = 0.02
const ANGLE_MIN = 15
const ANGLE_MAX = 75
const BAND_H_MIN = 0.1
const BAND_H_MAX = 1.5
/** Texture resolution: 128 px a metre keeps a 6 m period at 768 px. */
const PX_PER_M = 128
/** No pattern texture is bigger than this a side (a steep diagonal's tile is tall). */
const MAX_TEX_PX = 2048
/** The height a chevron tile is drawn for when the wall's own is not known. */
export const DEFAULT_WALL_HEIGHT_M = 2.7

const round2 = (v: number) => Math.round(v * 100) / 100

/** The accent bands inside one period, measured across the stripes from the period's start. */
export function patternBands(p: WallPattern): { offsetM: number; widthM: number }[] {
  if (p.type === 'panels') return [{ offsetM: 0, widthM: PANEL_JOINT_M }]
  const w = p.accentWidthM ?? 0
  return [{ offsetM: round2((p.spacingM - w) / 2), widthM: w }]
}

/** What the editor starts from when the user picks a type. */
export function defaultPattern(type: PatternType, base: string): WallPattern {
  if (type === 'stripes') {
    return { type, accentColor: '#6B4A2E', accentKind: 'wood', accentWidthM: 0.5, spacingM: 1.5, orientation: 'vertical' }
  }
  if (type === 'diagonal') {
    return { type, accentColor: '#1A1A1A', accentKind: 'paint', accentWidthM: 0.3, spacingM: 1, angleDeg: 45, orientation: 'vertical' }
  }
  if (type === 'chevron') {
    return { type, accentColor: '#1A1A1A', accentKind: 'paint', spacingM: 0.4, bandTopM: 0, bandHeightM: 0.4, points: 'right', orientation: 'vertical' }
  }
  return { type, accentColor: shade(base, 0.6), accentKind: 'other', spacingM: 1.2, orientation: 'vertical' }
}

const clamp = (v: number | undefined, lo: number, hi: number, dflt: number) =>
  Math.min(hi, Math.max(lo, Number.isFinite(v) ? v! : dflt))

/** Spacing within 0.1–6 m; a strip at least 2 cm and narrower than its period (two strips
 *  with a second colour); a diagonal 15–75° by size; a chevron band 0.1–1.5 m high. Fields
 *  another type uses are dropped. */
export function clampPattern(p: WallPattern): WallPattern {
  const spacingM = round2(clamp(p.spacingM, SPACING_MIN, SPACING_MAX, 1))
  const {
    accentWidthM, angleDeg, secondColor, bandTopM, bandHeightM, points, ...rest
  } = p
  const base: WallPattern = { ...rest, spacingM }
  if (p.type === 'stripes' || p.type === 'diagonal') {
    const two = p.type === 'diagonal' && !!secondColor
    const w = round2(Math.min((two ? spacingM / 2 : spacingM) - 0.01, Math.max(WIDTH_MIN, Number.isFinite(accentWidthM) ? accentWidthM! : WIDTH_MIN)))
    if (p.type === 'stripes') return { ...base, accentWidthM: w }
    const a = Number.isFinite(angleDeg) && angleDeg !== 0 ? angleDeg! : 45
    const out: WallPattern = { ...base, accentWidthM: w, angleDeg: Math.sign(a) * clamp(Math.abs(a), ANGLE_MIN, ANGLE_MAX, 45) }
    if (two) out.secondColor = secondColor
    return out
  }
  if (p.type === 'chevron') {
    return {
      ...base,
      bandTopM: round2(clamp(bandTopM, 0, 3, 0)),
      bandHeightM: round2(clamp(bandHeightM, BAND_H_MIN, BAND_H_MAX, 0.4)),
      points: points === 'left' ? 'left' : 'right',
    }
  }
  return base
}

/** A point in metres: `x` along the wall from the tile's left edge, `y` UP from its bottom. */
export type Pt = [number, number]

/**
 * One tile of a diagonal (pure geometry, metres): `widthM` across and `heightM` up hold exactly
 * one period, so the tile repeats seamlessly both ways. Each band is a parallelogram given by
 * its lower edge's height at the tile's left edge (`y0M`) and its height measured straight up
 * (`riseM`); the edge climbs `heightM` over `widthM` (rising to the right, mirrored for a negative
 * angle). The second colour sits half a period from the first.
 */
export function diagonalTile(p: WallPattern): {
  widthM: number; heightM: number; mirrored: boolean; bands: { color: string; y0M: number; riseM: number }[]
} {
  const a = (clamp(Math.abs(p.angleDeg ?? 45), ANGLE_MIN, ANGLE_MAX, 45) * Math.PI) / 180
  const s = p.spacingM
  const widthM = s / Math.sin(a)
  const heightM = s / Math.cos(a)
  const riseM = (p.accentWidthM ?? 0) / Math.cos(a)
  const bands = [{ color: p.accentColor, y0M: 0, riseM }]
  if (p.secondColor) bands.push({ color: p.secondColor, y0M: heightM / 2, riseM })
  return { widthM, heightM, mirrored: (p.angleDeg ?? 45) < 0, bands }
}

/**
 * One tile of a chevron band (pure geometry, metres): one arrow wide (`spacingM`) and the whole
 * wall high, the band `bandTopM` below the top. `arrow` is the accent arrow's outline (y up from
 * the floor) pointing right; half the period is accent, half the base. Its tip reaches past the
 * tile's right edge, so it is drawn again one period to the left.
 */
export function chevronTile(p: WallPattern, wallHeightM = DEFAULT_WALL_HEIGHT_M): {
  widthM: number; heightM: number; bandTopM: number; bandHeightM: number; arrow: Pt[]; mirrored: boolean
} {
  const heightM = wallHeightM > 0 ? wallHeightM : DEFAULT_WALL_HEIGHT_M
  const bandHeightM = Math.min(heightM, clamp(p.bandHeightM, BAND_H_MIN, BAND_H_MAX, 0.4))
  const bandTopM = Math.min(heightM - bandHeightM, Math.max(0, p.bandTopM ?? 0))
  const w = p.spacingM
  const top = heightM - bandTopM
  const bottom = top - bandHeightM
  const mid = (top + bottom) / 2
  const d = bandHeightM / 2 // a 45° arrow
  const arrow: Pt[] = [[0, top], [w / 2, top], [w / 2 + d, mid], [w / 2, bottom], [0, bottom], [d, mid]]
  return { widthM: w, heightM, bandTopM, bandHeightM, arrow, mirrored: p.points === 'left' }
}

/** `hex` times `f` per channel (f < 1 darker). */
function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)))
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')
}

/** A CSS background for the row's swatch: base with one accent band (two for a two-colour
 *  diagonal, slanted; a chevron as a band across the top). */
export function patternSwatch(base: string, p: WallPattern): string {
  if (p.type === 'diagonal') {
    // Across the stripes: 180° − angle points down-right, square to stripes rising to the right.
    const dir = `${180 - (p.angleDeg ?? 45)}deg`
    const second = p.secondColor ?? base
    return `repeating-linear-gradient(${dir}, ${base} 0 4px, ${p.accentColor} 4px 8px, ${base} 8px 12px, ${second} 12px 16px)`
  }
  if (p.type === 'chevron') {
    return `linear-gradient(180deg, ${base} 0 15%, ${p.accentColor} 15% 50%, ${base} 50% 100%)`
  }
  const dir = p.orientation === 'vertical' ? '90deg' : '180deg'
  return `linear-gradient(${dir}, ${base} 0 40%, ${p.accentColor} 40% 70%, ${base} 70% 100%)`
}

const cache = new Map<string, string>()
const texCache = new Map<string, PatternTexture | null>()

export interface PatternTexture {
  url: string
  /** The tile's size on the wall: it repeats every widthM along and heightM up. */
  widthM: number
  heightM: number
}

/** Pixels a metre for a tile this big, so neither side passes MAX_TEX_PX. */
export function tilePxPerM(widthM: number, heightM: number): number {
  return Math.min(PX_PER_M, MAX_TEX_PX / Math.max(widthM, heightM))
}

/**
 * Any pattern as a repeating tile and its size on the wall. Stripes and panels are one square
 * period; a diagonal its tile (diagonalTile); a chevron one arrow by `wallHeightM` (chevronTile).
 * The size is given from the pixels drawn, so the texture's aspect matches it exactly. null
 * without a canvas (jsdom).
 */
export function patternTexture(base: string, p: WallPattern, wallHeightM = DEFAULT_WALL_HEIGHT_M): PatternTexture | null {
  if (p.type === 'stripes' || p.type === 'panels') {
    const url = patternTextureUrl(base, p)
    return url ? { url, widthM: p.spacingM, heightM: p.spacingM } : null
  }
  const key = JSON.stringify([base, p, p.type === 'chevron' ? round2(wallHeightM) : 0])
  if (texCache.has(key)) return texCache.get(key)!
  const out = p.type === 'diagonal' ? drawDiagonal(base, p) : drawChevron(base, p, wallHeightM)
  if (out) texCache.set(key, out)
  return out
}

/** A canvas of w×h px with a y-up context, or null (jsdom). */
function upCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  return { canvas, ctx }
}

function poly(ctx: CanvasRenderingContext2D, pts: Pt[], color: string, toPx: (p: Pt) => Pt) {
  ctx.fillStyle = color
  ctx.beginPath()
  pts.forEach((pt, i) => {
    const [x, y] = toPx(pt)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.closePath()
  ctx.fill()
}

function finish(canvas: HTMLCanvasElement, wPx: number, hPx: number, ppm: number): PatternTexture | null {
  const url = canvas.toDataURL('image/png')
  if (!url || url === 'data:,') return null
  return { url, widthM: wPx / ppm, heightM: hPx / ppm }
}

function drawDiagonal(base: string, p: WallPattern): PatternTexture | null {
  try {
    const t = diagonalTile(p)
    const ppm = tilePxPerM(t.widthM, t.heightM)
    const wPx = Math.max(4, Math.round(t.widthM * ppm))
    const hPx = Math.max(4, Math.round(t.heightM * ppm))
    const c = upCanvas(wPx, hPx)
    if (!c) return null
    const { canvas, ctx } = c
    ctx.fillStyle = base
    ctx.fillRect(0, 0, wPx, hPx)
    // In px, the edge climbs exactly hPx over wPx: seamless whatever the rounding did.
    const k = hPx / t.heightM
    const toPx = ([x, y]: Pt): Pt => [t.mirrored ? wPx - x : x, hPx - y]
    for (const b of t.bands) {
      const y0 = b.y0M * k
      const r = b.riseM * k
      for (const shift of [-2, -1, 0, 1]) {
        const y = y0 + shift * hPx
        poly(ctx, [[0, y], [wPx, y + hPx], [wPx, y + hPx + r], [0, y + r]], b.color, toPx)
      }
    }
    return finish(canvas, wPx, hPx, ppm)
  } catch {
    return null
  }
}

function drawChevron(base: string, p: WallPattern, wallHeightM: number): PatternTexture | null {
  try {
    const t = chevronTile(p, wallHeightM)
    const ppm = tilePxPerM(t.widthM, t.heightM)
    const wPx = Math.max(4, Math.round(t.widthM * ppm))
    const hPx = Math.max(4, Math.round(t.heightM * ppm))
    const c = upCanvas(wPx, hPx)
    if (!c) return null
    const { canvas, ctx } = c
    ctx.fillStyle = base
    ctx.fillRect(0, 0, wPx, hPx)
    const kx = wPx / t.widthM
    const ky = hPx / t.heightM
    for (const shift of [-1, 0]) {
      const toPx = ([x, y]: Pt): Pt => {
        const px = (x + shift * t.widthM) * kx
        return [t.mirrored ? wPx - px : px, hPx - y * ky]
      }
      poly(ctx, t.arrow, p.accentColor, toPx)
    }
    return finish(canvas, wPx, hPx, ppm)
  } catch {
    return null
  }
}

/**
 * One period of a stripes or panels pattern on a square canvas (`spacingM` a side), as a PNG data
 * URL, memoised. '' when there is no canvas (jsdom): callers then draw the base as paint.
 */
export function patternTextureUrl(base: string, p: WallPattern): string {
  const key = JSON.stringify([base, p])
  const hit = cache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return ''
  try {
    const size = Math.max(16, Math.round(p.spacingM * PX_PER_M))
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    const vertical = p.orientation === 'vertical'
    // (across, length) → canvas rect: vertical bands run down the height, horizontal ones across.
    const rect = (a: number, w: number) => {
      if (vertical) ctx.fillRect(a, 0, w, size)
      else ctx.fillRect(0, a, size, w)
    }
    ctx.fillStyle = base
    ctx.fillRect(0, 0, size, size)
    for (const b of patternBands(p)) {
      const a = Math.round(b.offsetM * PX_PER_M)
      const w = Math.max(1, Math.round(b.widthM * PX_PER_M))
      ctx.fillStyle = p.accentColor
      rect(a, w)
      if (p.accentKind === 'wood' && w > 4) {
        // Grain: thin darker lines along the strip, at fixed spots so the texture is stable.
        ctx.fillStyle = shade(p.accentColor, 0.78)
        for (const f of [0.12, 0.27, 0.41, 0.58, 0.73, 0.88]) rect(a + Math.round(w * f), 1)
      }
    }
    const url = canvas.toDataURL('image/png')
    if (!url || url === 'data:,') return ''
    cache.set(key, url)
    return url
  } catch {
    return ''
  }
}
