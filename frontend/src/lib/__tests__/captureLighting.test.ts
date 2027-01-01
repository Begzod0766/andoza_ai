import { expect, it } from 'vitest'
import * as T from 'three'
import { withCaptureLighting } from '../captureLighting'
import { toDiffuseOnly } from '../modelMaterials'

it('lights an actual window inward, restoring shared materials and lights after a failed capture', () => {
  const scene = new T.Scene()
  scene.background = new T.Texture()
  const fill = new T.AmbientLight(0xffffff, 1)
  const opening = new T.Group()
  opening.userData.daylightOpening = { w: 1.5, h: 2 }
  opening.rotation.y = Math.PI / 2
  const old = new T.MeshStandardMaterial({ map: new T.Texture() })
  const sofa = new T.Mesh(new T.BoxGeometry(), old)
  sofa.userData.renderItemId = 'a'
  scene.add(fill, opening, sofa)
  expect(() => withCaptureLighting(scene, new Map([['a', 'sofa']]), () => {
    const window = scene.children.find(c => c instanceof T.RectAreaLight)!
    expect(new T.Vector3(0, 0, -1).applyQuaternion(window.quaternion).x).toBeCloseTo(1)
    expect(fill.intensity).toBeLessThan(1)
    expect(sofa.material).not.toBe(old)
    expect(sofa.material.map).toBe(old.map)
    throw Error('test allocation failure')
  })).toThrow('test allocation failure')
  expect(sofa.material).toBe(old)
  expect(fill.intensity).toBe(1)
  expect(scene.backgroundIntensity).toBe(1)
  expect(scene.children).toEqual([fill, opening, sofa])
})

it('keeps glass and the original atlas and restores only separate tangent-space maps', () => {
  const scene = new T.Scene()
  const normalMap = new T.Texture()
  const map = new T.Texture()
  const glass = new T.MeshPhysicalMaterial({ transparent: true })
  const wood = toDiffuseOnly(new T.MeshStandardMaterial({ normalMap, map }))
  const mesh = new T.Mesh(new T.BoxGeometry(), [glass, wood])
  mesh.userData.renderItemId = 'b'
  scene.add(mesh)
  withCaptureLighting(scene, new Map([['b', 'desk']]), () => {
    expect(scene.children).toHaveLength(1)
    expect(mesh.material[0]).toBe(glass)
    expect((mesh.material[1] as T.MeshStandardMaterial).normalMap).toBe(normalMap)
  })
  expect((wood as T.MeshStandardMaterial).normalMap).toBeNull()
})

it('does not brighten the matte or re-enable daylight when the room light is off', () => {
  const scene = new T.Scene()
  const backdrop = new T.DataTexture()
  scene.background = backdrop
  const fill = new T.AmbientLight(0xffffff, 1)
  const window = new T.Group()
  window.userData.daylightOpening = { w: 1, h: 1 }
  scene.add(fill, window)
  for (const daylight of [true, false]) {
    backdrop.userData = { studioBackdrop: true, daylight }
    withCaptureLighting(scene, new Map(), () => {
      expect(scene.backgroundIntensity).toBe(1)
      expect(scene.children.some(c => c instanceof T.RectAreaLight)).toBe(daylight)
    })
    expect(scene.background).toBe(backdrop)
    expect(fill.intensity).toBe(1)
  }
})
