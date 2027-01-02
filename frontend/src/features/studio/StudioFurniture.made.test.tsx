/**
 * A piece made on /mebel in the 3D view: it is its project's, so no part is taken off it.
 *
 * Same harness as StudioFurniture.yaw.test.tsx: a real react-three-fiber root driven directly, with a stub
 * renderer. What floats over a model (drei's Html) is caught and rendered as the DOM it is.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import * as THREE from 'three'
import { createRoot, extend } from '@react-three/fiber'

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

import { partKeyFor } from '@/lib/modelParts'
import { useRoomStore, type UserFurnitureEntry } from '@/store/roomStore'
import { DraggableFurnitureModels } from './StudioFurniture'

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
