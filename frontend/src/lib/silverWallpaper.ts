import { requestSharedTexture, type TexEntry } from './sharedWallTexture'
import { withMipBias } from './wallpaperSampling'

// Studio stores the image URL, not a product id. Limit the calibration to the
// photographed silver paper (2cc02d77-3242-4b3a-9c0b-dfc0fd8c6aa3), revision 2.
// A seller edit increments v and must take precedence over this correction.
const silverPhoto = '/media/wallpapers/05660df2-7bd4-47c7-bd36-70e51147dfc1.jpg'

export function silverBase(url: string): string | null {
  if (!url.includes(silverPhoto)) return null
  try {
    const u = new URL(url, 'https://studio.invalid')
    if (u.pathname !== silverPhoto || u.searchParams.get('v') !== '2') return null
    return url.replace(silverPhoto, silverPhoto.replace('/wallpapers/', '/wallpapers/pre-tone/'))
  } catch {
    return null
  }
}

// Visual enlargement only for the legacy automatic 30 cm mapping. No measured
// repeat is available. Preserve manual scale, explicit rapport and roll pricing.
export function silverRepeat(x: number, y: number): number {
  return Math.abs(x - 100 / 30) < 0.0001 && y === 1 ? x / 2 : x
}

// Use the levelled photo without the automatic +50% gain. A missing base
// should still display the seller's published image with the ordinary finish.
export function requestPaper(url: string, base: string | null,
  ready: (entry: TexEntry, silver: boolean) => void, failed: () => void) {
  const published = () => requestSharedTexture(url, entry => ready(entry, false), failed)
  if (!base) return published()
  let fallback: (() => void) | undefined
  const cancel = requestSharedTexture(base, entry => ready(entry, true), () => { fallback = published() })
  return () => { cancel(); fallback?.() }
}

function silverShader(shader: { fragmentShader: string }) {
  // Three samples sRGB textures in linear light. Preserve the base midtone
  // (~151 sRGB), giving the lighter flecks a different response to direct light.
  shader.fragmentShader = withMipBias(shader.fragmentShader)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_MAP
  float silverLuma = dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float fleck = smoothstep(0.29, 0.45, silverLuma);
  diffuseColor.rgb = clamp(diffuseColor.rgb + vec3((silverLuma - 0.31) * 0.75), 0.025, 1.0);
  roughnessFactor = mix(0.74, 0.36, fleck);
#endif`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
#ifdef USE_MAP
  metalnessFactor = 0.24 * fleck;
#endif`)
}

export const silverFinish = {
  onBeforeCompile: silverShader,
  customProgramCacheKey: () => 'silver-paper-v1',
  envMapIntensity: 0.32,
}
