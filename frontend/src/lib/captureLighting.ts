import * as T from 'three'
import { prepareAreaLights } from './windowDaylight'
import { reliefForCapture } from './modelMaterials'
import type { FurnitureRole } from './furnitureRole'

// Tripo's flattened colour atlas sometimes has no finish maps. Keep authored
// PBR materials, glass, metal and any explicit gloss exactly as supplied.
function finish(m: T.Material, role: FurnitureRole): T.Material {
  if (!(m instanceof T.MeshStandardMaterial) || !m.map || m.transparent ||
      m.metalness > 0.05 || m.roughnessMap || m.normalMap ||
      m.bumpMap || m.emissiveMap || m instanceof T.MeshPhysicalMaterial) return m
  if (m.roughness < 0.98 && !reliefForCapture(m)) return m
  const fabric = role === 'sofa' || role === 'armchair'
  const relief = reliefForCapture(m)
  if (!relief && !fabric && !['coffee_table', 'dining_table', 'tv_unit', 'desk', 'shelf', 'wardrobe'].includes(role)) return m
  const copy = m.clone()
  if (relief) {
    copy.normalMap = relief
    copy.normalScale.multiplyScalar(0.5)
  }
  copy.roughness = fabric ? 0.87 : relief ? m.roughness : 0.52
  if (!fabric) return copy
  // Anchor the fibres in metres, independent of UV islands and cube face.
  // Fade the weave below pixel scale to avoid striping at grazing angles.
  copy.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 clothPos;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\nclothPos = (modelMatrix * vec4(transformed,1.)).xyz;')
    shader.fragmentShader = 'varying vec3 clothPos;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>', `#include <map_fragment>
      vec3 pCloth = clothPos * 145.0;
      vec3 cell = fract(floor(pCloth) * vec3(.1031,.1030,.0973));
      cell += dot(cell, cell.yzx + 33.33);
      float fibre = fract((cell.x + cell.y) * cell.z) - .5;
      float fade = 1.0 - smoothstep(.5, 1.8, length(fwidth(pCloth)));
      float thread = sin(dot(pCloth, vec3(4., 5., 3.))) * sin(dot(pCloth, vec3(-3., 4., 5.)));
      diffuseColor.rgb *= 1.0 + fade * (.33 * fibre + .14 * thread);`)
      .replace('#include <opaque_fragment>', `
      float nap = pow(clamp(1. - abs(dot(normal, normalize(vViewPosition))), 0., 1.), 3.);
      outgoingLight += diffuseColor.rgb * .32 * nap;
      #include <opaque_fragment>`)
  }
  return copy
}

// Synchronous by design: the interactive renderer must never see the
// capture lights, even when a cube face fails to allocate.
export function withCaptureLighting<R>(scene: T.Scene, roles: ReadonlyMap<string | undefined, FurnitureRole | undefined>, draw: () => R): R {
  const restore: (() => void)[] = []
  const windows: T.RectAreaLight[] = []
  const fills: T.Light[] = []
  const background = scene.backgroundIntensity
  try {
    scene.traverseVisible(node => {
      // The capture uses its own stronger window emitters.
      if (node.userData.studioDaylight) {
        node.visible = false
        restore.push(() => { node.visible = true })
      }
      if (node instanceof T.AmbientLight || (node instanceof T.DirectionalLight && !node.castShadow)) fills.push(node)
      const opening = node.userData.daylightOpening
      if (opening && windows.length < 4 && opening.w > 0 && opening.h > 0) {
        // The frame's +Z points into the room. A rectangular emitter faces -Z.
        const light = new T.RectAreaLight(0xe9f3ff, 4.2, opening.w, opening.h)
        light.position.copy(node.localToWorld(new T.Vector3(0, opening.h / 2, -0.48)))
        node.getWorldQuaternion(light.quaternion)
        light.rotateY(Math.PI)
        windows.push(light)
      }
      const role = roles.get(node.userData.renderItemId)
      if (!role || !node.userData.renderItemId) return
      node.traverseVisible(mesh => {
        if (!(mesh instanceof T.Mesh)) return
        const original = mesh.material
        const next = (m: T.Material) => {
          if (reliefForCapture(m) && !mesh.geometry.getAttribute("uv")) return m
          const result = finish(m, role)
          if (result !== m) restore.push(() => result.dispose())
          return result
        }
        mesh.material = Array.isArray(original) ? original.map(next) : next(original)
        restore.push(() => { mesh.material = original })
      })
    })
    if (windows.length && scene.background instanceof T.Texture &&
        scene.background.userData.daylight !== false && background > 0 && fills.some(f => f.intensity > 0)) {
      prepareAreaLights()
      // The studio backdrop is a screen gradient, not a source of radiance.
      if (!scene.background.userData.studioBackdrop) scene.backgroundIntensity = background * 4.6
      const area = windows.reduce((a, w) => a + w.width * w.height, 0)
      for (const w of windows) {
        w.intensity *= Math.min(1, 3 / area)
        scene.add(w)
      }
      for (const f of fills) {
        const intensity = f.intensity
        f.intensity *= 0.74
        restore.push(() => { f.intensity = intensity })
      }
    }
    return draw()
  } finally {
    for (const light of windows) light.removeFromParent()
    scene.backgroundIntensity = background
    for (const undo of restore.reverse()) undo()
  }
}
