/**
 * Opening a neighbour by a tap keeps the view, and opens the menu of what was tapped (lib/roomSwitch),
 * across two scenes: StudioPage takes the 3D page down until the next room is in the store, so the room
 * tapped gets a new canvas and a new camera. The old scene is still there, off the page, when the store
 * takes the new room: r3f unmounts it a moment later. It took the switch for itself, so its own camera was
 * moved and the tap was replayed on its canvas, and the new scene started from the room's first view (2026-12-28).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { createContext, useContext, useRef } from 'react'
import * as THREE from 'three'
import type { OrbitControls } from 'three-stdlib'

interface Three { camera: THREE.PerspectiveCamera; gl: { domElement: HTMLCanvasElement }; size: { width: number; height: number } }
const ctx = vi.hoisted(() => ({ current: null as unknown }))
const frames = vi.hoisted(() => new Set<() => void>())
vi.mock('@react-three/fiber', async () => {
  const React = await import('react')
  return {
    useThree: (pick: (s: unknown) => unknown = (s) => s) => pick(React.useContext(ctx.current as React.Context<unknown>)),
    useFrame: (f: () => void) => {
      const latest = React.useRef(f)
      latest.current = f
      React.useEffect(() => {
        const run = () => latest.current()
        frames.add(run)
        return () => { frames.delete(run) }
      }, [])
    },
  }
})
const ThreeContext = createContext<Three | null>(null)
ctx.current = ThreeContext

import { beginRoomSwitch, endRoomSwitch, switchCovers } from '@/lib/roomSwitch'
import { useRoomStore } from '@/store/roomStore'
import { CameraAnimator } from '../CameraControls'
import { RoomSwitchCamera } from '../RoomSwitchCamera'

/** The room's first view, which its framing glides to. */
const START: [number, number, number] = [-9, 12, -8]
const CENTRE: [number, number, number] = [-2, 1, 0]
const PHONE = { width: 375, height: 812 }

function controlsFor(camera: THREE.PerspectiveCamera) {
  return { object: camera, target: new THREE.Vector3(), enabled: true, update: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }
}
interface SceneState extends Three { controls: ReturnType<typeof controlsFor>; host: HTMLDivElement; clicks: number[][] }
function newScene(): SceneState {
  const camera = new THREE.PerspectiveCamera()
  camera.position.set(1, 1, 1)
  const host = document.body.appendChild(document.createElement('div'))
  const domElement = host.appendChild(document.createElement('canvas'))
  const clicks: number[][] = []
  host.addEventListener('click', (e) => clicks.push([e.clientX, e.clientY]))
  return { camera, gl: { domElement }, size: PHONE, controls: controlsFor(camera), host, clicks }
}
/** The scene's camera parts, in ThreeDCanvasScene's order. `aspect` is the canvas's shape as the page knows it. */
function Parts({ aspect, version, drawn }: { aspect: number; version: number; drawn?: boolean }) {
  const three = useContext(ThreeContext) as SceneState
  const controlsRef = useRef(three.controls as unknown as OrbitControls)
  const start = useRef(START), centre = useRef(CENTRE)
  return (
    <>
      <CameraAnimator position={start.current} target={centre.current} controlsRef={controlsRef} version={version} />
      <RoomSwitchCamera controlsRef={controlsRef} viewAspect={aspect} sceneDrawn={drawn} />
    </>
  )
}
const scene = (s: SceneState, aspect = 0.46, version = 0, drawn = true) => (
  <ThreeContext.Provider value={s}><Parts aspect={aspect} version={version} drawn={drawn} /></ThreeContext.Provider>
)
/** `n` frames on screen: the canvas's own loop, then the page's callbacks. */
async function draw(n = 1) {
  for (let i = 0; i < n; i++) await act(async () => { frames.forEach((f) => f()); vi.advanceTimersByTime(16) })
}
const openInStore = (roomId: string) => act(() => useRoomStore.setState({ roomId }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  frames.clear()
  endRoomSwitch()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ roomId: 'r1' })
})
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

