import * as T from 'three'

// Record object edges once, while the snapshot still matches the live meshes.
// Colour and the projection of the normal give independent edge signals.
// A bright sample on a plain wall should average with its neighbours. A
// contrasting stitch in a sofa's colour map should survive the same filter.
export function renderGuide(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera, target: T.WebGLRenderTarget) {
  const guides = new Map<T.Material, T.MeshBasicMaterial>()
  function guide(material: T.Material) {
    let result = guides.get(material)
    if (result) return result
    const surface = material as T.MeshStandardMaterial
    const specular = (material.transparent && material.opacity < 0.95) || surface.metalness > 0.65 ||
      (material instanceof T.MeshPhysicalMaterial && material.transmission > 0.15)
    result = new T.MeshBasicMaterial({
      color: surface.color ?? 0xffffff, map: surface.map ?? null, vertexColors: material.vertexColors,
      alphaTest: Math.max(material.alphaTest, 0.01), opacity: material.opacity, side: material.side,
    })
    result.customProgramCacheKey = () => specular ? 'still-specular' : 'still-diffuse'
    result.onBeforeCompile = shader => {
      shader.vertexShader = 'varying float guideDirection;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n guideDirection = dot(normalize(normalMatrix * normal), vec3(0.31, 0.51, 0.80));',
      )
      shader.fragmentShader = 'varying float guideDirection;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `gl_FragColor = vec4(sqrt(max(diffuseColor.rgb, 0.0)), ${specular ? '0.' : '0.55 + guideDirection * 0.44'});`,
      )
    }
    guides.set(material, result)
    return result
  }
  const background = scene.background
  const restore = new Map<T.Mesh, T.Material | T.Material[]>()
  try {
    scene.background = null
    scene.traverseVisible(obj => {
      if (!(obj instanceof T.Mesh)) return
      restore.set(obj, obj.material)
      obj.material = Array.isArray(obj.material) ? obj.material.map(guide) : guide(obj.material)
    })
    renderer.setRenderTarget(target)
    renderer.setClearColor(0, 0)
    renderer.render(scene, camera)
  } finally {
    renderer.setRenderTarget(null)
    scene.background = background
    restore.forEach((material, mesh) => { mesh.material = material })
    guides.forEach(m => m.dispose())
  }
}

export function stillFilter(shot: T.Texture, guide: T.Texture, samples: number, diffuse: T.Color) {
  return new T.ShaderMaterial({
    uniforms: {
      shot: { value: shot }, guide: { value: guide },
      diffuse: { value: diffuse },
      ambientWeight: { value: Math.max(diffuse.r, diffuse.g, diffuse.b) > 0 ? 2.6 / Math.max(samples, 5) : 0 },
      falloff: { value: samples < 12 ? 0.060 : samples < 32 ? 0.105 : 0.19 },
    },
    blending: T.NoBlending, depthWrite: false, depthTest: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D shot, guide;
      uniform float falloff, ambientWeight;
      uniform vec3 diffuse;
      varying vec2 vUv;
      void main() {
        vec2 pixel = 1. / vec2(textureSize(shot, 0));
        vec4 centre = texture2D(guide, vUv);
        vec3 total = vec3(0.);
        float mass = 0.;
        for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) {
          vec2 offset = vec2(float(x), float(y));
          vec2 pos = vUv + offset * pixel;
          vec4 delta = texture2D(guide, pos) - centre;
          float w = exp(-dot(offset,offset)*falloff - dot(delta.rgb,delta.rgb)*45. - delta.a*delta.a*800.);
          total += min(texture2D(shot, pos).rgb, vec3(8.)) * w;
          mass += w;
        }
        // At very low sample counts regularize the estimate towards the
        // editor's diffuse fill. Never apply this term to the sky.
        vec3 radiance = total / max(mass, 1e-5);
        vec3 ambient = centre.rgb * centre.rgb * diffuse;
        gl_FragColor = vec4(mix(radiance, ambient, step(.005, centre.a) * ambientWeight), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}
