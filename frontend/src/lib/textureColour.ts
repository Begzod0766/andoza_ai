/**
 * The average colour of a photo covering, for the render prompt (`lib/renderPrompt`).
 *
 * A papered wall stores a white tint, not the paper's colour, so the prompt had nothing to say
 * about it and the render service picked dark grey paper (renders 2026-12-13). The image is the
 * one the Studio already draws, so it is usually in the browser's cache. Best-effort: an image
 * that does not load, or a canvas the browser will not read, gives no colour rather than an error.
 */

const cache = new Map<string, TextureProfile | null>()

function toHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}

/** The mean of RGBA pixels, ignoring transparent ones; null when none are opaque. */
export function averageHex(data: ArrayLike<number>): string | null {
  let r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
  }
  return n ? toHex(r / n, g / n, b / n) : null
}

/** What the render prompt says about a photo covering (spec 2026-12-19-anjan-wallpaper-render):
 *  its ground colour, the colours of the drawing on it and how strong that drawing is. */
export interface TextureProfile {
  /** Mean colour. */
  base: string
  /** Mean of the darkest 8 % of pixels by luminance — the drawing on a light paper. */
  dark: string
  /** Mean of the lightest 8 %. */
  light: string
  /** Spread of the luminance, 0–255: how strong the pattern is. */
  std: number
  /** Distinct chromatic inks that disappear when averaged together. */
  accents?: string[]
}

/** The profile of RGBA pixels, ignoring transparent ones; null when none are opaque. */
export function textureProfile(data: ArrayLike<number>): TextureProfile | null {
  const px: Array<[number, number, number, number]> = []
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const r = data[i], g = data[i + 1], b = data[i + 2]
    px.push([r, g, b, 0.2126 * r + 0.7152 * g + 0.0722 * b])
  }
  if (!px.length) return null
  const mean = (list: typeof px) => {
    let r = 0, g = 0, b = 0
    for (const p of list) { r += p[0]; g += p[1]; b += p[2] }
    return toHex(r / list.length, g / list.length, b / list.length)
  }
  const lum = px.reduce((s, p) => s + p[3], 0) / px.length
  const std = Math.sqrt(px.reduce((s, p) => s + (p[3] - lum) ** 2, 0) / px.length)
  const sorted = [...px].sort((a, b) => a[3] - b[3])
  const n = Math.max(1, Math.round(px.length * 0.08))
  // Group vivid pixels by hue before averaging. A pale blue flower and a green
  // stem of similar luminance otherwise collapse into one grey ink.
  const buckets = new Map<number, typeof px>()
  for (const pixel of px) {
    const [r, g, b] = pixel
    const max = Math.max(r, g, b)
    const delta = max - Math.min(r, g, b)
    if (delta < 24) continue
    const hue = max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta
    const key = Math.round((hue + 6) * 2) % 12
    const bucket = buckets.get(key) ?? []
    bucket.push(pixel)
    buckets.set(key, bucket)
  }
  const accents = [...buckets.values()].filter(group => group.length >= px.length * 0.005)
    .sort((a, b) => b.length - a.length).slice(0, 4).map(mean)
  return { accents, base: mean(px), dark: mean(sorted.slice(0, n)), light: mean(sorted.slice(-n)), std: Math.round(std * 10) / 10 }
}

/** Side of the square the photo is drawn into to be read: big enough that a fine drawing survives. */
const SAMPLE_PX = 256

function sampleOne(url: string, timeoutMs: number): Promise<TextureProfile | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const timer = setTimeout(() => resolve(null), timeoutMs)
    img.onload = () => {
      clearTimeout(timer)
      try {
        const size = SAMPLE_PX
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, size, size)
        resolve(textureProfile(ctx.getImageData(0, 0, size, size).data))
      } catch {
        resolve(null) // a tainted canvas
      }
    }
    img.onerror = () => { clearTimeout(timer); resolve(null) }
    img.src = url
  })
}

/** url → profile for every url that could be read; the ones that could not are left out. */
export async function sampleTextureProfiles(urls: string[], timeoutMs = 4000): Promise<Record<string, TextureProfile>> {
  const out: Record<string, TextureProfile> = {}
  await Promise.all([...new Set(urls)].map(async (url) => {
    if (!cache.has(url)) cache.set(url, await sampleOne(url, timeoutMs))
    const profile = cache.get(url)
    if (profile) out[url] = profile
  }))
  return out
}
