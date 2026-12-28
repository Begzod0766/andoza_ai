import { studioBasis } from './studioBasis'

/**
 * A catalog model is served as its compressed copy (`….opt.glb`, backend app/core/model_files)
 * once one is recorded. Should that copy be missing (deleted, a storage hiccup), its 404 made the
 * whole 3D scene fall over to «3D ochilmadi»: there is no error boundary per piece of furniture.
 * The loader now tries the original GLB beside it before giving up. A model with no copy yet is
 * simply served as its original by the API, so the studio never asks for an `.opt.glb` that was
 * not made.
 */

/** The original GLB of a compressed copy's URL, or null for any other URL. */
export function originalModelUrl(url: string): string | null {
  const m = /^(.*)\.opt\.glb([?#].*)?$/.exec(url)
  return m ? `${m[1]}.glb${m[2] ?? ''}` : null
}

type LoadFn = (
  url: string,
  onLoad: (data: unknown) => void,
  onProgress?: (e: ProgressEvent) => void,
  onError?: (err: unknown) => void,
) => void

const patched = new WeakSet<object>()

/**
 * drei useGLTF's `extendLoader`: makes the (shared, memoised) GLTF loader fall back from a
 * missing `.opt.glb` to its original. Patches a loader once, however often it is handed in.
 */
export function withOriginalFallback(loader: { load: LoadFn }): void {
  // drei reuses a loader. It may have been warmed before a renderer was
  // available, so bind texture support even on an already patched loader.
  const basis = studioBasis()
  if (basis && 'setKTX2Loader' in loader && typeof loader.setKTX2Loader === 'function') {
    loader.setKTX2Loader(basis)
  }
  if (patched.has(loader)) return
  patched.add(loader)
  const load = loader.load.bind(loader) as LoadFn
  loader.load = (url, onLoad, onProgress, onError) =>
    load(url, onLoad, onProgress, (err) => {
      const original = originalModelUrl(url)
      if (original) load(original, onLoad, onProgress, onError)
      else onError?.(err)
    })
}
