/**
 * A composite old wall (scan gap #4, 2026-12-11): strips of a second finish over the base colour
 * (the owner's office: grey concrete-look panels with walnut strips), or large panels with
 * visible joints. Drawn as a procedural texture of ONE period, repeated every `spacingM`.
 */
export type PatternType = 'stripes' | 'panels'
export type AccentKind = 'wood' | 'paint' | 'stone' | 'other'
export type PatternOrientation = 'vertical' | 'horizontal'

export interface WallPattern {
  type: PatternType
  /** The strip or joint colour; the wall's own colour is the base. */
  accentColor: string
  accentKind: AccentKind
  /** One strip's width, stripes only. */
  accentWidthM?: number
  /** Stripes: centre to centre. Panels: one panel's width. */
  spacingM: number
  orientation: PatternOrientation
}

export const PATTERN_TYPES: PatternType[] = ['stripes', 'panels']
export const ACCENT_KINDS: AccentKind[] = ['wood', 'paint', 'stone', 'other']
/** The joint between two panels. */
export const PANEL_JOINT_M = 0.01
const SPACING_MIN = 0.1
const SPACING_MAX = 6
const WIDTH_MIN = 0.02
/** Texture resolution: 128 px a metre keeps a 6 m period at 768 px. */
const PX_PER_M = 128

const round2 = (v: number) => Math.round(v * 100) / 100

/** The accent bands inside one period, measured across the stripes from the period's start. */
export function patternBands(p: WallPattern): { offsetM: number; widthM: number }[] {
  if (p.type === 'panels') return [{ offsetM: 0, widthM: PANEL_JOINT_M }]
  const w = p.accentWidthM ?? 0
  return [{ offsetM: round2((p.spacingM - w) / 2), widthM: w }]
}

/** What the editor starts from when the user picks a type. */
export function defaultPattern(type: PatternType, base: string): WallPattern {
  return type === 'stripes'
    ? { type, accentColor: '#6B4A2E', accentKind: 'wood', accentWidthM: 0.5, spacingM: 1.5, orientation: 'vertical' }
    : { type, accentColor: shade(base, 0.6), accentKind: 'other', spacingM: 1.2, orientation: 'vertical' }
}

/** Spacing within 0.1–6 m; a strip at least 2 cm and narrower than its period. */
export function clampPattern(p: WallPattern): WallPattern {
  const spacingM = round2(Math.min(SPACING_MAX, Math.max(SPACING_MIN, Number.isFinite(p.spacingM) ? p.spacingM : 1)))
  if (p.type !== 'stripes') {
    const { accentWidthM: _drop, ...rest } = p
    return { ...rest, spacingM }
  }
  const w = Number.isFinite(p.accentWidthM) ? p.accentWidthM! : WIDTH_MIN
  return { ...p, spacingM, accentWidthM: round2(Math.min(spacingM - 0.01, Math.max(WIDTH_MIN, w))) }
}

/** `hex` times `f` per channel (f < 1 darker). */
function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)))
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')
}

/** A CSS background for the row's swatch: base with one accent band. */
export function patternSwatch(base: string, p: WallPattern): string {
  const dir = p.orientation === 'vertical' ? '90deg' : '180deg'
  return `linear-gradient(${dir}, ${base} 0 40%, ${p.accentColor} 40% 70%, ${base} 70% 100%)`
}

const cache = new Map<string, string>()

/**
 * One period of the pattern on a square canvas (`spacingM` a side), as a PNG data URL, memoised.
 * '' when there is no canvas (jsdom): callers then draw the base as paint.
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
