import { useEnvironment } from '@react-three/drei'
import { MOONRISE_HDRI } from './hdri'

/**
 * Starts downloading the 3D studio's sky as soon as the 3D page is asked for (router.tsx calls this from
 * ThreeDPage's lazy import), instead of when <MoonriseSky> first renders inside the canvas — which is only
 * after the ThreeDPage chunk has downloaded, parsed and mounted, ~3 s later on a slow phone (QA #9,
 * 2026-12-08). It fills the same cache entry drei's <Environment files={MOONRISE_HDRI}> reads (r3f's
 * useLoader keys on the loader class and the URL), so the file is fetched once.
 *
 * The vendor chunk holding drei is already loaded with the app's entry, so this import costs nothing.
 * Never throws: a failed start only means <Environment> loads the file itself, as it did before.
 */
export function preloadStudioSky(): void {
  try {
    useEnvironment.preload({ files: MOONRISE_HDRI })
  } catch {
    // <Environment> will fetch it on mount.
  }
}
