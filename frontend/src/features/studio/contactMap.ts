import * as T from 'three'

// Only the rendered GLB under the pivot belongs to the contact pass. Ignore
// the editor's selection box, labels, wall shell, and anything hung overhead.
export function contactPivots() {
  const pivots: T.Object3D[] = []
  const snapshots: number[] = []
  const sample = (n: number) => {
    if (snapshots[cursor] !== n) dirty = true
    snapshots[cursor++] = n
  }
  let cursor = 0, dirty = false
  const collect = (item: T.Object3D) => {
    if (!item.visible || !item.userData.floorContact || Math.abs(item.position.y) > 0.005) return
    const pivot = item.children.find(child => child.userData.contactPivot)
    if (!pivot?.visible) return
    pivots.push(pivot)
    sample(item.id)
    sample(item.position.x)
    sample(item.position.z)
    sample(pivot.position.y)
    sample(pivot.rotation.y)
    sample(pivot.scale.x)
    const model = pivot.children[0]
    sample(model?.children[0]?.id ?? 0) // GLB replacement or parts hidden
    sample(model?.scale.x ?? 1)
    sample(model?.scale.z ?? 1)
    sample(model?.position.z ?? 0)
  }
  return {
    pivots,
    changed(root: T.Object3D) {
      pivots.length = cursor = 0
      dirty = false
      for (const item of root.children) collect(item)
      if (cursor !== snapshots.length) dirty = true
      snapshots.length = cursor
      return dirty
    },
  }
}

export function contactResolution(w: number, d: number, mobile: boolean) {
  const pixelsPerMetre = Math.min(mobile ? 62 : 105, (mobile ? 256 : 512) / Math.max(w, d))
  return [Math.max(16, Math.ceil(w * pixelsPerMetre)), Math.max(16, Math.ceil(d * pixelsPerMetre))] as const
}

// A height rather than a silhouette. A close foot needs a short, dense
// contact. A seat or a table top only subtracts a broad patch of skylight.
const vertexShader = `
  varying float height;
  void main() {
    vec4 p = modelMatrix * vec4(position, 1.);
    height = p.y;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`
const fragmentShader = `
  varying float height;
  void main() {
    float nearFloor = 1.0 - smoothstep(0.02, 0.20, height);
    float broad = 1.0 - smoothstep(-0.20, 1.38, height);
    gl_FragColor = vec4(nearFloor, broad, 0., 1.);
  }`

// Two separable kernels in one texture, both measured in metres. A single
// blur smears the chair feet or draws a hard tabletop rectangle on the floor.
const blur = `
  varying vec2 at;
  uniform sampler2D source;
  uniform vec2 axis;
  uniform vec2 pixel;
  void main() {
    vec2 fine = max(axis * 0.014, pixel * 0.70);
    vec2 soft = max(axis * 0.060, pixel);
    vec2 sum = texture2D(source, at).rg * vec2(0.375, 0.22);
    for(int i = -1; i <= 1; i += 2) {
      vec2 a = fine * float(i), b = soft * float(i);
      sum.r += texture2D(source, at+a).r * 0.25 + texture2D(source, at+2.*a).r * 0.0625;
      sum.g += texture2D(source, at+b).g * 0.19 + texture2D(source, at+2.*b).g * 0.12
             + texture2D(source, at+3.*b).g * 0.06 + texture2D(source, at+4.*b).g * 0.02;
    }
    gl_FragColor = vec4(sum, 0., 1.);
  }`

export function createContactMap(width: number, depth: number, mobile: boolean) {
  const [cols, rows] = contactResolution(width, depth, mobile)
  const map = new T.WebGLRenderTarget(cols, rows)
  const scratch = new T.WebGLRenderTarget(cols, rows, { depthBuffer: false })
  const camera = new T.OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 0, 1.5)
  camera.position.y = -0.04
  camera.up.set(0, 0, 1)
  camera.lookAt(0, 0, 0)
  const scene = new T.Scene()
  const height = new T.ShaderMaterial({ vertexShader, fragmentShader, side: T.DoubleSide })
  const uniforms = {
    source: { value: map.texture }, axis: { value: new T.Vector2() }, pixel: { value: new T.Vector2() },
  }
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms, vertexShader: 'varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy,0.,1.); }',
    fragmentShader: blur, depthTest: false, depthWrite: false,
  }))
  quad.frustumCulled = false
  const inverse = new T.Matrix4()
  const pool: T.Mesh[] = []
  const clear = new T.Color()
  function draw(gl: T.WebGLRenderer, receiver: T.Object3D, pivots: T.Object3D[]) {
    let used = 0
    receiver.updateWorldMatrix(true, false)
    inverse.copy(receiver.matrixWorld).invert()
    for (const pivot of pivots) {
      pivot.updateWorldMatrix(true, true)
      pivot.traverseVisible(obj => {
        if (!(obj instanceof T.Mesh) || !obj.geometry.attributes.position) return
        // Borrow vertex buffers without mutating the live scene or cloning textures.
        const proxy = pool[used] ??= new T.Mesh(obj.geometry, height)
        proxy.geometry = obj.geometry
        proxy.matrixAutoUpdate = false
        proxy.matrix.multiplyMatrices(inverse, obj.matrixWorld)
        proxy.matrixWorldNeedsUpdate = true
        if (proxy.parent !== scene) scene.add(proxy)
        used++
      })
    }
    while (pool.length > used) pool.pop()!.removeFromParent()
    const target = gl.getRenderTarget(), face = gl.getActiveCubeFace(), mip = gl.getActiveMipmapLevel()
    const auto = gl.autoClear, xr = gl.xr.enabled, shadows = gl.shadowMap.autoUpdate
    const alpha = gl.getClearAlpha()
    gl.getClearColor(clear)
    try {
      gl.xr.enabled = false
      gl.shadowMap.autoUpdate = false
      gl.autoClear = true
      gl.setClearColor(0, 0)
      gl.setRenderTarget(map)
      gl.render(scene, camera)
      uniforms.source.value = map.texture
      uniforms.axis.value.set(1 / width, 0)
      uniforms.pixel.value.set(1 / cols, 0)
      gl.setRenderTarget(scratch)
      gl.render(quad, camera)
      uniforms.source.value = scratch.texture
      uniforms.axis.value.set(0, 1 / depth)
      uniforms.pixel.value.set(0, 1 / rows)
      gl.setRenderTarget(map)
      gl.render(quad, camera)
    } finally {
      gl.setClearColor(clear, alpha)
      gl.shadowMap.autoUpdate = shadows
      gl.xr.enabled = xr
      gl.autoClear = auto
      gl.setRenderTarget(target, face, mip)
    }
  }
  return {
    texture: map.texture, draw,
    dispose() {
      scene.clear()
      pool.length = 0
      height.dispose()
      quad.material.dispose()
      quad.geometry.dispose()
      scratch.dispose()
      map.dispose()
    },
  }
}
