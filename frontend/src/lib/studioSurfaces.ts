import * as T from 'three'

export type SurfaceTier = 'mobile' | 'standard' | 'ultra'
type Detail = 'fabric' | 'rug' | 'leather' | 'wood'
type Finish = Detail | 'metal' | 'glass' | undefined

// The built-in table uses opaque material names. These are its original slots.
const tableSlots = new Map<string, Finish>([
  ['wire_115115115', 'wood'], ['wire_086086086', 'fabric'], ['wire_088144225', 'metal'],
])
function finish(name: string, model: string): Finish {
  if (model === 'boconcept_hauge_table') return tableSlots.get(name)
  if (/glass|shisha|стекл/i.test(name)) return 'glass'
  if (/chrome|stainless|brass|steel|alumin|metal|хром|металл|po.lat/i.test(name)) return 'metal'
  if (/wood|walnut|veneer|oak|дерев|дуб|yog.och/i.test(name)) return 'wood'
  if (/leather|charm|кож/i.test(name)) return 'leather'
  if (/velvet|baxmal|fabric|upholstery|mato|textile|ткан|бархат/i.test(name)) return 'fabric'
  if (/rug|carpet|gilam|ков[её]р/i.test(name + ' ' + model)) return 'rug'
  if ((!name || /^(material|default|mat)([. _-]?\d+)?$/i.test(name)) &&
      /sofa|couch|divan|baxmal|диван/i.test(model)) return 'fabric'
}

// Periodic profiles keep the weave/grain continuous across repeats. Two small
// shared textures per finish, independent of the number of placed models.
const details = new Map<Detail, { normal: T.DataTexture; rough: T.DataTexture }>()
function detailTextures(key: Detail) {
  const cached = details.get(key)
  if (cached) return cached
  const n = 128, tau = Math.PI * 2
  const heights = new Float32Array(n * n)
  const normals = new Uint8Array(n * n * 4), roughness = new Uint8Array(n * n * 4)
  let seed = 17
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    seed = (1664525 * seed + 1013904223) >>> 0
    const u = x * tau / n, v = y * tau / n, noise = seed / 4294967296 - 0.5
    const grain = v * 12 + 1.2 * Math.sin(2 * u + 0.8 * Math.cos(v)) + 0.28 * Math.sin(3 * v + u)
    const h = key === 'wood' ? Math.sin(grain) * 0.35 + Math.sin(grain * 3) * 0.12 + noise * 0.25
      : key === 'leather' ? Math.sin(7 * u + Math.cos(9 * v)) * Math.cos(6 * v - Math.sin(11 * u)) * 0.3 + noise * 0.6
      : key === 'rug' ? Math.cos(12 * u) * Math.cos(8 * v) * 0.34 + noise
      : Math.cos(16 * u) * Math.cos(16 * v) * 0.75 + noise * 0.24
    heights[y * n + x] = h
    const off = 4 * (y * n + x)
    roughness.set([255, Math.round(229 + 24 * h), 0, 255], off)
  }
  const height = (x: number, y: number) => heights[((y + n) % n) * n + ((x + n) % n)]
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = height(x - 1, y) - height(x + 1, y), b = height(x, y - 1) - height(x, y + 1)
    const k = 127 / Math.hypot(a, b, 1)
    normals.set([128 + a * k, 128 + b * k, 128 + k, 255], 4 * (y * n + x))
  }
  const make = (pixels: typeof normals) => {
    const texture = new T.DataTexture(pixels, n, n)
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    texture.repeat.setScalar(key === 'wood' ? 4 : 12)
    texture.generateMipmaps = true
    texture.minFilter = T.LinearMipmapLinearFilter
    texture.magFilter = T.LinearFilter
    texture.needsUpdate = true
    return texture
  }
  const pair = { normal: make(normals), rough: make(roughness) }
  details.set(key, pair)
  return pair
}

// GLTFLoader can clone a texture to carry separate transforms or UV indices.
// The clones still reference the same image. Reject incompatible channel reuse.
export function aliasesImage(map: T.Texture, ...others: (T.Texture | null)[]) {
  return others.some(other => other && (map === other || map.source === other.source ||
    (map.image != null && map.image === other.image)))
}

export interface StudioSurface {
  tier?: SurfaceTier
  model?: string
  geometry?: T.BufferGeometry
}
const scalar = (v: number, fallback = 0) => Number.isFinite(v) ? T.MathUtils.clamp(v, 0, 1) : fallback

