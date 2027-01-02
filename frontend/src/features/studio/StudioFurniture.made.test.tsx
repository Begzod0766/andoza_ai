/**
 * A piece made on /mebel in the 3D view: it is its project's, so no part is taken off it.
 *
 * Same harness as StudioFurniture.yaw.test.tsx: a real react-three-fiber root driven directly, with a stub
 * renderer. What floats over a model (drei's Html) is caught and rendered as the DOM it is.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import * as THREE from 'three'
import { createRoot, events as pointerEvents, extend } from '@react-three/fiber'

let scene = new THREE.Group()
/** What floats over the model, one for each time it was drawn. */
const bars: ReactNode[] = []
vi.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(() => ({ scene }), { preload: () => {}, clear: () => {} }),
  Html: ({ children }: { children: ReactNode }) => { bars.push(children); return null },
}))
const exported = vi.hoisted(() => ({ exportPartToGlb: vi.fn(async () => ({ buffer: new ArrayBuffer(4), sizeM: { w: 1, d: 1, h: 1 }, worldCenter: { x: 0, y: 0, z: 0 } })) }))
vi.mock('@/lib/modelParts', async (orig) => ({ ...(await orig<object>()), ...exported }))
vi.mock('@/lib/modelDb', () => ({ saveModelToDb: vi.fn(async () => {}), arrayBufferToBlobUrl: () => 'blob:part' }))

/** The name each surface was made by. */
const names = vi.hoisted(() => [] as string[])
vi.mock('@/lib/modelMaterials', async (orig) => {
  const real = await orig<typeof import('@/lib/modelMaterials')>()
  return { ...real, toStudioMaterial: (...a: Parameters<typeof real.toStudioMaterial>) => { names.push(a[1]!.model ?? ''); return real.toStudioMaterial(...a) } }
})

import i18n from '@/i18n'
import { partKeyFor } from '@/lib/modelParts'
import { useRoomStore, type UserFurnitureEntry } from '@/store/roomStore'
import { HoldDeleteButton, resetHoldToDelete } from '@/hooks/useHoldToDelete'
import { HOLD_DELETE_MS } from '@/lib/holdToDelete'
import { useExclusiveSelection } from '@/pages/studio/three-d/useExclusiveSelection'
import { useThreeDKeyboardShortcuts } from '@/pages/studio/three-d/useThreeDKeyboardShortcuts'
import { DraggableFurnitureModels, FurnitureModels } from './StudioFurniture'

extend(THREE)

const renderer = (canvas: HTMLCanvasElement) => ({
  domElement: canvas, render: () => {}, setSize: () => {}, setPixelRatio: () => {}, setClearColor: () => {}, setAnimationLoop: () => {},
  getContext: () => null, dispose: () => {}, outputColorSpace: '', toneMapping: 0, shadowMap: { enabled: false, type: 0, needsUpdate: false },
  info: { autoReset: true, reset: () => {}, render: { frame: 0 } }, capabilities: { isWebGL2: true },
}) as unknown as THREE.WebGLRenderer

const own = (over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry =>
  ({ id: 'own', name: 'Shkaf', emoji: '📦', blobId: 'own', modelPath: 'blob:own', scale: 1, sizeM: { w: 1, d: 1, h: 1 }, hasTextures: false, ...over })

/** The bar over the selected part of a placed own model. */
function partBar(entry: UserFurnitureEntry) {
  scene = new THREE.Group()
  const door = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())
  door.name = 'door'
  const side = door.clone()
  side.name = 'side'
  scene.add(door, side)
  bars.length = 0
  useRoomStore.setState({ furniture: [{ id: 'f1', furniture_id: 'own', x: 0, y: 0, rotation: 0 }], userFurniture: [entry], catalogFurniture: [] })
  const canvas = document.createElement('canvas')
  const root = createRoot(canvas)
  root.configure({ gl: renderer, frameloop: 'never', size: { width: 800, height: 600, top: 0, left: 0 } })
  act(() => {
    root.render(<DraggableFurnitureModels controlsRef={{ current: null }} roomW={6000} roomD={6000} toolMode="part" selectedId="f1"
      onSelectItem={() => {}} onDelete={() => {}} selectedPart={{ itemId: 'f1', partKey: partKeyFor(scene, door)!, label: 'door' }} onSelectPart={() => {}} />)
  })
  render(<>{bars.map((b, i) => <div key={i}>{b}</div>)}</>)
  return () => act(() => root.unmount())
}

beforeEach(() => { cleanup(); vi.clearAllMocks() })

