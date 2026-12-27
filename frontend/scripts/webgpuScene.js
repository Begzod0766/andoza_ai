// Isolated compatibility fixture. No imports from the app or its WebGL canvas.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

async function draw() {
  const wantGPU = location.search === '?webgpu'
  let reason = wantGPU ? 'no adapter' : 'control'
  let renderer, fallbackAdapter
  if (wantGPU && navigator.gpu) {
    try {
      const { default: WebGPU } = await import('three/addons/capabilities/WebGPU.js')
      if (WebGPU.isAvailable()) {
        const adapter = WebGPU.getStaticAdapter()
        fallbackAdapter = adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter
        const { default: WebGPURenderer } = await import('three/addons/renderers/webgpu/WebGPURenderer.js')
        const candidate = new WebGPURenderer({ antialias: true })
        await candidate.init()
        if (candidate.backend.isWebGPUBackend) renderer = candidate
        else candidate.dispose()
      }
    } catch (err) {
      reason = String(err)
    }
  }
  const gpu = renderer?.backend.device
  if (gpu) gpu.pushErrorScope('validation')
  renderer ??= new THREE.WebGLRenderer({ antialias: true })
  renderer.info.autoReset = false
  renderer.setSize(600, 400)
  document.body.append(renderer.domElement)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xe4edf4)
  const camera = new THREE.PerspectiveCamera(36, 1.5, 0.1, 50)
  camera.position.set(3, 3, 6)
  camera.lookAt(0, 0.72, -0.4)
  const sun = new THREE.DirectionalLight(0xfff4dc, 2.4)
  sun.position.set(1, 4, 2)
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xd5c8bd, 1.6))
  function panel(w, h, d, x, y, z, color) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.78 }))
    mesh.position.set(x, y, z)
    scene.add(mesh)
  }
  panel(4.6, 0.05, 3.2, 0, -0.025, 0, 0xb99b7a)
  panel(4.6, 2.5, 0.08, 0, 1.25, -1.6, 0xcad4d8)
  panel(0.08, 2.5, 3.2, -2.3, 1.25, 0, 0xadbfc9)
  const model = (await new GLTFLoader().loadAsync('/model.glb')).scene
  const bounds = new THREE.Box3().setFromObject(model)
  const k = 2.1 / bounds.getSize(new THREE.Vector3()).x
  const center = bounds.getCenter(new THREE.Vector3())
  model.scale.multiplyScalar(k)
  model.position.add(new THREE.Vector3(-center.x * k, -bounds.min.y * k, -0.85 - center.z * k))
  scene.add(model)
  if (gpu) {
    await renderer.renderAsync(scene, camera)
    await gpu.queue.onSubmittedWorkDone()
    const error = await gpu.popErrorScope()
    if (error) throw Error(error.message)
  } else renderer.render(scene, camera)
  return { three: THREE.REVISION, fallbackAdapter, renderer: gpu ? 'WebGPU' : 'WebGL2', reason: gpu ? undefined : reason, draws: renderer.info.render.drawCalls ?? renderer.info.render.calls }
}
window.probe = draw().catch(error => ({ error: String(error) }))
