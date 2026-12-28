import * as THREE from 'three'
import { mobileWallLoader } from './studioBasis'

/**
 * The wall's surface, as PBR maps — served from our own public/ folder so no
 * CDN is involved at runtime.
 *
 * There is deliberately NO albedo. A wall's colour is the user's: the paint
 * they picked in Rang, the paper they picked in Oboy, or plaster's own tone.
 * What the maps carry is the SURFACE — the fine relief of stucco and how it
 * scatters light — which is the same whether the wall is painted olive or
 * hung with a damask.
 *
 * Two source files in public/textures/wall/, both from the supplied white
 * stucco 1k set. Regenerate their mobile variants per docs/STUDIO_TEXTURES.md
 * whenever the source maps change.
 *   nor_gl.jpg  — normal map (OpenGL convention)
 *   arm.jpg     — ambient occlusion (R), roughness (G), metalness (B), the
 *                 packing Poly Haven ships. three reads .r for aoMap and .g
 *                 for roughnessMap, so one file serves both.
 *
 * The maps are loaded exactly once per session (module singleton). Per-wall
 * repeat/offset is applied on cheap texture clones that share the underlying
 * image, so memory cost stays flat no matter how many wall segments render.
 */

const BASE = '/textures/wall'

/**
 * Physical size (metres) one tile covers. 1 m keeps the maths obvious and the
 * grain life-size: a 3 × 3 m wall shows exactly 3 × 3 tiles.
 */
export const PLASTER_TILE_M = 1.0

export interface PlasterMaps {
  normalMap: THREE.Texture
  /** The ARM map, handed to both slots — see the header. */
  roughnessMap: THREE.Texture
  aoMap: THREE.Texture
}

let cached: PlasterMaps | null = null
let requestedBasis = false

// An empty normal texture samples black, which tilts the entire wall normal
// diagonally. Render the geometric normal until both maps are usable.
const subscribers = new Set<() => void>()

export function subscribePlasterMaps(notify: () => void) {
  subscribers.add(notify)
  return () => { subscribers.delete(notify) }
}

export function plasterMapsReady(): boolean {
  if (!cached) {
    if (requestedBasis) return false
    const basis = mobileWallLoader()
    if (basis) {
      requestedBasis = true
      void loadMobileWall(basis)
      return false
    }
  }
  const maps = getPlasterMaps()
  return !!maps.normalMap.image && !!maps.roughnessMap.image
}

// Upload both compressed maps together. A corrupt asset, blocked worker, or
// missing transcoder must leave the legacy JPEG + neutral fallback intact.
async function loadMobileWall(loader: NonNullable<ReturnType<typeof mobileWallLoader>>) {
  const timer = window.setTimeout(() => { getPlasterMaps() }, 8000)
  try {
    const [normal, arm] = await Promise.all(['nor_gl', 'arm'].map(name =>
      loader.loadAsync(`${BASE}/${name}.ktx2`)))
    if (cached) {
      normal.dispose()
      arm.dispose()
      return
    }
    arm.channel = 0
    cached = { normalMap: configure(normal, false), roughnessMap: configure(arm, false), aoMap: arm }
    resolveSource()
  } catch {
    getPlasterMaps()
  } finally {
    window.clearTimeout(timer)
  }
}

function resolveSource() {
  for (const notify of subscribers) notify()
}

function configure(tex: THREE.Texture, srgb: boolean): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  else pinLinear(tex)
  tex.anisotropy = 8
  return tex
}

/**
 * Keep a data map (normal, roughness/AO) linear whatever is assigned to it later.
 *
 * react-three-fiber 8 sets `colorSpace = gl.outputColorSpace` on EVERY 8-bit RGBA texture handed
 * to a material as a prop (applyProps, "Auto-convert sRGB textures"), normal and ARM maps
 * included. Decoded as sRGB, this map's flat normal (0.5, 0.5, 1) became about (−0.58, −0.58,
 * 0.96): every wall's shading normal was tipped ~30° along the wall, so a light level with one
 * wall lit its neighbour nearly as much (measured 2026-12-18: 79 %), and the AO channel read
 * darker than it is. The setter is a no-op on purpose; three only ever reads the value.
 */
