import * as T from 'three'

// A path tracer expands every instanced triangle into a CPU BVH and a set of
// GPU textures. Refuse unsafe sizes before making the expanded copies.
const MAX_TRIANGLES = 650_000
const MAX_MESHES = 6000
const MAX_TEXTURES = 96

function drawable(m: T.Material) {
  return m.visible && m.colorWrite && m.depthTest && m.opacity > 0 &&
    !(m instanceof T.ShaderMaterial || m instanceof T.ShadowMaterial) &&
    !(m instanceof T.MeshBasicMaterial && (m.map?.isRenderTargetTexture || m.side === T.BackSide)) &&
    // Shadow catchers and selection overlays are raster-only. Retain transparent glass.
    (m.depthWrite || m instanceof T.MeshStandardMaterial)
}

function copySurface(source: T.Material, textures: Map<T.Texture, T.Texture>) {
  if (!drawable(source)) return new T.MeshStandardMaterial({ opacity: 0, transparent: true })
  const material = source.clone()
  // The texture-array builder resets matrices on the maps it reads. Never
  // let it change a wallpaper transform or touch a live render target.
  const slots = material as unknown as Record<string, unknown>
  for (const key in slots) {
    const original = slots[key]
    if (!(original instanceof T.Texture)) continue
    if (original.isRenderTargetTexture || key === 'envMap' || key === 'lightMap' || key === 'aoMap') {
      slots[key] = null
      continue
    }
    let map = textures.get(original)
    if (!map) {
      if (textures.size >= MAX_TEXTURES) throw new Error('Still texture budget exceeded')
      map = original.clone()
      textures.set(original, map)
    }
    slots[key] = map
  }
  return material
}

function copyLight(light: T.Light, scene: T.Scene) {
  if (!(light instanceof T.PointLight || light instanceof T.DirectionalLight ||
      light instanceof T.SpotLight || light instanceof T.RectAreaLight)) return
  const copy = light.clone(false)
  light.getWorldPosition(copy.position)
  light.getWorldQuaternion(copy.quaternion)
  if ((copy instanceof T.DirectionalLight || copy instanceof T.SpotLight) &&
      (light instanceof T.DirectionalLight || light instanceof T.SpotLight)) {
    light.target.getWorldPosition(copy.target.position)
    scene.add(copy.target)
  }
  scene.add(copy)
}

/**
 * Build a flat snapshot before yielding the first frame. Scene.clone() would
 * copy editor state, camera helpers, invisible shadow shells and FBO textures.
 * The detached geometry wrappers keep renderer disposal listeners and
 * bounding-box caches off editor geometry. Vertex buffers are only read,
 * synchronously, while preparing the BVH and the denoising guide.
 */