describe('a part of an own model', () => {
  it('comes off an upload', async () => {
    const close = partBar(own())
    await act(async () => { fireEvent.click(screen.getAllByText('Ajratish').at(-1)!) })
    expect(exported.exportPartToGlb).toHaveBeenCalledTimes(1)
    expect(useRoomStore.getState().userFurniture).toHaveLength(2)
    close()
  })

  it('does not come off a made piece', () => {
    const close = partBar(own({ mebelPart: 'floor' }))
    expect(screen.getAllByText('door').length).toBeGreaterThan(0)
    expect(screen.queryAllByText('Ajratish')).toEqual([])
    close()
  })
})

describe('a made piece called «Osma unitaz»', () => {
  /** Where the model is drawn in the room, or null when it is not. */
  function drawnAt(entry: UserFurnitureEntry, over: Record<string, unknown> = {}) {
    scene = new THREE.Group()
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
    useRoomStore.setState({
      furniture: [{ id: 'f1', furniture_id: 'own', name: entry.name, x: 0, y: 0, rotation: 0 }], userFurniture: [entry], catalogFurniture: [],
      roomType: 'hammom', viewStage: 'full', ...over,
    } as never)
    const root = createRoot(document.createElement('canvas'))
    root.configure({ gl: renderer, frameloop: 'never', size: { width: 800, height: 600, top: 0, left: 0 } })
    let store: ReturnType<typeof root.render>
    act(() => {
      store = root.render(<DraggableFurnitureModels controlsRef={{ current: null }} roomW={6000} roomD={6000} toolMode="move" selectedId={null}
        onSelectItem={() => {}} onDelete={() => {}} selectedPart={null} onSelectPart={() => {}} />)
    })
    let at: THREE.Vector3 | null = null
    const all = store!.getState().scene
    all.updateMatrixWorld(true)
    all.traverse((o) => { if ((o as THREE.Mesh).isMesh && !at) at = o.getWorldPosition(new THREE.Vector3()) })
    act(() => root.unmount())
    return at as THREE.Vector3 | null
  }
  const called = (made: boolean) => own({ name: 'Osma unitaz', ...(made ? { mebelPart: 'floor' as const } : {}) })

  it('stands where it was put, not out on a toilet frame', () => {
    expect(drawnAt(called(false))!.z).toBeGreaterThan(0.05)
    expect(drawnAt(called(true))!.z).toBeCloseTo(0)
  })
  it('comes with Mebel: not drawn at Jihozlar, when a toilet is', () => {
    expect(drawnAt(called(false), { viewStage: 'jihozlar' })).not.toBeNull()
    expect(drawnAt(called(true), { viewStage: 'jihozlar' })).toBeNull()
  })
  it('has its surfaces from the file alone, as no import called so has', () => {
    names.length = 0
    drawnAt(called(false))
    expect([...new Set(names)]).toEqual(['Osma unitaz'])
    names.length = 0
    drawnAt(called(true))
    expect([...new Set(names)]).toEqual([''])
  })
})

describe('a made piece that has just emptied', () => {
  const empty = () => useRoomStore.getState().setShelf({ userFurniture: [], emptyMade: ['own'], shelfOwner: 'u' })

  it('takes the menu of a hold on it along: nothing deletes what is not there', () => {
    vi.useFakeTimers()
    resetHoldToDelete()
    scene = new THREE.Group()
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
    useRoomStore.setState({ furniture: [{ id: 'f1', furniture_id: 'own', x: 0, y: 0, rotation: 0 }], userFurniture: [own({ mebelPart: 'floor' })], emptyMade: [], catalogFurniture: [], viewStage: 'full', roomType: null })
    const canvas = document.body.appendChild(document.createElement('canvas'))
    const root = createRoot(canvas)
    root.configure({ gl: renderer, events: pointerEvents, frameloop: 'never', size: { width: 800, height: 600, top: 0, left: 0 }, camera: { position: [0, 0.5, 6], rotation: [0, 0, 0] } })
    act(() => {
      root.render(<DraggableFurnitureModels controlsRef={{ current: null }} roomW={6000} roomD={6000} toolMode="move" selectedId={null}
        onSelectItem={() => {}} onDelete={() => {}} selectedPart={null} onSelectPart={() => {}} />)
    })
    render(<HoldDeleteButton />)
    const press = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    Object.defineProperty(press, 'offsetX', { value: 400 })
    Object.defineProperty(press, 'offsetY', { value: 300 })
    act(() => { canvas.dispatchEvent(press); vi.advanceTimersByTime(HOLD_DELETE_MS + 50) })
    expect(screen.getByText("O'chirish")).toBeTruthy()
    act(empty)
    expect(screen.queryByText("O'chirish")).toBeNull()
    act(() => root.unmount())
    canvas.remove()
    vi.useRealTimers()
  })

  it('lets go of the selection, of it or of a part of it: Delete takes nothing away', () => {
    useRoomStore.setState({ furniture: [{ id: 'f1', furniture_id: 'own', x: 0, y: 0, rotation: 0 }], userFurniture: [own({ mebelPart: 'floor' })], emptyMade: [] })
    const { result, unmount } = renderHook(() => {
      const sel = useExclusiveSelection()
      useThreeDKeyboardShortcuts({ ...sel, setToolMode: vi.fn(), setSceneLightOn: vi.fn(), setLightsOn: vi.fn(), setPresetVersion: vi.fn(), setSelectedWall: vi.fn() })
      return sel
    })
    const press = () => act(() => { fireEvent.keyDown(window, { key: 'Delete' }) })
    const off = () => useRoomStore.getState().furniture[0].hiddenParts
    const fill = () => useRoomStore.getState().setShelf({ userFurniture: [own({ mebelPart: 'floor' })], emptyMade: [], shelfOwner: 'u' })
    for (const select of [() => result.current.selectFurniture('f1'), () => result.current.selectFurniturePart({ itemId: 'f1', partKey: 'door', label: 'door' })]) {
      act(select)
      act(empty)
      press()
      expect([result.current.selectedFurId, result.current.selectedPart, useRoomStore.getState().furniture.length, off()]).toEqual([null, null, 1, undefined])
      act(fill)
    }
    act(() => result.current.selectFurniturePart({ itemId: 'f1', partKey: 'door', label: 'door' }))
    press()
    expect(off()).toEqual(['door']) // as ever, when it is there
    unmount()
  })
})

