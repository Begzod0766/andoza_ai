import type { RoomGeometry } from '@/store/types'
import { describe, expect, it, vi } from 'vitest'
import * as T from 'three'
import { bindRoomReflection, captureRoomCube, wantsRoomReflection } from '../roomReflections'
import { windowEmitters } from '../windowDaylight'
import { withCaptureLighting } from '../captureLighting'

describe('Studio live lighting', () => {
  it('uses the largest two windows, faces inwards and caps total light at noon', () => {
    const room = new T.Group()
    room.rotation.y = Math.PI / 2
    room.position.set(4, 1, 3)
    const plan: RoomGeometry = { walls: ['A', 'B', 'C', 'D'].map((id, i) => ({
      id, length: 4000, elements: [{
        type: 'deraza', width: [3000, 2000, 1000, 3400][i], height: 2000, sill_height: 0,
        id: 'w' + i, position: 100, shopPhotoUrl: i === 3 ? '/opaque.jpg' : undefined,
      }],
    })) }
    expect(windowEmitters(room, plan, false)).toEqual([])
    const lights = windowEmitters(room, plan, true)
    expect(lights.map(l => l.width)).toEqual([3, 2])
    expect(lights.reduce((sum, l) => sum + l.width * l.height * l.intensity, 0)).toBeCloseTo(3.5 * 1.55)
    expect(lights[0].position.x).toBeCloseTo(1.6)
    expect(lights[0].position.y).toBeCloseTo(2)
    expect(new T.Vector3(0, 0, -1).applyQuaternion(lights[0].quaternion).x).toBeCloseTo(1)
    const scene = new T.Scene()
    scene.add(...lights)
    withCaptureLighting(scene, new Map(), () => expect(lights[0].visible).toBe(false))
    expect(lights[0].visible).toBe(true)
  })

  it('leaves matte and authored environments untouched', () => {
    const mat = new T.MeshStandardMaterial()
    expect(wantsRoomReflection(mat)).toBe(false)
    mat.metalness = 0.8
    expect(wantsRoomReflection(mat)).toBe(true)
    mat.metalness = 0
    mat.roughnessMap = new T.Texture()
    expect(wantsRoomReflection(mat)).toBe(true)
    mat.envMap = new T.Texture()
    expect(wantsRoomReflection(mat)).toBe(false)
  })

  it('projects glossy rays into the room and restores the material and shader hooks', () => {
    const mat = new T.MeshPhysicalMaterial({ roughness: 0.26, envMapIntensity: 0.4 })
    const hook = vi.fn()
    mat.onBeforeCompile = hook
    const key = mat.customProgramCacheKey
    const map = new T.Texture()
    const probe = { eye: new T.Vector3(), centre: new T.Vector3(), halfSize: new T.Vector3(2, 2, 2) }
    const restore = bindRoomReflection(mat, map, probe)
    const shader = {
      uniforms: {},
      vertexShader: '#include <worldpos_vertex>',
      fragmentShader: '#include <envmap_physical_pars_fragment>',
    } as unknown as Parameters<typeof mat.onBeforeCompile>[0]
    mat.onBeforeCompile(shader, {} as T.WebGLRenderer)
    expect(mat.envMap).toBe(map)
    expect(hook).toHaveBeenCalledOnce()
    expect(shader.vertexShader).toContain('worldPosition.xyz')
    expect(shader.fragmentShader).toContain('studioProjection(reflectVec)')
    expect(shader.fragmentShader.match(/studioRadiance\(envMapColor.rgb\)/g)).toHaveLength(2)
    expect(shader.uniforms.studioEye.value).toBe(probe.eye)
    restore()
    expect(mat.envMap).toBeNull()
    expect(mat.envMapIntensity).toBe(0.4)
    expect(mat.onBeforeCompile).toBe(hook)
    expect(mat.customProgramCacheKey).toBe(key)
  })

  it.each(['face', 'filter'])('restores targets, ceiling and overlays if the %s pass fails', step => {
    const scene = new T.Scene()
    const line = new T.Line()
    const ceiling = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ colorWrite: false, depthWrite: false }))
    ceiling.userData.roomCeiling = true
    scene.add(line, ceiling)
    const target = {}
    const gl = {
      shadowMap: { autoUpdate: true }, xr: { enabled: true }, autoClear: false,
      getRenderTarget: () => target, getActiveCubeFace: () => 2, getActiveMipmapLevel: () => 1,
      setRenderTarget: vi.fn(),
    } as unknown as T.WebGLRenderer
    const camera = {
      renderTarget: { texture: new T.CubeTexture() },
      update: () => {
        gl.xr.enabled = false
        expect(gl.shadowMap.autoUpdate).toBe(false)
        expect(line.visible).toBe(false)
        expect(ceiling.material.colorWrite).toBe(true)
        if (step === 'face') throw Error('face')
      },
    } as unknown as T.CubeCamera
    expect(() => captureRoomCube(gl, scene, camera, () => { throw Error('filter') })).toThrow(step)
    expect(gl.shadowMap.autoUpdate).toBe(true)
    expect(gl.autoClear).toBe(false)
    expect(gl.xr.enabled).toBe(true)
    expect(gl.setRenderTarget).toHaveBeenCalledWith(target, 2, 1)
    expect(ceiling.material.colorWrite).toBe(false)
    expect(ceiling.material.depthWrite).toBe(false)
    expect(line.visible).toBe(true)
  })
})
