/** Compare aligned captures from one camera. A warning is evidence for review,
 * not an object count or a guarantee that a render is identical. */
export interface RenderComparison {
  changed: boolean
  changedFraction: number
  possibleAddedLight: boolean
}

const width = 384
const height = width / 2
const block = 16

async function sample(url: string) {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('Could not load panorama'))
    image.src = url
  })
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height).data
}

function brightness(rgb: Uint8ClampedArray, i: number) {
  return (rgb[i] + 2 * rgb[i + 1] + rgb[i + 2]) / 4
}

// A bright spot or strip against a darker ceiling, including at the panorama seam.
function peak(rgb: Uint8ClampedArray, x: number, y: number) {
  const at = (dx: number, dy: number) =>
    brightness(rgb, 4 * ((y + dy) * width + (x + dx + width) % width))
  return Math.max(
    at(0, 0) - Math.max(at(-6, 0), at(6, 0)),
    at(0, 0) - Math.max(at(0, -6), at(0, 6)),
  )
}

export function compareSamples(a: Uint8ClampedArray, b: Uint8ClampedArray): RenderComparison {
  if (a.length !== width * height * 4 || a.length !== b.length) throw new Error('Invalid sample size')
  let total = 0, different = 0, possibleAddedLight = false
  for (let top = 0; top < height; top += block) {
    // Equirectangular panoramas stretch the floor and ceiling poles.
    const weight = Math.sin(Math.PI * (top + block / 2) / height)
    for (let left = 0; left < width; left += block) {
      let aa = 0, ab = 0, bb = 0, peaks = 0
      for (let y = top; y < top + block; y++) {
        for (let x = left; x < left + block; x++) {
          const i = 4 * (y * width + x)
          if (y >= 6 && y < height / 3 && brightness(b, i) > 238 &&
              peak(b, x, y) > 32 && peak(a, x, y) < 12) peaks++
          // RGB gradients retain coloured motifs. Local correlation ignores
          // constant exposure offsets and proportional changes in contrast.
          for (const delta of [x + 2 < width ? 8 : 8 - width * 4, 8 * width]) {
            if (i + delta >= a.length) continue
            for (let c = i; c < i + 3; c++) {
              const da = a[c] - a[c + delta], db = b[c] - b[c + delta]
              aa += da * da
              ab += da * db
              bb += db * db
            }
          }
        }
      }
      if (peaks >= 6) possibleAddedLight = true
      total += weight
      // Suppress JPEG noise and smooth shadows below 8/255 RMS contrast.
      if (Math.max(aa, bb) > block * block * 6 * 8 ** 2 && ab < 0.45 * Math.sqrt(aa * bb) + 1) {
        different += weight
      }
    }
  }
  const changedFraction = different / total
  return { changed: possibleAddedLight || changedFraction > 0.02, changedFraction, possibleAddedLight }
}

export async function compareRender(sourceUrl: string, outputUrl: string): Promise<RenderComparison> {
  const [a, b] = await Promise.all([sample(sourceUrl), sample(outputUrl)])
  return compareSamples(a, b)
}
