/** A piece made on /mebel in the 2D plan: its size is not for the plan to change, and it is drawn at that size. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import * as THREE from 'three'

vi.mock('@react-three/drei', () => {
  const scene = new THREE.Group()
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.72, 0.56), new THREE.MeshStandardMaterial()))
  return { useGLTF: Object.assign(() => ({ scene }), { preload: () => {}, clear: () => {} }) }
})

import i18n from '@/i18n'
import { useRoomStore, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'
import { MebelPlanView } from './MebelPlanView'

const geometry = { walls: [4000, 3000, 4000, 3000].map((length, i) => ({ id: 'ABCD'[i], length, elements: [] })) } as unknown as RoomGeometry
const entry = (over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry => ({
  id: 'own', serverId: 'own', name: 'Javon', emoji: '', blobId: 'own', modelPath: 'blob:x', scale: 1, hasTextures: false, sizeM: { w: 1.8, d: 0.56, h: 0.72 }, ...over,
})
const MADE = { mebelPart: 'floor' as const, version: 1 }
const shelf = (userFurniture: UserFurnitureEntry[], emptyMade: string[] = []) =>
  act(() => useRoomStore.getState().setShelf({ userFurniture, emptyMade, shelfOwner: 'u' }))

beforeEach(() => {
  cleanup()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({
    geometry, ceilingHeight: 2700, catalogFurniture: [], emptyMade: [], userFurniture: [],
    furniture: [{ id: 'f', furniture_id: 'own', name: 'Javon', x: 0, y: 0, rotation: 0, scaleOverride: 1.5 }],
  } as never)
})
/** Its row beside the plan; the plan has a button over the piece too, of the same name. */
const inList = () => screen.queryAllByRole('button', { name: /^Javon/ }).find((b) => b.tagName === 'BUTTON')
const sizeBox = () => screen.queryByLabelText(i18n.t('studio.mplan.size_pct'))
/** The far right of what is drawn, mm from the middle of the piece. */
const halfWidth = (container: HTMLElement) =>
  Math.max(...[...container.querySelectorAll('path')].flatMap((p) => [...p.getAttribute('d')!.matchAll(/[ML](-?[\d.]+),/g)].map((m) => Number(m[1]))))

describe('a made piece in the plan', () => {
  it('has no size to type, an import has', () => {
    shelf([entry()])
    const first = render(<MebelPlanView />)
    fireEvent.click(inList()!)
    expect(sizeBox()).toBeTruthy()
    first.unmount()
    shelf([entry(MADE)])
    render(<MebelPlanView />)
    fireEvent.click(inList()!)
    expect(screen.getByText(i18n.t('studio.mplan.rotate'))).toBeTruthy()
    expect(sizeBox()).toBeNull()
  })
  it('is drawn as it was made, whatever size was saved on it', () => {
    shelf([entry()])
    const first = render(<MebelPlanView />)
    expect(Math.abs(halfWidth(first.container) - 1350)).toBeLessThan(10) // the trace is a little wide of it
    first.unmount()
    shelf([entry(MADE)])
    expect(Math.abs(halfWidth(render(<MebelPlanView />).container) - 900)).toBeLessThan(10)
  })
})
