import { describe, expect, it, vi } from 'vitest'
import * as T from 'three'
import { contactPivots, contactResolution, createContactMap } from './contactMap'

describe('projected floor contacts', () => {
  it('limits phone and desktop texture size, retaining rectangular proportions', () => {
    expect(contactResolution(4, 3, true)).toEqual([248, 186])
    expect(contactResolution(7, 14, true)).toEqual([128, 256])
    expect(contactResolution(14, 7, false)).toEqual([512, 256])
  })

  it('reuses stationary contacts and invalidates for live drags, turns, scaling and GLB changes', () => {
    const room = new T.Group(), item = new T.Group(), pivot = new T.Group(), model = new T.Group()
    const ui = new T.Mesh()
    room.add(item)
    item.userData.floorContact = { width: 1, depth: 2, shift: 0 }
    pivot.userData.contactPivot = true
    item.add(pivot, ui)
    pivot.add(model)
    model.add(new T.Mesh())
    const cache = contactPivots()
    expect(cache.changed(room)).toBe(true)
    expect(cache.pivots).toEqual([pivot])
    ui.position.y = 0.5
    expect(cache.changed(room)).toBe(false)
    item.position.x = 0.7
    expect(cache.changed(room)).toBe(true)
    pivot.rotation.y = 0.33
    expect(cache.changed(room)).toBe(true)
    pivot.scale.setScalar(1.25)
    expect(cache.changed(room)).toBe(true)
    model.clear().add(new T.Mesh())
    expect(cache.changed(room)).toBe(true)
    expect(cache.changed(room)).toBe(false)
    item.visible = false
    expect(cache.changed(room)).toBe(true)
    expect(cache.pivots).toHaveLength(0)
    item.visible = true
    item.position.y = 1
    expect(cache.changed(room)).toBe(false)
    expect(cache.pivots).toHaveLength(0)
  })

  it('borrows only visible model geometry and restores GL state if a blur pass fails', () => {
    const root = new T.Group(), receiver = new T.Group(), pivot = new T.Group()
    const model = new T.Mesh(new T.BoxGeometry())
    const hidden = new T.Mesh()
    hidden.visible = false
    pivot.add(model, hidden)
    root.add(pivot, receiver)
    root.position.x = 13
    receiver.position.x = 2
    pivot.position.x = 3
    const pass = createContactMap(4, 3, true)
    const target = new T.WebGLRenderTarget(8, 8)
    const gl = {
      getRenderTarget: () => target, getActiveCubeFace: () => 1, getActiveMipmapLevel: () => 0,
      setRenderTarget: vi.fn(), autoClear: false, xr: { enabled: true }, shadowMap: { autoUpdate: true },
      getClearColor: (c: T.Color) => c.set(0x119955), getClearAlpha: () => 0.6, setClearColor: vi.fn(),
      render(scene: T.Object3D) {
        if (!(scene instanceof T.Scene)) throw new Error('blur')
        expect(scene.children).toHaveLength(1)
        const proxy = scene.children[0] as T.Mesh
        expect(proxy.geometry).toBe(model.geometry)
        expect(proxy.matrix.elements[12]).toBeCloseTo(1)
        expect(proxy.material).not.toBe(model.material)
      },
    } as unknown as T.WebGLRenderer
    const dispose = vi.spyOn(model.geometry, 'dispose')
    expect(() => pass.draw(gl, receiver, [pivot])).toThrow('blur')
    expect(gl.xr.enabled).toBe(true)
    expect(gl.autoClear).toBe(false)
    expect(gl.shadowMap.autoUpdate).toBe(true)
    expect(gl.setRenderTarget).toHaveBeenLastCalledWith(target, 1, 0)
    expect(gl.setClearColor).toHaveBeenLastCalledWith(new T.Color(0x119955), 0.6)
    expect(model.parent).toBe(pivot)
    pass.dispose()
    expect(dispose).not.toHaveBeenCalled()
    target.dispose()
  })
})
