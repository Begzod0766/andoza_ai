import type { DESIGN_PRESETS } from '@/lib/aiDesignPresets'
import type { TKey } from '@/i18n'

type Preset = (typeof DESIGN_PRESETS)[number]

/** The colours a ready-made style's card is drawn in: a small room in the style's own finish. */
export interface PresetSwatch {
  wall: string
  /** The accent wall, or the wallpaper's pattern colour. */
  accent: string
  floor: string
  /** A sofa block that stands out from the wall. */
  sofa: string
  /** Its distinct colours, wall first, at most four. */
  palette: string[]
}

/** A floor with no tint of its own, by material. */
const FLOOR_BY_TYPE: Record<string, string> = {
  tile: '#dcdcd8', concrete: '#9a9893', laminate: '#b8946a', parquet: '#a87c52',
}
const FALLBACK_WALL = '#eeeae4'

const hex = (c: string | null | undefined): string | null => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null)
const luminance = (c: string) => (parseInt(c.slice(1, 3), 16) * 299 + parseInt(c.slice(3, 5), 16) * 587 + parseInt(c.slice(5, 7), 16) * 114) / 1000

export function presetSwatch(preset: Preset): PresetSwatch {
  const main = preset.walls.main
  const wall = (main?.type === 'paint' ? hex(main.color) : main?.type === 'oboy' ? hex(main.base_color) : hex(main?.colors[0])) ?? FALLBACK_WALL
  const accent = hex(preset.walls.accent?.color) ?? (main?.type === 'oboy' ? hex(main.accent_color) : null) ?? wall
  const floor = hex(preset.floor.tint) ?? FLOOR_BY_TYPE[preset.floor.type] ?? FLOOR_BY_TYPE.parquet
  const sofa = luminance(wall) < 110 ? '#c9c6bf' : '#6f6d69'
  const palette = [...new Set([wall, accent, floor, sofa])].slice(0, 4)
  return { wall, accent, floor, sofa, palette }
}

/**
 * The photo on a style's card: drawn once per style by `backend/scripts/preset_images.py` from the
 * preset itself and kept in `public/presets/`. A style with no photo yet shows its drawing instead.
 */
export const presetImageUrl = (id: string): string => `${import.meta.env.BASE_URL}presets/${id}.webp`

/** The card's one-line description: the label's sibling `short` key. */
export const presetShortKey = (preset: Preset): TKey => preset.labelKey.replace(/\.label$/, '.short') as TKey
