import * as T from 'three'
import { describe, expect, it, vi } from 'vitest'
import { stillScene } from '../localStillScene'
import { renderLocalStill, stillSize } from '../localStill'
import { renderGuide } from '../stillDenoise'

vi.mock('three-gpu-pathtracer', () => ({ WebGLPathTracer: class {} }))

const box = (material: T.Material = new T.MeshStandardMaterial()) => new T.Mesh(new T.BoxGeometry(), material)
const camera = new T.PerspectiveCamera(60, 0.5)

describe('local path-traced still', () => {
  it('keeps the editor’s aspect and applies independent device budgets', () => {
    expect(stillSize({ camera }, true)).toEqual({ width: 320, height: 640, samples: 16 })
    expect(stillSize({ camera }, false)).toEqual({ width: 480, height: 960, samples: 16 })
    expect(stillSize({ camera, width: 3840, height: 2160, samples: 256 }, false))
      .toEqual({ width: 1536, height: 864, samples: 96 })
    expect(stillSize({ camera, width: 3840, height: 2160 }, true)).toMatchObject({ width: 1024, height: 576 })
    expect(() => stillSize({ camera, width: NaN }, true)).toThrow()
    expect(() => stillSize({ camera, samples: -1 }, true)).toThrow()
  })
  it('can be cancelled without allocating a graphics context', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(renderLocalStill({ scene: new T.Scene(), camera, signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
  })
  it('leaves the source hierarchy, transforms and PBR maps under editor control', () => {
    const scene = new T.Scene()
    const group = new T.Group()
    group.position.set(5, 2, -3)
    group.userData.self = group
    const map = new T.Texture()
    map.matrixAutoUpdate = false
    const mat = new T.MeshPhysicalMaterial({ map, roughness: 0.2, metalness: 0.6, clearcoat: 0.4 })
    const model = box(mat)
    model.position.set(1, 0, 0)
    group.add(model)
    scene.add(group)
    const shot = stillScene(scene, camera)
    const mesh = shot.scene.children[0] as T.Mesh<T.BufferGeometry, T.MeshPhysicalMaterial>
    expect(shot.textureCount).toBe(1)
    expect(mesh.matrix.elements.slice(12, 15)).toEqual([6, 2, -3])
    expect(mesh.geometry).not.toBe(model.geometry)
    expect(mesh.geometry.attributes.position).toBe(model.geometry.attributes.position)
    expect(model.geometry.boundingBox).toBeNull()
    expect(mesh.material).not.toBe(mat)
    expect(mesh.material).toMatchObject({ roughness: 0.2, metalness: 0.6, clearcoat: 0.4 })
    expect(mesh.material.map).not.toBe(map)
    expect(mesh.material.map?.image).toBe(map.image)
    mesh.material.map!.matrixAutoUpdate = true
    expect(map.matrixAutoUpdate).toBe(false)
    expect(model.parent).toBe(group)
    expect(model.material).toBe(mat)
  })
  it('excludes hidden walls, depth-only shells, selection handles and invisible proxy meshes', () => {
    const scene = new T.Scene()
    const hidden = new T.Group()
    hidden.visible = false
    hidden.add(box(), new T.PointLight())
    const otherLayer = box()
    otherLayer.layers.set(3)
    scene.add(hidden, otherLayer, box(new T.MeshBasicMaterial({ opacity: 0 })),
      box(new T.MeshBasicMaterial({ side: T.BackSide })),
      new T.Mesh(new T.PlaneGeometry(200, 200), new T.MeshBasicMaterial()),
      box(new T.MeshBasicMaterial({ map: new T.WebGLRenderTarget().texture })),
      box(new T.MeshStandardMaterial({ colorWrite: false })), box(new T.ShaderMaterial()), box(new T.ShadowMaterial()))
    expect(() => stillScene(scene, camera)).toThrow(/visible/)
    scene.add(box(new T.MeshPhysicalMaterial({ transparent: true, opacity: 0.2, transmission: 0.8 })))
    expect(stillScene(scene, camera).scene.children).toHaveLength(1)
  })
  it('expands only the active instances and preserves their colours and positions', () => {
    const batch = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial(), 3)
    batch.count = 2
    batch.setMatrixAt(1, new T.Matrix4().makeTranslation(4, 0, 1))
    batch.setColorAt(1, new T.Color(0x011223))
    const parts = stillScene(new T.Scene().add(batch), camera).scene.children as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]
    expect(parts).toHaveLength(2)
    expect(parts[1].matrix.elements.slice(12, 15)).toEqual([4, 0, 1])
    expect(parts[1].material.color.getHex()).toBe(0x011223)
    expect(batch.material.color.getHex()).toBe(0xffffff)
    batch.count = 1000000
    expect(() => stillScene(new T.Scene().add(batch), camera)).toThrow(/budget/)
  })
  it('normalizes wall RGB and packed GLB colours to the tracer’s four-float stride', () => {
    const scene = new T.Scene()
    const wall = box(), glb = box()
    wall.geometry.setAttribute('color', new T.Float32BufferAttribute([1, 0.75, 0.5], 3))
    glb.geometry.setAttribute('color', new T.Uint8BufferAttribute([255, 0, 255, 0], 4, true))
    scene.add(wall, glb)
    const parts = stillScene(scene, camera).scene.children as T.Mesh[]
    expect([...parts[0].geometry.attributes.color.array]).toEqual([1, 0.75, 0.5, 1])
    expect([...parts[1].geometry.attributes.color.array]).toEqual([1, 0, 1, 0])
    expect(wall.geometry.attributes.color.itemSize).toBe(3)
  })
  it('supports HDRI and replaces ambient fill with a ceiling emitter', () => {
    const scene = new T.Scene()
    const sky = new T.DataTexture(new Uint8Array(8), 2, 1)
    scene.environment = sky
    scene.environmentRotation.y = 2.4
    scene.environmentIntensity = 0.37
    scene.add(box(), new T.AmbientLight(), new T.DirectionalLight())
    const shot = stillScene(scene, camera).scene
    expect(shot.environment).not.toBe(sky)
    expect(shot.environment?.image).toBe(sky.image)
    expect(shot.environmentRotation.y).toBe(2.4)
    expect(shot.environmentIntensity).toBe(0.37)
    expect(shot.children.some(o => o instanceof T.RectAreaLight)).toBe(true)
    expect(shot.children.some(o => o instanceof T.DirectionalLight)).toBe(true)
    expect(scene.children).toHaveLength(3)
  })
  it('restores the snapshot when the filter guide cannot be drawn', () => {
    const scene = new T.Scene()
    const mesh = box()
    const material = mesh.material
    scene.add(mesh)
    const bg = new T.Color('white')
    scene.background = bg
    const renderer = {
      setRenderTarget: vi.fn(), setClearColor: vi.fn(), render: () => { throw new Error('lost') },
    } as unknown as T.WebGLRenderer
    expect(() => renderGuide(renderer, scene, camera, new T.WebGLRenderTarget())).toThrow(/lost/)
    expect(scene.background).toBe(bg)
    expect(mesh.material).toBe(material)
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null)
  })
})