function pinLinear(tex: THREE.Texture): THREE.Texture {
  Object.defineProperty(tex, 'colorSpace', {
    get: () => THREE.NoColorSpace,
    set: () => {},
    configurable: true,
  })
  return tex
}

/** 1×1 pixel of a flat colour — the stand-in when a map file is missing. */
function solidTexture(css: string): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  const ctx = c.getContext('2d')!
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  return c
}

/**
 * Neutral value each channel falls back to, so a missing file degrades to
 * a flat normal, full roughness and no occlusion.
 */
const FALLBACK_FILL: Record<string, string> = {
  arm: '#ffffff',
  nor_gl: '#8080ff',
}

/**
 * Load one map. The texture object is returned immediately and filled in when
 * the image arrives; on failure it is filled with its neutral colour instead,
 * which needs no React state — three just re-uploads the new image.
 */
function loadMap(loader: THREE.TextureLoader, name: keyof typeof FALLBACK_FILL, srgb: boolean): THREE.Texture {
  const tex = loader.load(
    `${BASE}/${name}.jpg`,
    () => resolveSource(),
    undefined,
    () => {
      console.warn(
        `[plaster] ${BASE}/${name}.jpg topilmadi — tekis rangga o'tildi. ` +
        `Haqiqiy teksturani shu nom bilan public/textures/wall/ ichiga qo'ying.`,
      )
      tex.image = solidTexture(FALLBACK_FILL[name])
      tex.needsUpdate = true
      resolveSource()
    },
  )
  return configure(tex, srgb)
}

/** Load (once) and return the shared wall-surface texture set. */
export function getPlasterMaps(): PlasterMaps {
  if (cached) return cached
  const loader = new THREE.TextureLoader()
  const normalMap = loadMap(loader, 'nor_gl', false)
  // One ARM texture in both slots: three samples .g for roughness and .r for
  // occlusion, which is exactly how the channels are packed.
  const arm = loadMap(loader, 'arm', false)
  // Sample AO from the primary uv set — wall planes have no uv2 (three r152+:
  // aoMap reads channel 1 by default, channel 0 is the regular uv attribute).
  arm.channel = 0
  cached = { normalMap, roughnessMap: arm, aoMap: arm }
  return cached
}

/**
 * Clone the shared maps with repeat/offset for one wall segment so the
 * pattern is world-anchored: it continues seamlessly across the cuts that
 * doors/windows make in a wall.
 *
 * @param widthM   segment width in metres
 * @param heightM  segment height in metres
 * @param startXm  segment's horizontal start within the whole wall (metres)
 * @param startYm  segment's bottom edge height (metres)
 */
export function clonePlasterMapsFor(
  widthM: number,
  heightM: number,
  startXm: number,
  startYm: number,
): PlasterMaps {
  const shared = getPlasterMaps()
  const uRepeat = widthM / PLASTER_TILE_M
  const vRepeat = heightM / PLASTER_TILE_M
  const uOffset = (((startXm / PLASTER_TILE_M) % 1) + 1) % 1
  const vOffset = (((startYm / PLASTER_TILE_M) % 1) + 1) % 1

  const cloneOne = (tex: THREE.Texture): THREE.Texture => {
    // A clone is a new object: the shared map's pin does not come with it.
    const t = pinLinear(tex.clone())
    t.repeat.set(uRepeat, vRepeat)
    t.offset.set(uOffset, vOffset)
    return t
  }

  // The ARM texture is one object in two slots, so it is cloned once and
  // handed to both — cloning twice would upload the same image twice.
  const arm = cloneOne(shared.roughnessMap)
  return {
    normalMap: cloneOne(shared.normalMap),
    roughnessMap: arm,
    aoMap: arm,
  }
}

/** Shared, immutable normal scale — avoids allocating a Vector2 per render. */
export const PLASTER_NORMAL_SCALE = new THREE.Vector2(1, 1)
