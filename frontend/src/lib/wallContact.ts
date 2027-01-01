import { Float32BufferAttribute, PlaneGeometry } from 'three'

// Short bands, in metres. Sample the same profile on every cut of the wall.
// At 40 cm the calibrated paint and paper colour must be exactly unchanged.
const BANDS = [0.05, 0.14, 0.26, 0.4]
const FALLOFF = [1, 0.66, 0.32, 0.1, 0]

function falloff(distance: number) {
  let start = 0
  for (let i = 0; i < BANDS.length; i++) {
    const end = BANDS[i]
    if (distance < end) return FALLOFF[i] + (FALLOFF[i + 1] - FALLOFF[i]) * Math.max(0, distance - start) / (end - start)
    start = end
  }
  return 0
}

function stops(offset: number, size: number, extent: number) {
  const inside = BANDS.flatMap(d => [d - offset, extent - d - offset])
    .concat(extent < 0.8 ? [extent / 2 - offset] : [])
    .filter(x => x > 1e-6 && x < size - 1e-6)
    .sort((a, b) => a - b)
  return [0, ...inside.filter((x, i) => !i || x - inside[i - 1] > 1e-6), size]
}

/**
 * Approximate the loss of indirect light close to the floor, ceiling and walls.
 * Tint a few vertices on the existing surface instead of projecting another
 * layer. The wall's complete frame drives the colour, the segment's own frame
 * still drives its UVs. Cutting a door or splitting a tile band adds no seam.
 */
export function wallContactPlane(
  width: number, height: number, left: number, bottom: number, wallWidth: number, wallHeight: number,
): PlaneGeometry {
  return contactPlane(width, height, left, bottom, wallWidth, wallHeight, false)
}

/** The flat floor extends 2 cm behind each wall. Keep its original UV rectangle
 * and pick surface, but measure contact from the actual skirting line. */
export function floorContactPlane(width: number, depth: number): PlaneGeometry {
  return contactPlane(width + 0.04, depth + 0.04, -0.02, -0.02, width, depth, true)
}

/** Unlike the floor, the flat ceiling stops exactly at the wall plane. */
export function ceilingContactPlane(width: number, depth: number): PlaneGeometry {
  return contactPlane(width, depth, 0, 0, width, depth, true)
}

function contactPlane(
  width: number, height: number, left: number, bottom: number, wallWidth: number, wallHeight: number,
  horizontal: boolean,
): PlaneGeometry {
  const xs = stops(left, width, wallWidth)
  const ys = stops(bottom, height, wallHeight).reverse()
  const geo = new PlaneGeometry(width, height, xs.length - 1, ys.length - 1)
  const { position, uv } = geo.attributes
  const colors = new Float32BufferAttribute(new Float32Array(position.count * 3), 3)
  let i = 0
  for (const y of ys) {
    const vertical = horizontal
      ? 1 - 0.18 * falloff(Math.min(bottom + y, wallHeight - bottom - y))
      : 1 - 0.21 * falloff(bottom + y) - 0.14 * falloff(wallHeight - bottom - y)
    for (const x of xs) {
      const side = 1 - 0.18 * falloff(Math.min(left + x, wallWidth - left - x))
      const shade = Math.max(0.66, side * vertical)
      colors.setXYZ(i, shade, shade, shade)
      position.setXY(i, x - width / 2, y - height / 2)
      uv.setXY(i, width > 0 ? x / width : 0, height > 0 ? y / height : 0)
      i++
    }
  }
  geo.setAttribute('color', colors)
  return geo
}