const TAP = { x: 120, y: 300 }
/** Room r1 with the camera turned by the user, then a tap on r2, 4 m east and 1 m north of it. */
async function leaveByTap() {
  const old = newScene()
  const page = render(scene(old))
  await draw(200)
  old.camera.position.set(-9.2, 12.5, -4.4)
  old.controls.target.set(-2, 1.4, 0.2)
  beginRoomSwitch({ toId: 'r2', offsetXM: 4, offsetZM: -1, tap: TAP })
  // StudioPage: the page is off the screen first, then the store takes the room, then r3f lets the scene go.
  old.host.remove()
  openInStore('r2')
  await draw(3)
  page.unmount()
  return old
}

describe('a neighbour opened by a tap', () => {
  it('shows from where the camera was, moved with the flat', async () => {
    await leaveByTap()
    const next = newScene()
    render(scene(next))
    await draw(60)
    expect(next.camera.position.toArray()).toEqual([-13.2, 12.5, -3.4].map((n) => expect.closeTo(n, 6)))
    expect(next.controls.target.toArray()).toEqual([-6, 1.4, 1.2].map((n) => expect.closeTo(n, 6)))
  })

  it('keeps that view while the page is still finding the canvas\'s shape, then frames again when asked', async () => {
    await leaveByTap()
    const next = newScene()
    // The page's first guess of the shape, held over many frames (a slow phone), then the real one.
    const page = render(scene(next, 1, 0))
    await draw(10)
    page.rerender(scene(next, 1, 1))
    await draw(10)
    page.rerender(scene(next, 0.46, 2))
    await draw(60)
    expect(next.camera.position.x).toBeCloseTo(-13.2, 6)
    page.rerender(scene(next, 0.46, 3))
    await draw(200)
    expect(next.camera.position.toArray()).toEqual(START)
  })

  it('uses the captured view even if the old canvas has not yet been released, and waits for the room', async () => {
    const old = newScene()
    const oldPage = render(scene(old))
    const view = { position: { x: 5, y: 7, z: 4 }, target: { x: 1, y: 0, z: 3 } }
    beginRoomSwitch({ toId: 'r2', offsetXM: 4, offsetZM: 1, tap: TAP, view })
    openInStore('r2')
    const next = newScene()
    const page = render(scene(next, 0.46, 0, false))
    await draw(10)
    oldPage.unmount()
    expect(next.clicks).toEqual([])
    expect(next.camera.position.toArray()).toEqual([1, 7, 3])
    page.rerender(scene(next))
    await draw(5)
    expect(next.clicks).toEqual([[120, 300]])
    expect(old.clicks).toEqual([])
  })

  it('a later tap cancels the queued one', async () => {
    await leaveByTap()
    const next = newScene()
    render(scene(next))
    beginRoomSwitch({ toId: 'r3', offsetXM: 1, offsetZM: 0, tap: TAP })
    await draw(6)
    expect(next.clicks).toEqual([])
    expect(switchCovers('r3')).toBe(true)
  })

  it('gets the tap on its own canvas, once', async () => {
    const old = await leaveByTap()
    const next = newScene()
    const page = render(scene(next))
    await draw(10)
    expect(next.clicks).toEqual([[120, 300]])
    expect(old.clicks).toEqual([])
    // The canvas changes shape later on (a phone turned): the tap is not made again.
    page.rerender(scene(next, 0.5, 1))
    page.rerender(scene(next, 0.46, 2))
    await draw(10)
    expect(next.clicks).toHaveLength(1)
  })
})

describe('a tap whose room never opened', () => {
  it('leaves the next room opened to its own framing, with nothing tapped', async () => {
    const old = newScene()
    const page = render(scene(old))
    beginRoomSwitch({ toId: 'r2', offsetXM: 4, offsetZM: -1, tap: TAP })
    page.unmount()
    openInStore('r3')
    const next = newScene()
    render(scene(next))
    await draw(200)
    expect(next.camera.position.toArray()).toEqual(START)
    expect(next.clicks).toEqual([])
  })
})