/** Restore meaningful glTF channels only after the safe diffuse pass. glTF
 * deliberately packs roughness (G), metalness (B) and often occlusion (R)
 * into one linear image. A normal map sharing that image is invalid. */
export function restoreSurface(source: T.MeshStandardMaterial, mat: T.MeshStandardMaterial,
  { tier = 'standard', model = '', geometry }: StudioSurface) {
  const hasUv = (channel: number) => Number.isInteger(channel) && channel >= 0 && channel < 4 &&
    (geometry ? !!geometry.getAttribute(channel ? 'uv' + channel : 'uv') : channel === 0)
  const valid = (map: T.Texture | null): map is T.Texture =>
    !!map && hasUv(map.channel) && map.colorSpace === T.NoColorSpace &&
    !aliasesImage(map, source.map, source.emissiveMap, source.alphaMap, source.normalMap)
  const kind = finish(source.name, model)
  const ultra = tier === 'ultra'
  if (mat.normalMap && !hasUv(mat.normalMap.channel)) mat.normalMap = null
  if (mat.normalMap && ultra) mat.normalScale.copy(source.normalScale).multiplyScalar(0.8)
  const ao = source.aoMap
  mat.aoMap = valid(ao) ? ao : null
  mat.aoMapIntensity = Math.min(scalar(source.aoMapIntensity), ultra ? 0.55 : 0.32)
  const r = source.roughnessMap, m = source.metalnessMap
  if (valid(r)) {
    mat.roughnessMap = r
    mat.roughness = Math.max(0.24, scalar(source.roughness, 1))
  }
  if (valid(m)) {
    mat.metalnessMap = m
    mat.metalness = scalar(source.metalness)
  } else if (kind === 'metal') {
    mat.metalness = model === 'boconcept_hauge_table' ? 0.72 : scalar(source.metalness)
    mat.roughness = mat.roughnessMap ? mat.roughness : Math.max(0.22, Math.min(0.46, mat.roughness))
  }
  if (source instanceof T.MeshPhysicalMaterial && mat instanceof T.MeshPhysicalMaterial) {
    if (source.sheen > 0 && valid(source.sheenRoughnessMap)) mat.sheenRoughnessMap = source.sheenRoughnessMap
    if (source.sheen > 0 && source.sheenColorMap?.colorSpace === T.SRGBColorSpace &&
        source.sheenColorMap !== source.map && hasUv(source.sheenColorMap.channel)) mat.sheenColorMap = source.sheenColorMap
    if (tier !== 'mobile' && source.clearcoat > 0) {
      mat.clearcoat = scalar(source.clearcoat)
      mat.clearcoatRoughness = Math.max(0.1, scalar(source.clearcoatRoughness, 0.4))
      if (valid(source.clearcoatMap)) mat.clearcoatMap = source.clearcoatMap
      if (valid(source.clearcoatRoughnessMap)) mat.clearcoatRoughnessMap = source.clearcoatRoughnessMap
    }
    if (ultra && source.transmission > 0) {
      mat.transmission = scalar(source.transmission)
      mat.opacity = scalar(source.opacity, 1)
      mat.transparent = source.transparent
      mat.roughness = Math.max(0.06, scalar(source.roughness, 0.28))
      if (valid(source.transmissionMap)) mat.transmissionMap = source.transmissionMap
      if (valid(source.thicknessMap)) mat.thicknessMap = source.thicknessMap
    }
  }
  if (tier === 'mobile' || !kind || kind === 'metal' || kind === 'glass' || !geometry || !hasUv(0) ||
      mat.transparent || mat.metalness > 0.15 || (mat instanceof T.MeshPhysicalMaterial && mat.transmission > 0)) return
  // Do not replace a rejected or custom artist map with a guess.
  if (!source.normalMap && !source.bumpMap && !source.displacementMap) {
    const pair = detailTextures(kind)
    mat.normalMap = pair.normal
    mat.normalScale.setScalar((kind === 'wood' ? 0.14 : kind === 'rug' ? 0.4 : 0.22) * (ultra ? 1.4 : 1))
    if (!r && !m) {
      mat.roughnessMap = pair.rough
      if (kind === 'wood' || kind === 'leather') mat.roughness = Math.min(mat.roughness, 0.62)
    }
  }
}
