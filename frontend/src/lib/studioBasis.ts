import { LoadingManager, type WebGLRenderer } from 'three'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import js from 'three/examples/jsm/libs/basis/basis_transcoder.js?url'
import wasm from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url'

// The glTF and wall caches are shared by all of the app's canvases. Keep one
// worker pool per page, not one per furniture piece. detectSupport records
// capability flags only, never the canvas or renderer itself.
let basis: KTX2Loader | undefined

export function studioBasis() {
  return basis
}

export function setupStudioBasis(gl: WebGLRenderer) {
  if (basis || !gl?.extensions?.has || typeof Worker === 'undefined' ||
      typeof WebAssembly === 'undefined' || typeof URL.createObjectURL !== 'function') return
  // Resolve the exact JS/WASM pair shipped by the installed three revision.
  // Vite gives them local, versioned URLs. Leave embedded GLB blob URLs alone.
  const manager = new LoadingManager().setURLModifier(url =>
    url === 'basis_transcoder.js' ? js : url === 'basis_transcoder.wasm' ? wasm : url)
  basis = new KTX2Loader(manager).setWorkerLimit(1).detectSupport(gl)
}

/** Keep JPEG on data-saver networks and GPUs that would transcode the UASTC
 * maps to uncompressed RGBA or a low-precision normal map. */
export function mobileWallLoader() {
  if (!basis || !window.matchMedia?.('(pointer: coarse)').matches) return
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  if (connection?.saveData || /^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '')) return
  if (basis.workerConfig.astcSupported || basis.workerConfig.bptcSupported) return basis
}
