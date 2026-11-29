/** Task 10: a tap on a pipe, and who wins a press (spec B). Real OrbitControls on a stand-in canvas. */
import { describe, it, expect, vi, afterEach } from 'vitest'
import * as THREE from 'three'
import { OrbitControls } from 'three-stdlib'
import { createPipeTap, itemInFront, pipeClickStops, PIPE_TAP_MS } from '../pipeTap'
import { createMultiTouchGuard } from '@/lib/multiTouchGuard'
import { claimItemPress, itemPressClaimed } from '../pressDrag'

function pointer(type: string, id: number, x: number, y: number, buttons = 1) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX: x, clientY: y })
  Object.assign(e, { pointerId: id, pointerType: 'touch', isPrimary: true })
  Object.defineProperties(e, { pageX: { value: x }, pageY: { value: y } })
  return e
}

function setup() {
  vi.useFakeTimers({ now: 1_000_000 })
  const canvas = document.createElement('div')
  Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 800 } })
  Object.assign(canvas, { setPointerCapture: () => {}, releasePointerCapture: () => {} })
  document.body.appendChild(canvas)
  const camera = new THREE.PerspectiveCamera()
  camera.position.set(0, 1.5, 4)
  const controls = new OrbitControls(camera, canvas)
  controls.update()
  const onTap = vi.fn()
  const tap = createPipeTap({ onTap, pinch: createMultiTouchGuard(window), target: window })
  // What the tube's onPointerDown does: the camera sees the press as well.
  const down = (id: number, x: number, y: number) => {
    canvas.dispatchEvent(pointer('pointerdown', id, x, y))
    if (id === 1) tap.press({ pointerId: id, clientX: x, clientY: y })
  }
  return { canvas, camera, controls, onTap, tap, down }
}

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

describe('a tap on a pipe', () => {
  it('a tap opens', () => {
    const s = setup()
    s.down(1, 100, 300)
    vi.advanceTimersByTime(100)
    s.canvas.dispatchEvent(pointer('pointerup', 1, 100, 300, 0))
    expect(s.onTap).toHaveBeenCalledTimes(1)
    s.tap.dispose(); s.controls.dispose()
  })

  // A finger rolls a little on the glass, and the browser still calls it a click (the wall's ring opens on one):
  // 6 px lost a quick tap on a pipe, and nothing opened at all (phone QA 2026-11-29, #413 1a).
  it('a touch tap that rolls 9 px still opens', () => {
    const s = setup()
    s.down(1, 100, 300)
    document.dispatchEvent(pointer('pointermove', 1, 109, 300))
    vi.advanceTimersByTime(80)
    document.dispatchEvent(pointer('pointerup', 1, 109, 300, 0))
    expect(s.onTap).toHaveBeenCalledTimes(1)
    s.tap.dispose(); s.controls.dispose()
  })

  it("a move of 6 px is the camera's", () => {
    const s = setup()
    const az = s.controls.getAzimuthalAngle()
    s.down(1, 100, 300)
    for (let i = 1; i <= 6; i++) document.dispatchEvent(pointer('pointermove', 1, 100 + i * 8, 300))
    s.controls.update()
    vi.advanceTimersByTime(100)
    document.dispatchEvent(pointer('pointerup', 1, 148, 300, 0))
    expect(s.onTap).not.toHaveBeenCalled()
    expect(s.controls.getAzimuthalAngle()).not.toBe(az)
    s.tap.dispose(); s.controls.dispose()
  })

  it('a move under the slop is still a tap', () => {
    const s = setup()
    s.down(1, 100, 300)
    document.dispatchEvent(pointer('pointermove', 1, 103, 301))
    s.canvas.dispatchEvent(pointer('pointerup', 1, 103, 301, 0))
    expect(s.onTap).toHaveBeenCalledTimes(1)
    s.tap.dispose(); s.controls.dispose()
  })

  it('a second finger is a pinch', () => {
    const s = setup()
    s.down(1, 100, 300)
    s.down(2, 200, 300)
    s.canvas.dispatchEvent(pointer('pointerup', 2, 200, 300, 0))
    vi.advanceTimersByTime(50)
    s.canvas.dispatchEvent(pointer('pointerup', 1, 100, 300, 0))
    expect(s.onTap).not.toHaveBeenCalled()
    s.tap.dispose(); s.controls.dispose()
  })

  it('a hold of 500 ms does nothing', () => {
    const s = setup()
    s.down(1, 100, 300)
    vi.advanceTimersByTime(PIPE_TAP_MS)
    s.canvas.dispatchEvent(pointer('pointerup', 1, 100, 300, 0))
    expect(s.onTap).not.toHaveBeenCalled()
    s.tap.dispose(); s.controls.dispose()
  })

  it('the wall ring never opens for a pipe press', () => {
    const s = setup()
    window.dispatchEvent(pointer('pointerdown', 9, 0, 0))
    expect(itemPressClaimed()).toBe(false)
    s.down(1, 100, 300)
    expect(itemPressClaimed()).toBe(true)
    s.tap.dispose(); s.controls.dispose()
    claimItemPress()
  })
})

describe('who wins a press', () => {
  const item = () => { const o = new THREE.Group(); o.userData.pressItem = true; const m = new THREE.Mesh(); o.add(m); return m }
  it('a press on a disc in front of a pipe is the disc\'s', () => {
    expect(itemInFront([{ object: item(), distance: 2.97 }], 3)).toBe(true)
  })
  it('a disc 0.3 m behind the pipe is not', () => {
    expect(itemInFront([{ object: item(), distance: 3.3 }], 3)).toBe(false)
  })
  it('a plain mesh is not an item', () => {
    expect(itemInFront([{ object: new THREE.Mesh(), distance: 1 }], 3)).toBe(false)
  })
})

describe('the click a pipe tap trails (review: a pipe before a window opened its editor)', () => {
  const opening = () => { const o = new THREE.Object3D(); o.userData.pressItem = true; return o }
  it('a pipe with no item in front stops the click, so the opening plane behind it never gets it', () => {
    expect(pipeClickStops([{ object: new THREE.Object3D(), distance: 2 }, { object: new THREE.Object3D(), distance: 2.1 }], 2)).toBe(true)
  })
  it('an item in front keeps the click', () => {
    expect(pipeClickStops([{ object: opening(), distance: 1.5 }], 2)).toBe(false)
  })
})

describe('a hit tube still raycasts with an invisible material', () => {
  it('Mesh.raycast ignores material.visible', () => {
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -2)], false, 'chordal', 0), 8, 0.03, 6, false)
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }))
    mesh.updateMatrixWorld()
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 1, -1), new THREE.Vector3(0, -1, 0))
    expect(ray.intersectObject(mesh).length).toBeGreaterThan(0)
  })
})
