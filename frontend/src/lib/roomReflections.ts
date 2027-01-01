import * as THREE from 'three'

/**
 * A room probe is finite. On a tile, the ray starts at that tile, not
 * at the camera that photographed the reflection. Intersect the ray
 * with the room box before sampling the roughness-filtered cube map.
 * The existing transform includes the per-instance pose of each plank.
 */
export interface RoomProbe {
  eye: THREE.Vector3
  centre: THREE.Vector3
  halfSize: THREE.Vector3
}

const projection = `
varying vec3 studioSurface;
uniform vec3 studioEye, studioCentre, studioHalfSize;
// A non-finite HDR texel must not wipe out the direct light as well.
vec3 studioRadiance(vec3 rgb) {
  return any(isnan(rgb)) || any(isinf(rgb)) ? vec3(0.) : rgb;
}
vec3 studioProjection(vec3 ray) {
  vec3 direction = mix(vec3(-1.), vec3(1.), step(vec3(0.), ray));
  vec3 fromCentre = clamp(studioSurface - studioCentre, -studioHalfSize, studioHalfSize);
  vec3 distance3 = (studioHalfSize - direction * fromCentre) / max(abs(ray), vec3(0.0001));
  float t = min(distance3.x, min(distance3.y, distance3.z));
  vec3 delta = studioCentre + fromCentre + ray * t - studioEye;
  return dot(delta, delta) > 0.000001 ? normalize(delta) : ray;
}
`

const ibl = THREE.ShaderChunk.envmap_physical_pars_fragment
  .replace('envMapRotation * reflectVec', 'envMapRotation * studioProjection(reflectVec)')
  // The calibrated sun/hemisphere rig already supplies most of the diffuse
  // light. A small colour bounce avoids counting that light a second time.
  .replace('PI * envMapColor.rgb', '0.14 * PI * envMapColor.rgb')
  .replace(/envMapColor\.rgb/g, 'studioRadiance(envMapColor.rgb)')

export function wantsRoomReflection(m: THREE.Material): m is THREE.MeshStandardMaterial {
  return m instanceof THREE.MeshStandardMaterial && !m.envMap && m.visible && m.colorWrite &&
    (m.roughness < 0.5 || !!m.roughnessMap || m.metalness >= 0.2 ||
     !!m.metalnessMap || (m instanceof THREE.MeshPhysicalMaterial && m.clearcoat > 0))
}

/** A temporary override on already-instantiated Studio materials, never on GLTF loader originals. */
export function bindRoomReflection(mat: THREE.MeshStandardMaterial, map: THREE.Texture, probe: RoomProbe) {
  const original = mat.envMap
  const intensity = mat.envMapIntensity
  const previousHook = mat.onBeforeCompile
  const previousKey = mat.customProgramCacheKey
  const key = previousKey.call(mat) + ':room-box-v1'
  const compile: typeof mat.onBeforeCompile = (shader, renderer) => {
    previousHook.call(mat, shader, renderer)
    if (!shader.vertexShader.includes('#include <worldpos_vertex>') ||
        !shader.fragmentShader.includes('#include <envmap_physical_pars_fragment>')) return
    Object.assign(shader.uniforms, {
      studioEye: { value: probe.eye },
      studioCentre: { value: probe.centre },
      studioHalfSize: { value: probe.halfSize },
    })
    shader.vertexShader = 'varying vec3 studioSurface;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>', '#include <worldpos_vertex>\n#ifdef USE_ENVMAP\nstudioSurface = worldPosition.xyz;\n#endif')
    shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', projection + ibl)
  }
  mat.envMap = map
  mat.envMapIntensity = mat.metalness >= 0.2 || mat.metalnessMap ? 1.08 : 0.85
  mat.onBeforeCompile = compile
  mat.customProgramCacheKey = () => key
  mat.needsUpdate = true
  return () => {
    if (mat.envMap === map) {
      mat.envMap = original
      mat.envMapIntensity = intensity
    }
    if (mat.onBeforeCompile === compile) {
      mat.onBeforeCompile = previousHook
      mat.customProgramCacheKey = previousKey
    }
    mat.needsUpdate = true
  }
}

// A cube grab is synchronous, including the error path. Never leak a cube
// face as the current target or let six faces each redraw all shadow maps.
export function captureRoomCube<T>(
  gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.CubeCamera,
  filter: (texture: THREE.CubeTexture) => T,
): T {
  const target = gl.getRenderTarget()
  const face = gl.getActiveCubeFace()
  const level = gl.getActiveMipmapLevel()
  const shadows = gl.shadowMap.autoUpdate
  const autoClear = gl.autoClear
  const xr = gl.xr.enabled
  const restore: (() => void)[] = []
  try {
    gl.shadowMap.autoUpdate = false
    gl.autoClear = true
    scene.traverseVisible(node => {
      if (node instanceof THREE.Line || node instanceof THREE.Sprite || node.userData.studioOverlay) {
        node.visible = false
        restore.push(() => { node.visible = true })
      }
      // From inside the room a glossy floor must see the ceiling even
      // when the current editing camera sees through that ceiling.
      if (node instanceof THREE.Mesh && node.userData.roomCeiling) {
        const m = node.material as THREE.MeshStandardMaterial
        const { colorWrite, depthWrite } = m
        m.colorWrite = m.depthWrite = true
        restore.push(() => { m.colorWrite = colorWrite; m.depthWrite = depthWrite })
      }
    })
    camera.update(gl, scene)
    // Keep the PMREM pass in the same guard. A failure while filtering
    // the cube can also leave the renderer pointed at a temporary target.
    return filter(camera.renderTarget.texture)
  } finally {
    for (const reset of restore) reset()
    gl.shadowMap.autoUpdate = shadows
    gl.autoClear = autoClear
    gl.xr.enabled = xr
    gl.setRenderTarget(target, face, level)
  }
}
