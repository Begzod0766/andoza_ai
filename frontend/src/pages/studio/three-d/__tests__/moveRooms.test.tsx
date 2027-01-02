/**
 * The «move rooms» mode as ThreeDCanvasScene runs it: sliding a room, resizing it by its walls,
 * and the mode's camera. Its maths is tested in lib/__tests__; what is held here is the wiring
 * round it: what is saved, what is asked first, what is cleared, and where the camera goes.
 *
 * The Canvas only passes its children through, and what it draws is replaced by markers that keep
 * their props, so a drag is a call to the input's own handlers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import type { Room } from '@/lib/api'
import type { RoomBox } from '@/lib/slideRoom'

const { api, confirm, showToast, seen, fiber, mark } = vi.hoisted(() => {
  const seen: Record<string, unknown> = {}
  return {
    api: { getRooms: vi.fn(), updateRoom: vi.fn() },
    confirm: vi.fn(),
    showToast: vi.fn(),
    /** The latest props of each marker, by its name. */
    seen,
    fiber: { state: {} as Record<string, unknown> },
    /** A component that draws only a marker and keeps its props. */
    mark: (name: string) => (props: object) => { seen[name] = props; return <i data-testid={name} /> },
  }
})
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), ...api }))
vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => confirm }))
vi.mock('@/components/ui/Toast', () => ({ showToast, useToast: () => ({ toast: showToast }) }))

vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children?: ReactNode }) => <>{children}</>,
  useFrame: () => {},
  useThree: (pick?: (s: unknown) => unknown) => (pick ? pick(fiber.state) : fiber.state),
}))
vi.mock('@react-three/drei', () => ({
  OrbitControls: () => null, PerformanceMonitor: () => null, AdaptiveDpr: () => null, AdaptiveEvents: () => null, Grid: () => null,
}))
vi.mock('../RoomSlide', async (orig) => ({
  ...(await orig<object>()),
  RoomMoveInput: mark('input'), RoomMoveArrows: mark('arrows'), DoorDimensions: mark('door-dimensions'), GapField: mark('gap'),
  ResizeHandles: mark('handles'), ResizeGhost: mark('ghost'), PolygonGhost: mark('polygon-ghost'), CutOutline: mark('cut'),
}))
vi.mock('../SiblingRoomLayout', () => ({
  SiblingRooms: mark('siblings'), ActiveRoomFocusButton: mark('active-chip'),
  AddRoomButtons: () => null, OpeningLayer: () => null, RoomChipDeclutter: () => null,
}))
vi.mock('../CameraControls', () => ({
  CameraAnimator: mark('camera'),
  DoubleClickFocus: () => null, KeepAutoClear: () => null, DevSceneHandle: () => null, ProportionalPinch: () => null, ViewMovedWatcher: () => null,
}))
vi.mock('@/features/studio/diorama', () => ({ FocusFade: ({ children }: { children?: ReactNode }) => <>{children}</> }))
vi.mock('../useWallsBehindCamera', () => ({
  WallsBehindCamera: ({ children }: { children: (hidden: ReadonlySet<string>) => ReactNode }) => <>{children(new Set())}</>,
}))
vi.mock('@/features/studio/glcleanup', () => ({
  ReleaseGLOnUnmount: () => null, CanvasErrorBoundary: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock('@/features/studio/shadowShell', () => ({ RoomShadowShell: () => null }))
vi.mock('@/features/studio/StudioFurniture', () => ({ DraggableFurnitureModels: () => null }))
vi.mock('@/components/studio/DoorLeaves', () => ({ OpeningLeaves: () => null }))
vi.mock('@/components/studio/WallOpenings', () => ({ WallOpenings: () => null }))
vi.mock('../SceneEnvironment', () => ({
  RealismEffects: (props: object) => { seen.effects = props; return null },
  SceneLighting: mark('light'), MoonriseSky: () => null, SUN_INTENSITY: 1,
}))
vi.mock('../RoomShell', () => ({ RoomScene: () => null, SwapButtons: () => null }))
vi.mock('../RoomSwitchCamera', () => ({ RoomSwitchCamera: () => null }))
vi.mock('../ViewLockGate', () => ({ ViewLockGate: () => null }))
vi.mock('../MultiTouchPan', () => ({ MultiTouchPan: () => null }))
vi.mock('../QiblaMarker', () => ({ QiblaMarker: () => null }))
vi.mock('../RoomScanOverlay', () => ({ RoomScanReference: () => null }))
vi.mock('../ScanEquipment3D', () => ({ ScanEquipment3D: () => null }))
vi.mock('../LightingComponents', () => ({ DraggableLightModels: () => null }))
vi.mock('../ElectricalComponents', () => ({ DraggableElectricalModels: () => null }))
vi.mock('../PlumbingPoints3D', () => ({ PlumbingPoints3D: () => null }))
vi.mock('../TowelRails3D', () => ({ TowelRails3D: () => null }))
vi.mock('../Radiators3D', () => ({ Radiators3D: () => null }))
vi.mock('../Backsplashes3D', () => ({ Backsplashes3D: () => null }))
vi.mock('../Riser3D', () => ({ Riser3D: () => null }))
vi.mock('../Washers3D', () => ({ Washers3D: () => null }))
vi.mock('../VentFan3D', () => ({ VentFan3D: () => null }))
vi.mock('../BathroomBoxes3D', () => ({ BathroomBoxes3D: () => null }))
vi.mock('../ShowerScreens3D', () => ({ ShowerScreens3D: () => null }))
vi.mock('../FloorDrains3D', () => ({ FloorDrains3D: () => null }))
vi.mock('../FreeViewCapture', () => ({ FreeViewCapture: () => null }))
vi.mock('../Panorama360', () => ({ Panorama360: () => null }))
vi.mock('../RoomCameras', () => ({ RoomCameras: () => null }))
vi.mock('../PanoramaSnap', () => ({ PanoramaSnap: () => null }))
vi.mock('../PhoneFraming', () => ({ PhoneFraming: mark('phone-framing') }))
vi.mock('../FlatOverlapHint', () => ({ FlatOverlapHint: () => null }))
vi.mock('../SceneLoadingOverlay', () => ({ SceneLoadingOverlay: () => null }))

import i18n from '@/i18n'
import { apiGeometryToStoreGeometry } from '@/lib/apiRoomGeometry'
import { roomExtents } from '@/lib/roomDims'
import { beginRoomSwitch, endRoomSwitch } from '@/lib/roomSwitch'
import { useRoomMoveStore } from '@/store/roomMoveStore'
import { useRoomStore, type RoomGeometry } from '@/store/roomStore'
import { useViewLockStore } from '@/store/viewLockStore'
import { useWallFocusStore } from '@/store/wallFocusStore'
import { ThreeDCanvasScene } from '../ThreeDCanvasScene'
import type { DoorDimensions, GapField, PolygonGhost, ResizeGhost, ResizeHandles, RoomMoveArrows, RoomMoveInput } from '../RoomSlide'
import type { ActiveRoomFocusButton, SiblingRooms } from '../SiblingRoomLayout'
import type { CameraAnimator } from '../CameraControls'
import { waitForNeighbour } from '../neighbourSave'
import { useFlatRooms } from '../useFlatRooms'

type SceneProps = Parameters<typeof ThreeDCanvasScene>[0]
type PropsOf<C extends (p: never) => unknown> = Parameters<C>[0]
const input = () => seen.input as PropsOf<typeof RoomMoveInput>
const siblings = () => seen.siblings as PropsOf<typeof SiblingRooms>
const camera = () => seen.camera as PropsOf<typeof CameraAnimator>
const shown = (name: string) => screen.queryByTestId(name) !== null

// ── The flat ────────────────────────────────────────────────────────────

type ApiWall = { id: string; length: number; elements: object[] }
const wall = (id: string, length: number, elements: object[] = []): ApiWall => ({ id, length, elements })
/** A door 0.9 m wide whose middle is at `position` (0..1) of its wall. */
const door = (position: number) => ({ type: 'eshik', width: 0.9, height: 2.1, position, sill_height: 0 })
const rect = (w: number, d: number, elements: Record<string, object[]> = {}) => ({
  walls: [wall('A', w, elements.A), wall('B', d, elements.B), wall('C', w, elements.C), wall('D', d, elements.D)],
})
/** 4 x 3 m with its +x +z corner (2 x 1 m) missing; its origin is the mean of its corners, (2, 1.667). */
const lShape = () => ({
  walls: [wall('W1', 4), wall('W2', 2), wall('W3', 2), wall('W4', 1), wall('W5', 2), wall('W6', 3)],
  vertices: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 3], [0, 3]] as [number, number][],
})
const flatRoom = (id: string, geometry: object, layoutPos: { x: number; z: number }, state: object = {}) => ({
  id, name: id, apartment_id: 'apt', room_type: 'mehmonxona', ceiling_h: id === 'r1' ? 2.7 : 3.1, ceiling_height: 2.7,
  updated_at: `${id}-seen`, geometry, state: { ...state, layoutPos },
}) as unknown as Room
/** The neighbour's own things, which every save of it has to carry back. */
const KEPT = { designState: { floorType: 'laminate', wallCoverings: {} }, wallThicknessMm: 200 }

let server: Room[] = []
let client: QueryClient
const controls = {
  target: new THREE.Vector3(), maxDistance: 0, zoomSpeed: 1, enabled: true,
  getDistance: () => 1, dollyIn: vi.fn(), update: vi.fn(),
}
const onSaveRoom = vi.fn()

/** ThreeDPage's part: the open room from the store, the flat's list from its query, the focus. */
let focus: string | null
let setFocus: (id: string | null) => void
let setPreset: SceneProps['setPresetVersion']
let setPose: (pose: SceneProps['poseOverride']) => void
function Page({ roomId }: { roomId: string }) {
  const room = server.find((r) => r.id === roomId)!
  const geometry = useRoomStore((s) => s.geometry)
  const layoutPos = useRoomStore((s) => s.layoutPos)
  const designState = useRoomStore((s) => s.designState)
  const aptRooms = useFlatRooms('apt', roomId)
  const [focusedRoomId, setFocusedRoomId] = useState<string | null>(roomId)
  const [presetVersion, setPresetVersion] = useState(0)
  const [poseOverride, setPoseOverride] = useState<SceneProps['poseOverride']>(null)
  const controlsRef = useRef(controls)
  const [cam] = useState({ position: [0, 5, 8] as [number, number, number], target: [0, 1, 0] as [number, number, number] })
  focus = focusedRoomId; setFocus = setFocusedRoomId; setPreset = setPresetVersion; setPose = setPoseOverride
  const { W, D } = roomExtents(geometry)
  const props = {
    glAttempt: 0, highQuality3d: true, glCanvasRef: { current: null }, initCam: cam, cam, presetVersion, setPresetVersion, poseOverride,
    sceneLightOn: true, sun: { position: [5, 8, 5] }, W, D, H: 2.7, room, geometry, designState, cutaway: 'off',
    controlsRef, aptRooms, activeLayoutPos: layoutPos, onSaveRoom, focusedRoomId, setFocusedRoomId,
    holdBind: () => ({}), cameraStation: null, panorama: false, topView: false, maxPolarAngle: 1.5, topMinDist: 1,
  } as unknown as SceneProps
  return <ThreeDCanvasScene {...props} />
}
function ui(roomId: string) {
  return <QueryClientProvider client={client}><Page roomId={roomId} /></QueryClientProvider>
}
function openInStore(roomId: string) {
  const r = server.find((x) => x.id === roomId)!
  useRoomStore.setState({
    roomId, geometry: apiGeometryToStoreGeometry(r.geometry)!, furniture: [], lights: [], electricals: [],
    layoutPos: (r as unknown as { state: { layoutPos: { x: number; z: number } } }).state.layoutPos,
  })
}
/** Opens `roomId` of the flat, with the mode still off. */
async function open(rooms: Room[], roomId = 'r1') {
  server = rooms
  openInStore(roomId)
  const view = render(ui(roomId))
  await waitFor(() => expect(siblings()?.rooms).toHaveLength(rooms.length))
  return view
}
const mode = (on: boolean) => act(() => useRoomMoveStore.getState().set(on))
const tool = (t: 'move' | 'resize') => act(() => useRoomMoveStore.getState().setTool(t))
const select = (id: string | null) => act(() => input().onSelect(id))
/** One whole gesture inside one act: the finger lifts before anything is drawn again. */
async function slide(...deltas: number[]) {
  const p = input()
  await act(async () => { for (const d of deltas) p.onDrag(d); p.onDragEnd() })
}
async function pull(key: string, ...deltas: number[]) {
  const p = input()
  await act(async () => { for (const d of deltas) p.onResize(key, d); p.onResizeEnd() })
}
const box = (id: string): RoomBox => input().rooms.find((b) => b.id === id) as RoomBox
const size = (g: RoomGeometry) => g.walls.map((w) => w.length)
const store = () => useRoomStore.getState()

/** 4 x 3 m, and 3 x 3 m standing 200 mm east of it. */
const pair = (a: Record<string, object[]> = {}, b: Record<string, object[]> = {}) => [
  flatRoom('r1', rect(4, 3, a), { x: 0, z: 0 }), flatRoom('r2', rect(3, 3, b), { x: 3.7, z: 0 }, KEPT),
]

beforeEach(() => {
  // r3f's tags come out as unknown DOM elements here, and React says so.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const k of Object.keys(seen)) delete seen[k]
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  api.getRooms.mockReset().mockImplementation(async () => server)
  api.updateRoom.mockReset().mockResolvedValue({})
  confirm.mockReset().mockResolvedValue(true)
  showToast.mockReset()
  onSaveRoom.mockReset().mockResolvedValue(undefined)
  controls.target.set(0, 1, 0)
  controls.update.mockReset()
  const cam = new THREE.PerspectiveCamera()
  cam.position.set(1, 6, 7)
  fiber.state = { camera: cam, size: { width: 375, height: 640 }, invalidate: () => {}, set: () => {}, gl: {} }
  useRoomMoveStore.setState({ active: false, tool: 'move' })
  useViewLockStore.setState({ locked: false })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const cameraAt = () => (fiber.state.camera as THREE.Camera).position.toArray()

it('drops expensive passes as a furnished flat appears on touch and waits for the fade before recovery', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(8)
  try {
    const rooms = pair()
    rooms[1].state = { ...rooms[1].state, furniture: Array.from({ length: 16 }, () => ({})) }
    await open(rooms)
    expect(seen.effects).toMatchObject({ enabled: true })
    act(() => setFocus(null))
    expect(seen.effects).toMatchObject({ enabled: false })
    expect(seen.light).toMatchObject({ highQuality: false })
    act(() => setFocus('r1'))
    expect(seen.effects).toMatchObject({ enabled: false })
    await waitFor(() => expect(seen.effects).toMatchObject({ enabled: true }))
    expect(seen.light).toMatchObject({ highQuality: true })
    expect(api.updateRoom).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('a neighbour opened by a tap keeps ⟲ for a view the user turned; any other room opens on its first view', async () => {
  const view = () => useWallFocusStore.getState().view
  server = pair()
  for (const [tapped, was, now] of [['r2', null, null], ['r2', 'front', null], ['r2', 'overview', 'overview'], ['r1', null, 'overview']] as const) {
    useWallFocusStore.setState({ view: was })
    beginRoomSwitch({ toId: tapped, offsetXM: 3.7, offsetZM: 0, tap: { x: 1, y: 1 } })
    openInStore('r2')
    render(ui('r2'))
    expect(view(), `${tapped} tapped, view ${was}`).toBe(now)
    cleanup()
  }
  endRoomSwitch()
})

describe('sliding a room', () => {
  it('saves a neighbour where the finger left it, though it lifted before the next render', async () => {
    await open(pair()); mode(true); select('r2')
    await slide(0.3, 0.6)
    expect(api.updateRoom.mock.calls).toEqual([
      ['r2', { state: { ...KEPT, layoutPos: { x: 3.7, z: 0.6 } }, expected_updated_at: 'r2-seen' }],
    ])
    expect(onSaveRoom).not.toHaveBeenCalled()
    expect(store().layoutPos).toEqual({ x: 0, z: 0 })
  })

  it('measures a drag drawn step by step from where it began, and draws the room there meanwhile', async () => {
    await open(pair()); mode(true); select('r2')
    act(() => input().onDrag(0.3))
    act(() => input().onDrag(0.6))
    expect(siblings().positionOverride).toEqual({ id: 'r2', x: 3.7, z: 0.6 })
    expect(input().selected).toMatchObject({ id: 'r2', cx: 3.7, cz: 0.6 })
    expect((seen.light as { shadowNeighbours: object[] }).shadowNeighbours).toMatchObject([{ id: 'r2', x: 3.7, z: 0.6 }])
    expect((seen.arrows as PropsOf<typeof RoomMoveArrows>).target).toMatchObject({ cz: 0.6 })
    expect(siblings().chipShift).toMatchObject({ id: 'r2', z: 0 })
    expect(api.updateRoom).not.toHaveBeenCalled()
    await act(async () => input().onDragEnd())
    expect(api.updateRoom).toHaveBeenCalledTimes(1)
    expect(siblings().positionOverride).toBeNull()
    // The next drag starts from the new place.
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    await slide(0.4)
    expect(api.updateRoom.mock.calls[1][1].state.layoutPos).toEqual({ x: 3.7, z: 1 })
  })

  it('stops at the door in the shared wall, its trim included, and measures from the door', async () => {
    await open(pair({ B: [door(0.5)] })); mode(true); select('r2')
    const doors = (seen['door-dimensions'] as PropsOf<typeof DoorDimensions>).doors
    expect(doors).toHaveLength(1)
    expect(doors[0][0]).toBeCloseTo(-0.45); expect(doors[0][1]).toBeCloseTo(0.45)
    await slide(2)
    // r2's near end stops 70 mm short of the door: 1.5 - 0.45 - 0.07.
    expect(api.updateRoom.mock.calls[0][1].state.layoutPos.z).toBeCloseTo(0.98)
  })

  it('saves the open room through the store, and moves the camera and its target with it', async () => {
    await open(pair()); mode(true); select('r1')
    act(() => input().onDrag(0.2))
    expect((seen['active-chip'] as PropsOf<typeof ActiveRoomFocusButton>).at![1]).toBeCloseTo(0.2)
    expect((seen.light as { shadowOffset: object }).shadowOffset).toEqual({ x: 0, z: 0.2 })
    await slide(0.5)
    expect(store().layoutPos).toEqual({ x: 0, z: 0.5 })
    expect(onSaveRoom).toHaveBeenCalledTimes(1)
    expect(api.updateRoom).not.toHaveBeenCalled()
    expect(cameraAt()).toEqual([1, 6, 6.5])
    expect(controls.target.toArray()).toEqual([0, 1, -0.5])
    expect(controls.update).toHaveBeenCalledTimes(1)
  })

  it('shows a neighbour at its new place at once, and the server’s copy again when the save is refused', async () => {
    let refuse = (_: Error) => {}
    api.updateRoom.mockImplementation(() => new Promise((_, no) => { refuse = no }))
    await open(pair()); mode(true); select('r2')
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    expect(api.getRooms).toHaveBeenCalledTimes(1)
    await act(async () => refuse(new Error('409')))
    await waitFor(() => expect(box('r2').cz).toBe(0))
    expect(api.getRooms).toHaveBeenCalledTimes(2)
  })

  it('saves a typed gap exactly, without snapping it', async () => {
    await open(pair()); mode(true); select('r2')
    const gap = seen.gap as PropsOf<typeof GapField>
    expect(gap.gapMm).toBe(200)
    await act(async () => gap.onCommit(150))
    expect(api.updateRoom.mock.calls[0][1].state.layoutPos.x).toBeCloseTo(3.65)
    expect(api.updateRoom.mock.calls[0][1].state.layoutPos.z).toBe(0)
  })

  it('saves nothing for a drag that ends where it began', async () => {
    await open(pair()); mode(true); select('r2')
    await slide(0.5, 0)
    expect(api.updateRoom).not.toHaveBeenCalled()
  })
})

describe('changing the same neighbour again', () => {
  /** The server's part: each save it takes gets the next stamp, and one made on an older stamp is refused. */
  function serve() {
    let n = 0
    api.updateRoom.mockImplementation(async (id: string, { expected_updated_at, ...patch }: { expected_updated_at?: string }) => {
      const at = server.findIndex((r) => r.id === id)
      if (expected_updated_at && expected_updated_at !== server[at].updated_at) throw new Error('409')
      const saved = { ...server[at], ...patch, updated_at: `${id}-saved-${++n}` } as Room
      server = server.map((r, i) => (i === at ? saved : r))
      return saved
    })
  }
  /** Holds every save until it is let go, in the order they were sent; the answer is drawn by then. */
  function hold() {
    const answer = api.updateRoom.getMockImplementation()!
    const held: (() => void)[] = []
    api.updateRoom.mockImplementation(async (...args) => {
      await new Promise<void>((go) => { held.push(go) })
      return answer(...args)
    })
    return () => act(async () => { held.shift()!(); await new Promise((drawn) => setTimeout(drawn, 10)) })
  }
  const stamps = () => api.updateRoom.mock.calls.map(([, body]) => body.expected_updated_at)
  const savedPos = (id: string) => (server.find((r) => r.id === id)!.state as unknown as { layoutPos: { x: number; z: number } }).layoutPos
  const typeGap = (mm: number) => act(async () => (seen.gap as PropsOf<typeof GapField>).onCommit(mm))

  it('opens the resized neighbour with the saved dimensions and stamp even on an immediate switch', async () => {
    serve()
    const release = hold()
    const rooms = pair()
    await open(rooms)
    const key = ['room', 'r2']
    client.setQueryData(key, server[1])
    mode(true); tool('resize'); select('r2')
    await pull('B', 0.5)
    let ready = false
    const opened = waitForNeighbour(client, 'r2').then(ok => { ready = ok })
    await Promise.resolve()
    expect(ready).toBe(false)
    await release()
    await opened
    expect(ready).toBe(true)
    const detail = client.getQueryData<Room>(key)!
    expect(detail).toEqual(server[1])
    expect(detail.updated_at).toBe('r2-saved-1')
    expect(detail.geometry.walls[0].length).toBeCloseTo(3.5)
    expect(client.getQueryData<Room[]>(['apt-rooms','apt'])![1]).toEqual(detail)
  })

  it('saves the second change on the stamp the first one was answered with', async () => {
    serve()
    await open(pair()); mode(true); select('r2')
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    await typeGap(350)
    expect(stamps()).toEqual(['r2-seen', 'r2-saved-1'])
    expect(savedPos('r2').x).toBeCloseTo(3.85)
    expect(savedPos('r2').z).toBeCloseTo(0.6)
    await waitFor(() => expect(box('r2').cx).toBeCloseTo(3.85))
    // For whoever reads the list next: the scene may be gone by then.
    expect(client.getQueryData<Room[]>(['apt-rooms', 'apt'])![1].updated_at).toBe('r2-saved-2')
    expect(api.getRooms).toHaveBeenCalledTimes(1)
  })

  it('keeps changes made before the first is answered until it is, and saves them in turn', async () => {
    serve()
    const letGo = hold()
    await open(pair()); mode(true); select('r2')
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    await typeGap(350)
    // Drawn at once, sent only after the first.
    await waitFor(() => expect(box('r2').cx).toBeCloseTo(3.85))
    expect(stamps()).toEqual(['r2-seen'])
    await letGo()
    expect(stamps()).toEqual(['r2-seen', 'r2-saved-1'])
    // A third while the second is still out waits for the second, not for the first.
    await slide(0.2)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.8))
    expect(stamps()).toEqual(['r2-seen', 'r2-saved-1'])
    await letGo()
    expect(stamps()).toEqual(['r2-seen', 'r2-saved-1', 'r2-saved-2'])
    await letGo()
    expect(savedPos('r2').x).toBeCloseTo(3.85)
    expect(savedPos('r2').z).toBeCloseTo(0.8)
    expect(box('r2')).toMatchObject({ cx: savedPos('r2').x, cz: savedPos('r2').z })
    expect(api.getRooms).toHaveBeenCalledTimes(1)
  })

  it('goes by the first answer though it came while the second change was being asked about', async () => {
    serve()
    const letGo = hold()
    let answer = (_: boolean) => {}
    confirm.mockImplementation(() => new Promise((ok) => { answer = ok }))
    await open(pair()); mode(true); select('r2')
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    tool('resize')
    await pull('D', -1)
    expect(confirm).toHaveBeenCalledTimes(1)
    await letGo()
    await act(async () => answer(true))
    expect(stamps()).toEqual(['r2-seen', 'r2-saved-1'])
  })

  it('is refused, and shown as the server has it, when the room was changed elsewhere in between', async () => {
    serve()
    await open(pair()); mode(true); select('r2')
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    server = server.map((r) => (r.id === 'r2' ? { ...flatRoom('r2', rect(3, 3), { x: 3.7, z: -0.4 }, KEPT), updated_at: 'elsewhere' } : r))
    await typeGap(350)
    expect(stamps()).toEqual(['r2-seen', 'r2-saved-1'])
    expect(savedPos('r2')).toEqual({ x: 3.7, z: -0.4 })
    await waitFor(() => expect(box('r2')).toMatchObject({ cx: 3.7, cz: -0.4 }))
  })

  it('is refused when made on a list read before the first was saved, and the first is kept', async () => {
    serve()
    const letGo = hold()
    await open(pair()); mode(true); select('r2')
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    await act(async () => { await client.invalidateQueries({ queryKey: ['apt-rooms', 'apt'] }) })
    await waitFor(() => expect(box('r2').cz).toBe(0))
    await letGo()
    await typeGap(350)
    expect(stamps()).toEqual(['r2-seen', 'r2-seen'])
    await letGo()
    expect(savedPos('r2')).toEqual({ x: 3.7, z: 0.6 })
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
  })

  it('is not sent when the change it was made on is refused', async () => {
    serve()
    const letGo = hold()
    await open(pair()); mode(true); select('r2')
    server = server.map((r) => (r.id === 'r2' ? { ...r, updated_at: 'elsewhere' } : r))
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    await typeGap(350)
    await waitFor(() => expect(box('r2').cx).toBeCloseTo(3.85))
    await letGo()
    expect(stamps()).toEqual(['r2-seen'])
    await waitFor(() => expect(box('r2')).toMatchObject({ cx: 3.7, cz: 0 }))
  })

  it('is still sent after one that never reached the server, nor could the rooms be read again', async () => {
    serve()
    await open(pair()); mode(true); select('r2')
    api.updateRoom.mockRejectedValueOnce(new Error('offline'))
    api.getRooms.mockRejectedValueOnce(new Error('offline'))
    await slide(0.6)
    await waitFor(() => expect(api.getRooms).toHaveBeenCalledTimes(2))
    await typeGap(350)
    expect(stamps()).toEqual(['r2-seen', 'r2-seen'])
    expect(savedPos('r2').x).toBeCloseTo(3.85)
    expect(savedPos('r2').z).toBeCloseTo(0.6)
  })
})

describe('resizing a room into its neighbour', () => {
  const QUESTION = { title: i18n.t('studio.three_d.qoshni_shakli_sarlavha'), description: i18n.t('studio.three_d.qoshni_shakli_matn') }

  it('saves nothing until «Yes», then the neighbour first and the room after it', async () => {
    let answer = (_: boolean) => {}, saved = (_: object) => {}
    confirm.mockImplementation(() => new Promise((ok) => { answer = ok }))
    api.updateRoom.mockImplementation(() => new Promise((ok) => { saved = ok }))
    await open(pair()); mode(true); tool('resize'); select('r1')
    await pull('B', 0.5, 1)
    expect(confirm.mock.calls).toEqual([[QUESTION]])
    expect(api.updateRoom).not.toHaveBeenCalled()
    await act(async () => answer(true))
    // r1 is to end at x = 3, so r2 keeps 3.2 to 5.2.
    expect(api.updateRoom).toHaveBeenCalledTimes(1)
    const [id, body] = api.updateRoom.mock.calls[0]
    expect(id).toBe('r2')
    expect(Object.keys(body).sort()).toEqual(['expected_updated_at', 'geometry', 'state'])
    expect(body.expected_updated_at).toBe('r2-seen')
    expect(body.geometry.walls.map((w: ApiWall) => w.length)).toEqual([2, 3, 2, 3])
    expect(body.state).toMatchObject(KEPT)
    expect(body.state.layoutPos.x).toBeCloseTo(4.2)
    expect(size(store().geometry)).toEqual([4000, 3000, 4000, 3000])
    expect(onSaveRoom).not.toHaveBeenCalled()
    await act(async () => saved({}))
    expect(size(store().geometry)).toEqual([5000, 3000, 5000, 3000])
    expect(store().layoutPos).toEqual({ x: 0.5, z: 0 })
    expect(onSaveRoom).toHaveBeenCalledTimes(1)
    expect(showToast).not.toHaveBeenCalled()
  })

  it('saves nothing on «No»', async () => {
    confirm.mockResolvedValue(false)
    await open(pair()); mode(true); tool('resize'); select('r1')
    await pull('B', 1)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(api.updateRoom).not.toHaveBeenCalled()
    expect(onSaveRoom).not.toHaveBeenCalled()
    expect(size(store().geometry)).toEqual([4000, 3000, 4000, 3000])
    expect(shown('ghost')).toBe(false)
  })

  it('leaves the room as it was, and says so, when the neighbour’s save is refused', async () => {
    api.updateRoom.mockRejectedValue(new Error('409'))
    await open(pair()); mode(true); tool('resize'); select('r1')
    await pull('B', 1)
    expect(size(store().geometry)).toEqual([4000, 3000, 4000, 3000])
    expect(store().layoutPos).toEqual({ x: 0, z: 0 })
    expect(onSaveRoom).not.toHaveBeenCalled()
    expect(showToast.mock.calls).toEqual([[{ variant: 'error', title: i18n.t('studio.three_d.qoshni_saqlanmadi') }]])
    await waitFor(() => expect(api.getRooms).toHaveBeenCalledTimes(2))
  })

  it('cuts the open room through the store when a neighbour grows into it', async () => {
    await open(pair()); mode(true); tool('resize'); select('r2')
    await pull('D', -1)
    expect(confirm).toHaveBeenCalledTimes(1)
    // r2 now starts at 1.2; r1 keeps -2 to 1.
    expect(size(store().geometry)).toEqual([3000, 3000, 3000, 3000])
    expect(store().layoutPos).toEqual({ x: -0.5, z: 0 })
    expect(onSaveRoom).toHaveBeenCalledTimes(1)
    const [id, body] = api.updateRoom.mock.calls[0]
    expect(id).toBe('r2')
    expect(body.geometry.walls.map((w: ApiWall) => w.length)).toEqual([4, 3, 4, 3])
    expect(body.state.layoutPos.x).toBeCloseTo(3.2)
  })

  it('stops short of a door in the neighbour, and says why at the wall', async () => {
    // r2's door on its back wall runs from 0.05 to 0.95 m: no room to take from that side.
    await open(pair({}, { A: [door(1 / 6)] })); mode(true); tool('resize'); select('r1')
    act(() => input().onResize('B', 1))
    const ghost = seen.ghost as PropsOf<typeof ResizeGhost>
    expect(ghost.note).toBe(i18n.t('studio.three_d.blocked_opening'))
    expect(ghost.box.cx + ghost.box.w / 2).toBeCloseTo(2, 1)
    expect(shown('cut')).toBe(false)
  })

  it('asks nothing when no neighbour is reached, and keeps the things in the room where they stand', async () => {
    await open(pair())
    act(() => useRoomStore.setState({
      furniture: [{ id: 'f', name: 'Stul', category: 'stul', x: 0, y: 0 }] as never, lights: [{ id: 'l', xMm: 1000, zMm: 1500 }] as never,
      electricals: [{ id: 'e', wallId: 'A', positionMm: 500 }] as never,
    }))
    mode(true); tool('resize'); select('r1')
    await pull('D', -1)
    expect(confirm).not.toHaveBeenCalled()
    expect(api.updateRoom).not.toHaveBeenCalled()
    expect(size(store().geometry)).toEqual([5000, 3000, 5000, 3000])
    expect(store().layoutPos).toEqual({ x: -0.5, z: 0 })
    expect(store().furniture).toMatchObject([{ id: 'f', x: 500, y: 0 }])
    expect(store().lights).toMatchObject([{ id: 'l', xMm: 2000, zMm: 1500 }])
    expect(store().electricals).toMatchObject([{ id: 'e', positionMm: 1500 }])
    expect(onSaveRoom).toHaveBeenCalledTimes(1)
  })
})

describe('resizing an L-shaped room by a wall', () => {
  /** The L (x -2 to 2, z -1.667 to 1.333 round its origin), and a 3 x 4 m room 200 mm east of it. */
  const flat = () => [flatRoom('r1', lShape(), { x: 0, z: 0 }), flatRoom('r2', rect(3, 4), { x: 3.7, z: 0 }, KEPT)]

  it('moves the wall along its own normal, and saves the new outline with its new middle', async () => {
    await open(flat()); mode(true); tool('resize'); select('r1')
    expect((seen.handles as PropsOf<typeof ResizeHandles>).points.map((p) => [p.key, p.axis])).toEqual([
      ['e0', 'z'], ['e1', 'x'], ['e2', 'z'], ['e3', 'x'], ['e4', 'z'], ['e5', 'x'],
    ])
    act(() => input().onResize('e0', -0.5))
    const ghost = seen['polygon-ghost'] as PropsOf<typeof PolygonGhost>
    expect(ghost.labels.map((l) => l.text)).toEqual(['3.50 m', '2.50 m'])
    await act(async () => input().onResizeEnd())
    expect(store().geometry.vertices).toEqual([[0, 0], [4000, 0], [4000, 2500], [2000, 2500], [2000, 3500], [0, 3500]])
    expect(size(store().geometry)).toEqual([4000, 2500, 2000, 1000, 2000, 3500])
    // Two of its six corners went 0.5 m back, so their mean went a third of that.
    expect(store().layoutPos!.x).toBeCloseTo(0)
    expect(store().layoutPos!.z).toBeCloseTo(-1 / 6)
    expect(confirm).not.toHaveBeenCalled()
    expect(onSaveRoom).toHaveBeenCalledTimes(1)
  })

  it('asks before it cuts the neighbour, saves nothing on «No» and both rooms on «Yes»', async () => {
    confirm.mockResolvedValueOnce(false)
    await open(flat()); mode(true); tool('resize'); select('r1')
    act(() => input().onResize('e1', 1))
    expect(shown('polygon-ghost')).toBe(true)
    expect(shown('cut')).toBe(true)
    await act(async () => input().onResizeEnd())
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(api.updateRoom).not.toHaveBeenCalled()
    expect(onSaveRoom).not.toHaveBeenCalled()

    await pull('e1', 1)
    expect(confirm).toHaveBeenCalledTimes(2)
    const [id, body] = api.updateRoom.mock.calls[0]
    expect(id).toBe('r2')
    // An L now: r1's corner, with the 200 mm between them, taken out of it.
    expect(body.geometry.vertices).toEqual([[0, 2.533], [1, 2.533], [1, 0], [3, 0], [3, 4], [0, 4]])
    expect(body.state).toMatchObject({ wallThicknessMm: 200, designState: { floorType: 'laminate' } })
    expect(store().geometry.vertices).toEqual([[0, 0], [5000, 0], [5000, 2000], [2000, 2000], [2000, 3000], [0, 3000]])
    expect(onSaveRoom).toHaveBeenCalledTimes(1)
  })

  it('stays as it was when the neighbour’s save is refused', async () => {
    api.updateRoom.mockRejectedValue(new Error('409'))
    await open(flat()); mode(true); tool('resize'); select('r1')
    await pull('e1', 1)
    expect(store().geometry.vertices).toHaveLength(6)
    expect(size(store().geometry)).toEqual([4000, 2000, 2000, 1000, 2000, 3000])
    expect(onSaveRoom).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledTimes(1)
  })
})

describe('what puts the mode and its selection away', () => {
  it('the lock turns the mode off', async () => {
    await open(pair()); mode(true)
    expect(shown('input')).toBe(true)
    act(() => useViewLockStore.setState({ locked: true }))
    expect(useRoomMoveStore.getState().active).toBe(false)
    expect(shown('input')).toBe(false)
  })

  it('leaving the mode clears the room picked and where a drag had it', async () => {
    await open(pair()); mode(true); select('r2')
    act(() => input().onDrag(0.6))
    expect(siblings().positionOverride).not.toBeNull()
    mode(false)
    expect(siblings().positionOverride).toBeNull()
    expect(siblings().chipShift).toBeNull()
    mode(true)
    expect(input().selected).toBeNull()
    expect(api.updateRoom).not.toHaveBeenCalled()
  })

  it('another room picked drops a half-done resize: lifting the finger saves nothing', async () => {
    await open(pair()); mode(true); tool('resize'); select('r2')
    act(() => input().onResize('B', 0.5))
    // As tall as the room itself, not as the open one.
    expect((seen.ghost as PropsOf<typeof ResizeGhost>).height).toBe(3.1)
    expect(shown('ghost')).toBe(true)
    select('r1')
    expect(shown('ghost')).toBe(false)
    await act(async () => input().onResizeEnd())
    expect(api.updateRoom).not.toHaveBeenCalled()
    expect(onSaveRoom).not.toHaveBeenCalled()
  })

  it('leaving the mode drops a half-done resize', async () => {
    await open(pair()); mode(true); tool('resize'); select('r2')
    act(() => input().onResize('B', 0.5))
    mode(false)
    expect(shown('ghost')).toBe(false)
    mode(true); tool('resize'); select('r2')
    expect(shown('ghost')).toBe(false)
    await act(async () => input().onResizeEnd())
    expect(api.updateRoom).not.toHaveBeenCalled()
  })

  it('opening another room clears the room picked', async () => {
    const view = await open(pair()); mode(true); select('r2')
    expect(input().selected?.id).toBe('r2')
    act(() => openInStore('r2'))
    view.rerender(ui('r2'))
    await waitFor(() => expect(input().selected).toBeNull())
  })
})

describe('the mode’s controls', () => {
  it('are the arrow with its door sizes and gap for moving, the wall dots for resizing', async () => {
    await open(pair()); mode(true)
    expect(['arrows', 'door-dimensions', 'gap', 'handles'].filter(shown)).toEqual([])
    select('r2')
    expect(['arrows', 'door-dimensions', 'gap', 'handles'].filter(shown)).toEqual(['arrows', 'door-dimensions', 'gap'])
    expect(input()).toMatchObject({ axis: 'z', handles: [], phone: true })
    tool('resize')
    expect(['arrows', 'door-dimensions', 'gap', 'handles'].filter(shown)).toEqual(['handles'])
    expect(input().axis).toBeNull()
    expect(input().handles.map((h) => h.key)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('are drawn after the rooms and before the camera', async () => {
    await open(pair()); mode(true); select('r2')
    const order = [...document.querySelectorAll('[data-testid]')].map((el) => (el as HTMLElement).dataset.testid)
    expect(order).toEqual(['light', 'active-chip', 'siblings', 'input', 'arrows', 'door-dimensions', 'gap', 'camera', 'phone-framing'])
  })
})

describe('the mode’s camera', () => {
  const fromAbove = () => {
    const { position: [px, py, pz], target: [tx, , tz] } = camera()
    return { over: [tx, tz], height: py, lean: Math.hypot(px - tx, pz - tz) / py }
  }

  it('goes over the whole flat from above, and lets the focus go', async () => {
    await open(pair())
    expect(focus).toBe('r1')
    mode(true)
    expect(focus).toBeNull()
    // The flat runs from x = -2 to 5.2.
    expect(fromAbove().over[0]).toBeCloseTo(1.6)
    expect(fromAbove().over[1]).toBeCloseTo(0)
    expect(fromAbove().lean).toBeLessThan(0.2)
    expect((seen['phone-framing'] as { active: boolean }).active).toBe(false)
  })

  it('stands still while rooms are placed, and fits again when a room joins the flat', async () => {
    await open(pair()); mode(true); select('r2')
    const before = camera()
    await slide(0.6)
    await waitFor(() => expect(box('r2').cz).toBeCloseTo(0.6))
    expect(camera().position).toBe(before.position)
    expect(camera().target).toBe(before.target)
    server = [...pair(), flatRoom('r3', rect(3, 3), { x: 6.9, z: 0 })]
    await act(async () => { await client.invalidateQueries({ queryKey: ['apt-rooms', 'apt'] }) })
    await waitFor(() => expect(fromAbove().over[0]).toBeCloseTo(3.2))
  })

  it('comes back with the focus when the mode is done', async () => {
    await open(pair()); mode(true); mode(false)
    expect(focus).toBe('r1')
    expect(camera().position).toEqual([1, 6, 7])
    expect(camera().target).toEqual([0, 1, 0])
  })

  it('comes back to the whole flat when that was the view', async () => {
    await open(pair())
    act(() => setFocus(null))
    mode(true); mode(false)
    expect(focus).toBeNull()
    expect(camera().position).toEqual([1, 6, 7])
  })

  it('gives way to the pose the guide asks for', async () => {
    await open(pair()); mode(true)
    act(() => setPose({ position: [9, 9, 9], target: [1, 1, 1], version: 0 } as SceneProps['poseOverride']))
    expect(camera()).toMatchObject({ position: [9, 9, 9], target: [1, 1, 1] })
  })

  it('gives way to a newer framing request, and to another focus', async () => {
    await open(pair())
    const framed = camera().position
    mode(true); mode(false)
    expect(camera().position).not.toEqual(framed)
    act(() => setPreset((n) => n + 1))
    expect(camera().position).toEqual(framed)

    mode(true); mode(false)
    expect(camera().position).toEqual([1, 6, 7])
    act(() => setFocus(null))
    expect(camera().position).not.toEqual([1, 6, 7])
  })
})
