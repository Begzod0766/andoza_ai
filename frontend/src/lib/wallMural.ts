/**
 * A mural on an old wall (scan, 2026-12-12: the classroom's colourful portrait): where it is on the
 * wall, its main colours and, when the frame could be cropped, the crop in our storage. Drawn as a
 * decal over the wall's finish: the crop when it loads, else a picture made from its colours.
 * Render-only, like every old finish: the estimate never reads it.
 */
export interface WallMural {
  /** Left edge, fraction of the wall's length from its left end as seen facing it. */
  x: number
  /** Top edge, fraction of the wall's height from the ceiling. */
  y: number
  width: number
  height: number
  /** Up to 4 main colours, #RRGGBB. */
  colors: string[]
  /** The crop, in our storage. */
  imageUrl?: string
}

/** A picture on a wall face, in fractions of the wall (x from the left as seen from inside the
 *  room, y from the top). `fallbackUrl` is drawn while `url` loads and if it fails. */
export interface WallDecal {
  url: string
  fallbackUrl?: string
  x: number
  y: number
  w: number
  h: number
}

/** Where a decal sits on a wall `lengthM` × `heightM`, in metres: its centre from the wall's
 *  centre (x to the right as seen facing it, y up) and its size. Clipped to the wall. */
export function decalPlacement(d: Pick<WallDecal, 'x' | 'y' | 'w' | 'h'>, lengthM: number, heightM: number): {
  cxM: number; cyM: number; wM: number; hM: number
} {
  const f = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)
  const w = f(d.w)
  const h = f(d.h)
  const x = Math.min(f(d.x), 1 - w)
  const y = Math.min(f(d.y), 1 - h)
  return {
    cxM: (x + w / 2 - 0.5) * lengthM,
    cyM: (0.5 - y - h / 2) * heightM,
    wM: w * lengthM,
    hM: h * heightM,
  }
}

/** Facets of the colour picture: [x0, y0, x1, y1, x2, y2] in a unit square, colour index. Fixed so
 *  the picture never changes between renders. */
export function muralFacets(n: number): { tri: number[]; color: number }[] {
  const out: { tri: number[]; color: number }[] = []
  const g = 4
  let seed = 7
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 }
  for (let i = 0; i < g; i++) {
    for (let j = 0; j < g; j++) {
      const x0 = i / g, y0 = j / g, x1 = (i + 1) / g, y1 = (j + 1) / g
      out.push({ tri: [x0, y0, x1, y0, x0, y1], color: Math.floor(rnd() * n) })
      out.push({ tri: [x1, y0, x1, y1, x0, y1], color: Math.floor(rnd() * n) })
    }
  }
  return out
}

const placeholderCache = new Map<string, string>()

/** A faceted picture in the mural's colours, as a PNG data URL; '' without a canvas (jsdom). */
export function muralPlaceholderUrl(colors: readonly string[]): string {
  const cs = colors.length ? colors : ['#888888']
  const key = cs.join(',')
  const hit = placeholderCache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return ''
  try {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    for (const f of muralFacets(cs.length)) {
      ctx.fillStyle = cs[f.color]
      ctx.beginPath()
      ctx.moveTo(f.tri[0] * size, f.tri[1] * size)
      ctx.lineTo(f.tri[2] * size, f.tri[3] * size)
      ctx.lineTo(f.tri[4] * size, f.tri[5] * size)
      ctx.closePath()
      ctx.fill()
    }
    const url = canvas.toDataURL('image/png')
    if (!url || url === 'data:,') return ''
    placeholderCache.set(key, url)
    return url
  } catch {
    return ''
  }
}

/** The decal a mural draws as, or null when there is nothing to draw (no crop, no canvas). */
export function muralDecal(m: WallMural): WallDecal | null {
  const fallback = muralPlaceholderUrl(m.colors)
  const url = m.imageUrl || fallback
  if (!url) return null
  const d: WallDecal = { url, x: m.x, y: m.y, w: m.width, h: m.height }
  if (m.imageUrl && fallback) d.fallbackUrl = fallback
  return d
}
