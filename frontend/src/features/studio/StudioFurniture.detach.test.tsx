/**
 * A part taken off a model is kept on this device only. It is marked as one when it is made: known by its name
 * alone, it was taken for the user's own model of the same name, and removing the part deleted that model.
 *
 * Same harness as StudioFurniture.touch.test.tsx: a real react-three-fiber root with a stub renderer.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import * as THREE from 'three'
import { createRoot, extend } from '@react-three/fiber'

/** The HTML shown over the model, as last drawn. */
const shown = vi.hoisted(() => ({ bar: null as ReactNode }))
const chair = vi.hoisted(() => ({ scene: null as unknown }))

vi.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(() => ({ scene: chair.scene }), { preload: () => {} }),
  Html: ({ children }: { children: ReactNode }) => { shown.bar = children; return null },
}))
vi.mock('@/lib/modelDb', () => ({
  getModelFromDb: vi.fn(async () => null), saveModelToDb: vi.fn(async () => {}), deleteModelFromDb: vi.fn(async () => {}),
  arrayBufferToBlobUrl: () => 'blob:part',
}))
vi.mock('@/lib/modelParts', async (orig) => ({
  ...(await orig<object>()),
  exportPartToGlb: vi.fn(async () => ({ buffer: new ArrayBuffer(8), sizeM: { w: 0.12, d: 0.1, h: 0.4 }, worldCenter: { x: 1, z: 2 } })),
}))

import { isPart } from '@/lib/userShelf'
import { useRoomStore } from '@/store/roomStore'
import { DraggableFurnitureModels } from './StudioFurniture'

extend(THREE)

const stubRenderer = (canvas: HTMLCanvasElement) => ({
  domElement: canvas,
  render: () => {}, setSize: () => {}, setPixelRatio: () => {}, setClearColor: () => {},
  setAnimationLoop: () => {}, getContext: () => null, dispose: () => {},
  outputColorSpace: '', toneMapping: 0,
  shadowMap: { enabled: false, type: 0, needsUpdate: false },
  info: { autoReset: true, reset: () => {}, render: { frame: 0 } },
  capabilities: { isWebGL2: true },
}) as unknown as THREE.WebGLRenderer

beforeEach(() => {
  const scene = new THREE.Group()
  for (const [name, x] of [['Stul', 0], ['oyoq', 1]] as const) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())
    mesh.name = name
    mesh.position.x = x
    scene.add(mesh)
  }
  chair.scene = scene
  useRoomStore.setState({
    furniture: [{ id: 'f1', furniture_id: 'shop-chair', x: 0, y: 0, rotation: 0 }],
    userFurniture: [],
    catalogFurniture: [{ id: 'shop-chair', name_uz: 'Kreslo', glb_url: '/fake-chair.glb', footprint_w: 100, footprint_d: 100, price_uzs: 1 }] as never,
  })
})

describe('a part taken off a model', () => {
  it('goes on the shelf marked as one', async () => {
    const canvas = document.createElement('canvas')
    document.body.appendChild(canvas)
    const root = createRoot(canvas)
    root.configure({ gl: stubRenderer, frameloop: 'never', size: { width: 800, height: 600, top: 0, left: 0 } })
    act(() => {
      root.render(
        <DraggableFurnitureModels
          controlsRef={{ current: { enabled: true } as never }} roomW={6000} roomD={6000} toolMode="part"
          selectedId={null} onSelectItem={() => {}} onDelete={() => {}}
          selectedPart={{ itemId: 'f1', partKey: '0' } as never} onSelectPart={() => {}}
        />)
    })
    render(<>{shown.bar}</>)
    fireEvent.click(screen.getByText('Ajratish'))
    await waitFor(() => expect(useRoomStore.getState().userFurniture).toHaveLength(1))
    const [part] = useRoomStore.getState().userFurniture
    expect(part).toMatchObject({ name: 'Stul', part: true, sizeM: { w: 0.12, d: 0.1, h: 0.4 } })
    expect(part.serverId).toBeUndefined()
    expect(isPart(part)).toBe(true)
    act(() => { root.unmount() })
  })
})
