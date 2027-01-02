import { render, renderHook, act } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import * as THREE from 'three'
import type { OrbitControls } from 'three-stdlib'
import { CameraAnimator } from '../CameraControls'
import { useTourCamera } from '../useTourCamera'

const state = vi.hoisted(() => ({ camera: {}, frame: () => {} }))
vi.mock('@react-three/fiber', () => ({
  useThree: () => state,
  useFrame: (cb: () => void) => { state.frame = cb },
}))
function setup(late = false) {
  const camera = new THREE.PerspectiveCamera()
  state.camera = camera
  const orbit = Object.assign(new THREE.EventDispatcher<{ start: {}; end: {} }>(), {
    target: new THREE.Vector3(), object: camera, update: vi.fn(), enabled: true,
  })
  const controlsRef = { current: orbit as unknown as OrbitControls }
  const app = (v: number, width: number) => <CameraAnimator controlsRef={controlsRef}
    version={v} target={[0, 1, 0]} position={[width, 7, 8]} />
  const controls = controlsRef.current
  if (late) controlsRef.current = null as unknown as OrbitControls
  const ui = render(app(1, 6))
  controlsRef.current = controls
  state.frame()
  return { camera, controlsRef, orbit, app, ui }
}
it.each([true, false])('a late framing update after the first drag yields to the user until a preset is requested (late controls %s)', (late) => {
  const { camera, orbit, app, ui } = setup(late)
  orbit.dispatchEvent({ type: 'start' })
  camera.position.set(2, 3, 4)
  orbit.dispatchEvent({ type: 'end' })
  ui.rerender(app(1, 6.5))
  state.frame()
  expect(camera.position.toArray()).toEqual([2, 3, 4])
  ui.rerender(app(2, 6.5))
  state.frame()
  expect(camera.position.x).toBeGreaterThan(2)
  ui.unmount()
})
it('a tour opened during the first glide returns to the destination, not the first frame', () => {
  const { controlsRef, ui } = setup()
  const { result } = renderHook(() => useTourCamera({
    controlsRef, presetVersion: 1, setPresetVersion: vi.fn(), focusedRoomId: 'r', roomId: 'r',
    setFocusedRoomId: vi.fn(), panorama: false, cameraStation: null, setPanorama: vi.fn(),
    setCameraStation: vi.fn(), wanted: true,
  }))
  act(() => { result.current.prepare('wall' as Parameters<typeof result.current.prepare>[0], true) })
  act(() => result.current.end())
  expect(result.current.override?.position).toEqual([6, 7, 8])
  ui.unmount()
})
