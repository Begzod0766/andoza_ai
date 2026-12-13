/**
 * The average colour of a photo covering, for the render prompt (`lib/renderPrompt`).
 *
 * A papered wall stores a white tint, not the paper's colour, so the prompt had nothing to say
 * about it and the render service picked dark grey paper (renders 2026-12-13). The image is the
 * one the Studio already draws, so it is usually in the browser's cache. Best-effort: an image
 * that does not load, or a canvas the browser will not read, gives no colour rather than an error.
 */

const cache = new Map<string, string | null>()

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

function sampleOne(url: string, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const timer = setTimeout(() => resolve(null), timeoutMs)
    img.onload = () => {
      clearTimeout(timer)
      try {
        const size = 24
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, size, size)
        resolve(averageHex(ctx.getImageData(0, 0, size, size).data))
      } catch {
        resolve(null) // a tainted canvas
      }
    }
    img.onerror = () => { clearTimeout(timer); resolve(null) }
    img.src = url
  })
}

/** url → hex for every url that could be read; the ones that could not are left out. */
export async function sampleTextureColours(urls: string[], timeoutMs = 4000): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  await Promise.all([...new Set(urls)].map(async (url) => {
    if (!cache.has(url)) cache.set(url, await sampleOne(url, timeoutMs))
    const hex = cache.get(url)
    if (hex) out[url] = hex
  }))
  return out
}
