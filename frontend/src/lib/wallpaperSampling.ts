/**
 * How a shop wallpaper's photo is sampled on a wall (spec 2026-12-19-anjan-wallpaper-render, part 2).
 *
 * A paper is seen small and at an angle, and isotropic trilinear mip sampling blurs it in both
 * directions by the steeper one: on a 375×812 phone the «Anjan» drawing kept only 5.6 / 3.7 of
 * the luminance spread its photo has at that scale (~9.3), read from the canvas itself. Neither
 * tone mapping (Neutral's slope over that paper's range is ≈1 under the calibrated rig) nor the
 * stucco maps under the paper (removing them changed nothing) were the cause.
 *
 *   isotropic (today)       5.6 / 3.7
 *   anisotropy 16           6.2 / 4.6
 *   + mip LOD bias −0.5     6.8 / 5.0   ← chosen
 *   + mip LOD bias −1.0     7.4 / 5.5   sharper, but a fine drawing starts to shimmer while turning
 *
 * The mean colour does not move — a mip is the average of the level below — so the Studio colour
 * calibration (lib/roomLightRig, 2026-12-18) holds. The panorama sent to the render is drawn with
 * these same materials, so it carries the sharper drawing too.
 */
/** Where anisotropic filtering stops paying: no visible gain past 16 on any GPU. */
export const WALLPAPER_ANISOTROPY_CAP = 16

/** Mip level offset for the paper's diffuse map: negative picks the sharper level. */
export const WALLPAPER_MIP_BIAS = -0.5

/** Anisotropy for a paper on a GPU whose maximum is `max`. */
export function wallpaperAnisotropy(max: number): number {
  return Math.max(1, Math.min(WALLPAPER_ANISOTROPY_CAP, Math.floor(max) || 1))
}

/** three 0.165's `map_fragment`, sampling with a mip bias. */
export function withMipBias(fragmentShader: string, bias: number = WALLPAPER_MIP_BIAS): string {
  return fragmentShader.replace(
    '#include <map_fragment>',
    `#ifdef USE_MAP\n\tvec4 sampledDiffuseColor = texture2D( map, vMapUv, ${bias.toFixed(2)} );\n\tdiffuseColor *= sampledDiffuseColor;\n#endif`,
  )
}

/** The material's `onBeforeCompile`: one function, so React passes the same prop every render. */
export function wallpaperOnBeforeCompile(shader: { fragmentShader: string }): void {
  shader.fragmentShader = withMipBias(shader.fragmentShader)
}

/** The material's `customProgramCacheKey`: the biased program is not the stock one. */
export function wallpaperProgramKey(): string {
  return `wallpaper-mip-bias${WALLPAPER_MIP_BIAS}`
}