describe('a made piece in a room lower than it is', () => {
  /** How tall the model is drawn, and what the card over it says. */
  function drawn(entry: UserFurnitureEntry, copy: Record<string, unknown> = {}) {
    scene = new THREE.Group()
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 0.56), new THREE.MeshStandardMaterial())
    body.name = 'body'
    scene.add(body)
    bars.length = 0
    useRoomStore.setState({
      furniture: [{ id: 'f1', furniture_id: 'own', name: 'Shkaf', x: 0, y: 0, rotation: 0, ...copy }], userFurniture: [entry], catalogFurniture: [], emptyMade: [],
      roomType: null, viewStage: 'full', ceilingHeight: 2400,
    } as never)
    const size = (ui: ReactNode) => {
      const root = createRoot(document.createElement('canvas'))
      root.configure({ gl: renderer, frameloop: 'never', size: { width: 800, height: 600, top: 0, left: 0 } })
      let store: ReturnType<typeof root.render>
      act(() => { store = root.render(ui) })
      const box = new THREE.Box3()
      const all = store!.getState().scene
      all.updateMatrixWorld(true)
      all.traverse((o) => { if (o.name === 'body') box.expandByObject(o) })
      act(() => root.unmount())
      return box.isEmpty() ? null : box.max.y - box.min.y
    }
    const live = size(<DraggableFurnitureModels controlsRef={{ current: null }} roomW={6000} roomD={6000} toolMode="scale" selectedId="f1"
      onSelectItem={() => {}} onDelete={() => {}} selectedPart={null} onSelectPart={() => {}} />)
    const { container, unmount } = render(<>{bars.map((b, i) => <div key={i}>{b}</div>)}</>)
    const said = container.textContent, resizes = container.querySelectorAll(`[title="${i18n.t('studio.furn.resize')}"]`).length
    unmount()
    return { live, still: size(<FurnitureModels />), said, resizes }
  }
  const SIZE = { sizeM: { w: 1.8, d: 0.56, h: 2.6 } }

  it('is drawn as big as it was made, an import brought under the ceiling', () => {
    const own26 = drawn(own(SIZE)), made26 = drawn(own({ ...SIZE, mebelPart: 'floor' }), { scaleOverride: 1.5 })
    expect([own26.live, own26.still].map((h) => h?.toFixed(2))).toEqual(['2.38', '2.38'])
    expect([made26.live, made26.still].map((h) => h?.toFixed(2))).toEqual(['2.60', '2.60'])
  })
  it('has no handle to size it', () => {
    expect([drawn(own(SIZE)).resizes > 0, drawn(own({ ...SIZE, mebelPart: 'floor' })).resizes]).toEqual([true, 0])
  })
  it('is called and priced on its card as it is on the shelf now', () => {
    const entry = { ...SIZE, name: 'Zal javoni', priceUzs: 7_654_321 }
    expect(drawn(own({ ...entry, mebelPart: 'floor' }), { unitPriceUzs: 1_000_000 }).said).toMatch(/Zal javoni.*7\D?654\D?321/)
    expect(drawn(own(entry), { unitPriceUzs: 1_000_000 }).said).toMatch(/Shkaf.*1\D?000\D?000/)
  })
})