export function stillScene(source: T.Scene, camera: T.Camera) {
  const scene = new T.Scene()
  const materials = new Map<T.Material, T.Material>()
  const textures = new Map<T.Texture, T.Texture>()
  const geometries = new Map<T.BufferGeometry, T.BufferGeometry>()
  const bounds = new T.Box3()
  const instance = new T.Matrix4()
  const fill = new T.Color(0, 0, 0)
  let meshes = 0, triangles = 0
  function surface(m: T.Material) {
    if (!materials.has(m)) materials.set(m, copySurface(m, textures))
    return materials.get(m)!
  }
  function geometryView(g: T.BufferGeometry) {
    let copy = geometries.get(g)
    if (!copy) {
      copy = new T.BufferGeometry()
      copy.attributes = { ...g.attributes }
      copy.index = g.index
      copy.groups = g.groups.map(group => ({ ...group }))
      copy.drawRange = { ...g.drawRange }
      if (!copy.attributes.normal) copy.computeVertexNormals()
      // 0.0.23 merges attributes with the source stride. Mixing the wall's
      // RGB tint with generated RGBA elsewhere shifts colour data into the
      // wrong vertices and leaves entire wall segments black.
      const color = copy.attributes.color
      if (color && (color.itemSize !== 4 || !(color.array instanceof Float32Array))) {
        const rgba = new T.BufferAttribute(new Float32Array(color.count * 4), 4)
        for (let i = 0; i < color.count; i++) {
          rgba.setXYZW(i, color.getX(i), color.getY(i), color.getZ(i), color.itemSize === 4 ? color.getW(i) : 1)
        }
        copy.setAttribute('color', rgba)
      }
      geometries.set(g, copy)
    }
    return copy
  }

  source.updateMatrixWorld(true)
  const sky = source.environment
  // A PMREM or another canvas' GPU-only target cannot be read in this context.
  if (sky instanceof T.DataTexture && !sky.isRenderTargetTexture && sky.image?.data &&
      sky.format === T.RGBAFormat && sky.image.width * sky.image.height <= 4_194_304) {
    scene.environment = sky.clone()
    scene.environmentIntensity = source.environmentIntensity
    scene.environmentRotation.copy(source.environmentRotation)
  }
  const bg = source.background
  scene.background = bg instanceof T.Color || (bg instanceof T.Texture && !bg.isRenderTargetTexture &&
    !(bg instanceof T.CubeTexture) && !!bg.image) ? bg.clone() : new T.Color(0xc6d4e1)
  scene.backgroundIntensity = source.backgroundIntensity
  scene.backgroundRotation.copy(source.backgroundRotation)
  source.traverseVisible(node => {
    if (!node.layers.test(camera.layers)) return
    if (node instanceof T.Light && node.intensity > 0) {
      if (node instanceof T.AmbientLight || node instanceof T.HemisphereLight) {
        fill.add(node.color.clone().multiplyScalar(node.intensity))
      } else copyLight(node, scene)
      return
    }
    if (!(node instanceof T.Mesh) || !node.geometry.attributes.position) return
    const original: T.Material | T.Material[] = node.material
    if (Array.isArray(original) ? !original.some(drawable) : !drawable(original)) return
    const geometry = node.geometry
    // ThreeDCanvasScene's top-view workspace grid has a 200m backing plane.
    // Counting it as a room would also make the ceiling emitter 156m wide.
    if (original instanceof T.MeshBasicMaterial && geometry instanceof T.PlaneGeometry &&
        geometry.parameters.width >= 200 && geometry.parameters.height >= 200) return
    const count = node instanceof T.InstancedMesh ? node.count : 1
    if (!count || !geometry.drawRange.count) return
    const faces = (geometry.index ?? geometry.attributes.position).count / 3
    triangles += faces * count
    meshes += count
    if (triangles > MAX_TRIANGLES || meshes > MAX_MESHES) throw new Error('Still geometry budget exceeded')
    const material = Array.isArray(original) ? original.map(surface) : surface(original)
    for (let i = 0; i < count; i++) {
      const part = new T.Mesh(geometryView(geometry), material)
      part.matrixAutoUpdate = false
      part.matrix.copy(node.matrixWorld)
      if (node instanceof T.InstancedMesh) {
        node.getMatrixAt(i, instance)
        part.matrix.multiply(instance)
        if (node.instanceColor) {
          const tint = new T.Color()
          node.getColorAt(i, tint)
          const colored = (m: T.Material) => {
            if (!(m instanceof T.MeshStandardMaterial)) return m
            const result = m.clone()
            result.color.multiply(tint)
            return result
          }
          part.material = Array.isArray(material) ? material.map(colored) : colored(material)
        }
      }
      scene.add(part)
      bounds.expandByObject(part)
    }
  })
  if (!triangles || bounds.isEmpty()) throw new Error('No visible room geometry')
  // Path tracing has no ambient/hemisphere lights. Approximate the editor's
  // diffuse fill with a broad ceiling emitter so enclosed rooms receive it too.
  const strength = Math.max(fill.r, fill.g, fill.b)
  const diffuse = fill.clone().multiplyScalar(1 / Math.PI)
  if (strength > 0) {
    const span = bounds.getSize(new T.Vector3())
    const soft = new T.RectAreaLight(fill.multiplyScalar(1 / strength), strength * 0.72,
      Math.max(1, span.x * 0.78), Math.max(1, span.z * 0.78))
    bounds.getCenter(soft.position)
    soft.position.y = bounds.max.y - 0.04
    soft.rotation.x = -Math.PI / 2
    scene.add(soft)
  }
  return { scene, textureCount: textures.size, diffuse }
}
