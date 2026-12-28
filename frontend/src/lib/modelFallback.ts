import { studioBasis } from './studioBasis'

/**
 * A catalog model is served as its compressed copy (`….opt.glb`, backend app/core/model_files)
 * once one is recorded. Should that copy be missing (deleted, a storage hiccup), its 404 made the
 * whole 3D scene fall over to «3D ochilmadi» before we had per-piece error boundaries.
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
const MOBILE_MODEL_LIMIT = 2

type ModelLoader = {
  load: LoadFn
  dracoLoader?: { setWorkerLimit: (limit: number) => void } | null
}

/**
 * R3F shares one loader and hits its URL cache before calling load. Limit
 * cache misses on touch devices until the whole GLB (including images and
 * geometry) has decoded. The original-file retry keeps the same slot.
 */
export function withOriginalFallback(loader: ModelLoader): void {
  // drei reuses a loader. It may have been warmed before a renderer was
  // available, so bind texture support even on an already patched loader.
  const basis = studioBasis()
  if (basis && 'setKTX2Loader' in loader && typeof loader.setKTX2Loader === 'function') {
    loader.setKTX2Loader(basis)
  }
  if (patched.has(loader)) return
  patched.add(loader)
  const load = loader.load.bind(loader) as LoadFn
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches
  const limit = touch ? MOBILE_MODEL_LIMIT : Infinity
  const waiting: Array<() => void> = []
  let active = 0

  loader.load = (url, onLoad, onProgress, onError) => {
    const start = () => {
      active++
      const attempt = (path: string): void => {
        let settled = false
        const complete = (ok: boolean, value: unknown) => {
          if (settled) return
          settled = true
          const original = !ok && path === url && originalModelUrl(path)
          if (original) return attempt(original)
          try {
            if (ok) onLoad(value)
            else onError?.(value)
          } finally {
            active--
            // Start before THREE ends the preceding manager item so panorama
            // capture cannot see a false idle interval between queued models.
            waiting.shift()?.()
          }
        }
        try {
          load(path, data => complete(true, data), onProgress, err => complete(false, err))
        } catch (err) {
          // A queued start is outside the Promise executor that called load.
          if (settled) throw err
          complete(false, err)
        }
      }
      // drei attaches Draco *after* extendLoader. A single multi-mesh
      // GLB can otherwise start four decoder workers on its own.
      if (touch) loader.dracoLoader?.setWorkerLimit(MOBILE_MODEL_LIMIT)
      attempt(url)
    }
    if (active < limit) start()
    else waiting.push(start)
  }
}
