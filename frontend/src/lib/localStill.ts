import * as T from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { WebGLPathTracer } from 'three-gpu-pathtracer'
import { renderGuide, stillFilter } from './stillDenoise'
import { stillScene } from './localStillScene'
import { STUDIO_TONE_MAPPING, STUDIO_TONE_MAPPING_EXPOSURE } from './studioToneMapping'

export interface LocalStillOptions {
  scene: T.Scene
  camera: T.Camera
  signal?: AbortSignal
  onProgress?(fraction: number): void
  width?: number
  height?: number
  samples?: number
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
}

function frame(signal?: AbortSignal) {
  checkAbort(signal)
  return new Promise<void>((resolve, reject) => {
    function cancel() {
      cancelAnimationFrame(id)
      reject(new DOMException('Cancelled', 'AbortError'))
    }
    const id = requestAnimationFrame(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    })
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

export function stillSize({ camera, width, height, samples = 16 }: Omit<LocalStillOptions, 'scene'>, touch: boolean) {
  const aspect = camera instanceof T.PerspectiveCamera ? camera.aspect
    : camera instanceof T.OrthographicCamera ? (camera.right - camera.left) / (camera.top - camera.bottom) : 1
  const defaultEdge = touch ? 640 : 960
  const w = width ?? (height ? height * aspect : defaultEdge * Math.min(1, aspect))
  const h = height ?? w / aspect
  if (![w, h, samples].every(n => Number.isFinite(n) && n > 0)) throw new Error('Invalid still dimensions')
  const scale = Math.min(1, (touch ? 1024 : 1536) / Math.max(w, h))
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    samples: Math.min(96, Math.max(1, Math.round(samples))),
  }
}

function stillCamera(source: T.Camera, width: number, height: number) {
  const camera = source.clone(false)
  source.getWorldQuaternion(camera.quaternion)
  source.getWorldPosition(camera.position)
  if (camera instanceof T.PerspectiveCamera) {
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  camera.updateMatrixWorld()
  return camera
}

// three-gpu-pathtracer 0.0.23 defaults to a stratified sampler that yields
// persistent stippling on ANGLE. Its built-in Sobol mode converges on the
// same scene. Keep the two release-specific details behind this adapter.
type Tracer023 = WebGLPathTracer & {
  _pathTracer: { material: { setDefine(name: string, value: number): void } }
  _lowResPathTracer: { dispose(): void }
  _quad: FullScreenQuad
  _renderQuad?: FullScreenQuad
}

function createTracer(renderer: T.WebGLRenderer) {
  const tracer = new WebGLPathTracer(renderer) as Tracer023
  tracer._pathTracer.material.setDefine('RANDOM_TYPE', 1)
  // dispose() references the older name of the display quad in 0.0.23.
  tracer._renderQuad ??= tracer._quad
  return tracer
}

function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Still export failed')), 'image/png')
  })
}

/** Runs in an isolated, disposable context. Editor render targets and the
 * interactive renderer's frame loop, exposure and GL state remain untouched. */
export async function renderLocalStill(options: LocalStillOptions): Promise<Blob> {
  const { scene, camera, signal, onProgress } = options
  checkAbort(signal)
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false
  const size = stillSize(options, touch)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('webgl2', { antialias: false, depth: false, alpha: false })
  if (!context) throw new Error('WebGL2 unavailable')
  let renderer: T.WebGLRenderer | undefined
  let tracer: Tracer023 | undefined
  let quad: FullScreenQuad | undefined
  let guide: T.WebGLRenderTarget | undefined
  const compiling: Promise<T.Object3D>[] = []
  let failed = false
  function checkRender() {
    checkAbort(signal)
    if (failed || context?.isContextLost() || context?.getError() !== context?.NO_ERROR) {
      throw new Error('GPU still render failed')
    }
  }
  try {
    if (!context.getExtension('EXT_color_buffer_float')) throw new Error('Floating point rendering unavailable')
    renderer = new T.WebGLRenderer({ canvas, context })
    // Three r165 polls material properties on a timer. An early cancellation
    // must not destroy those programs while a shader is still being linked.
    const compile = renderer.compileAsync.bind(renderer)
    renderer.compileAsync = (...args) => {
      const task = compile(...args)
      compiling.push(task)
      return task
    }
    renderer.debug.onShaderError = () => { failed = true }
    renderer.toneMapping = STUDIO_TONE_MAPPING
    renderer.toneMappingExposure = STUDIO_TONE_MAPPING_EXPOSURE
    renderer.setSize(size.width, size.height, false)
    const shot = stillCamera(camera, size.width, size.height)
    const snapshot = stillScene(scene, shot)
    checkAbort(signal)
    tracer = createTracer(renderer)
    // Budget the single texture array by the number of maps in this room.
    const mapSize = snapshot.textureCount > (touch ? 12 : 32) ? 256 : 512
    tracer.textureSize.set(mapSize, mapSize)
    tracer.tiles.set(2, 2)
    tracer.bounces = 3
    tracer.transmissiveBounces = 3
    tracer.filterGlossyFactor = 0.45
    tracer.renderDelay = 0
    tracer.rasterizeScene = false
    tracer.renderToCanvas = false
    tracer.setScene(snapshot.scene, shot)
    guide = new T.WebGLRenderTarget(size.width, size.height, {
      minFilter: T.NearestFilter, magFilter: T.NearestFilter,
    })
    renderGuide(renderer, snapshot.scene, shot, guide)
    checkRender()
    let lastChange = performance.now()
    while (tracer.samples < size.samples) {
      await frame(signal)
      checkAbort(signal)
      const previous = tracer.samples
      tracer.renderSample()
      if (tracer.samples > previous) {
        lastChange = performance.now()
        onProgress?.(0.96 * tracer.samples / size.samples)
      } else if (performance.now() - lastChange > 45_000) {
        throw new Error('Still shader compilation timed out')
      }
      checkRender()
    }
    // One edge-aware filter after accumulation, in linear colour, then the
    // same Neutral tone curve used by the editor and PNG capture.
    quad = new FullScreenQuad(stillFilter(tracer.target.texture, guide.texture, size.samples, snapshot.diffuse))
    renderer.setRenderTarget(null)
    quad.render(renderer)
    checkRender()
    const result = await png(canvas)
    checkRender()
    onProgress?.(1)
    return result
  } finally {
    await Promise.allSettled(compiling)
    guide?.dispose()
    quad?.material.dispose()
    quad?.dispose()
    try {
      tracer?._lowResPathTracer.dispose()
      tracer?.dispose()
    } finally {
      renderer?.dispose()
      context.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
}
