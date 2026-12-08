/**
 * Default image-based lighting for every 3D viewport.
 *
 * Served from `public/`, so it is fetched at runtime rather than bundled, and
 * it stays out of the service worker precache (`globPatterns` in vite.config
 * covers only js/css/html/ico/png/svg/webp).
 *
 * The file is a 2048x1024 Radiance-RGBE downsample of Poly Haven's
 * "Kloofendal 48d Partly Cloudy (pure sky)" 4k EXR (76MB — unshippable).
 * It is drawn as the visible sky via <Environment background>, so unlike a
 * lighting-only map it is seen at full sharpness and 2k is the floor for it
 * not to read as blurry.
 *
 * NOTE the source EXR is PIZ-compressed, which ffmpeg's EXR decoder does not
 * support — it decodes to silent black, and the resulting .hdr still *looks*
 * like a plausible file. Regenerate with OpenEXR instead (pip install OpenEXR
 * numpy): read the EXR, 2x2 box-average to 2048x1024, write RGBE. Then check
 * a few pixels actually decode to sky-like values before shipping it.
 */
export const DEFAULT_HDRI = '/hdri/kloofendal_partly_cloudy.hdr'

/**
 * The 3D studio's sky: Poly Haven's "Qwantani Moonrise (pure sky)" 1k, which
 * the user supplied and asked for as the scene's background atmosphere. It
 * replaces the flat white backdrop the studio had before.
 *
 * Shipped as Radiance RGBE (`.hdr`), converted from the original 1k `.exr`
 * on 2026-12-08 (QA #9: the studio took ~20 s to come up on a phone, and this
 * file was the biggest single download). The EXR was 5.1 MB — 32-bit float,
 * PIZ-compressed, which a smooth sky barely shrinks, and served without gzip.
 * The `.hdr` holds the same 1024x512 pixels in 1.25 MB. It was decoded with
 * three-stdlib's EXRLoader at FloatType and re-encoded as RLE RGBE, then read
 * back with the RGBELoader drei's <Environment> reaches for on `.hdr`: mean
 * per-texel difference 0.34%, mean luminance +0.07%, the moon's peak 91,437
 * against 91,250 — RGBE keeps an 8-bit mantissa, nothing a viewer can see.
 * Rows are written top-down, as RGBELoader expects (it sets flipY, EXRLoader
 * does not), so the moon is where it was. `__tests__/moonriseHdriFile.test.ts`
 * pins the size, the brightness and which way up it is. (The ffmpeg warning
 * above is about decoding PIZ EXRs; this conversion never used ffmpeg.)
 *
 * drei does not call `setDataType`, so the loader's default half-float
 * applies and the single brightest pixel — the moon's core — clamps at the
 * half-float ceiling of 65,504, exactly as it did with the EXR. Harmless: one
 * pixel, already far past white at any exposure this scene uses.
 *
 * It is fetched at runtime and excluded from the service worker precache like
 * the rest of this folder, so it costs nothing to anyone who never opens the
 * studio.
 *
 * How bright this file is, and what that forces, is the subject of
 * `lib/moonriseSky.ts` — read that before changing any intensity around it.
 */
export const MOONRISE_HDRI = '/hdri/qwantani_moonrise_puresky_1k.hdr'
