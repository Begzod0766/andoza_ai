/**
 * A piece made on /mebel whose project is empty now is nowhere in the room: no floor taken, no warning, in no
 * list, not selected. The room keeps it, so what it shows again stands where it stood, in its colours.
 */
import { useState } from 'react'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/components/ui/Toast', async (orig) => ({ ...(await orig<object>()), showToast: vi.fn() }))

import { useRoomStore, type PlacedFurniture, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'
import { useShownFurniture } from '@/hooks/useShownFurniture'
import { useDropHiddenSelection } from '@/pages/studio/three-d/useDropHiddenSelection'
import { RenderProducts } from '@/components/studio/RenderProducts'
import { queryClient } from '@/lib/queryClient'
import { siblingLoad } from '@/pages/studio/three-d/studioQuality'
import { promptSceneFromStore } from '@/lib/renderPrompt'
import { siblingRoomView } from '@/lib/siblingRoomView'
import { MebelPlanView } from '../MebelPlanView'
import { FurnitureActions } from '../FurnitureActions'
import { RoomItemPicker } from '../RoomItemPicker'
import { nudgeFurniture, turnFurnitureQuarter } from '../furnitureNudge'
import { addFromCorner, hangOnWall, placeOnFloor, uploadPick } from '../placeAt'
import { placedFurnitureBoxes } from '../nextFurnitureSpot'
import { plannerSession } from '../plannerSession'
import { roomFitWarnings } from '../fixtureClearance'
import { wallItemClashes } from '../wallItemClashes'

const geometry = { walls: [4000, 3000, 4000, 3000].map((length, i) => ({ id: 'ABCD'[i], length, elements: [] })) } as unknown as RoomGeometry
const entry = (id: string, over: Partial<UserFurnitureEntry>) =>
  ({ id, serverId: id, name: id, emoji: '', blobId: id, modelPath: 'blob:x', scale: 1, sizeM: { w: 1.8, d: 0.56, h: 0.72 }, ...over }) as UserFurnitureEntry
const ROW = entry('row', { mebelPart: 'floor', version: 1, category: 'shkaf' })
const SOFA = entry('divan', { sizeM: { w: 1.8, d: 0.9, h: 0.8 } })
const LAMP = entry('lamp', { sizeM: { w: 0.2, d: 0.2, h: 0.4 } })

const row: PlacedFurniture = { id: 'r', furniture_id: 'row', name: 'row', x: 0, y: -1200, rotation: 0, colorOverrides: { '*': '#123456' } }
const lamp: PlacedFurniture = { id: 'l', furniture_id: 'lamp', name: 'lamp', x: 0, y: -1200, rotation: 0, elevationMm: 720, tabletop: { id: 'r', x: 1200, y: 800, rotation: 0 } }

const st = () => useRoomStore.getState()
/** What the list says after its project was emptied, and after it was filled again (hooks/useRestoreUserModels). */
const empty = () => st().setShelf({ userFurniture: st().userFurniture.filter((e) => e.id !== 'row'), emptyMade: ['row'], shelfOwner: 'u' })
const fill = () => st().setShelf({ userFurniture: [...st().userFurniture, ROW], emptyMade: [], shelfOwner: 'u' })

beforeEach(() => {
  cleanup()
  st().resetRoom()
  useRoomStore.setState({
    geometry, ceilingHeight: 2700, roomType: 'mehmonxona', furniture: [row], userFurniture: [ROW, SOFA, LAMP], emptyMade: [], shelfOwner: 'u',
    catalogFurniture: [], washers: [], towelRails: [], lights: [], electricals: [],
  } as never)
})

describe('an empty made piece', () => {
  it('takes no floor: a sofa goes where it stood', () => {
    const sofaAt = () => {
      useRoomStore.setState({ furniture: [row] })
      placeOnFloor(uploadPick(SOFA), { x: 0, z: -1.05 })
      const sofa = st().furniture.find((f) => f.furniture_id === 'divan')
      return sofa && [Math.round(sofa.x), Math.round(sofa.y)]
    }
    expect(sofaAt()).not.toEqual([0, -1050])
    empty()
    expect(sofaAt()).toEqual([0, -1050])
  })

  it('warns of nothing: not of the wall it crossed, nor of the washer it stood in', () => {
    useRoomStore.setState({ furniture: [{ ...row, y: -1400 }], washers: [{ id: 'w', wallId: 'A', positionMm: 2000 }] as never })
    const said = () => [...roomFitWarnings(st()).map((w) => w.kind), ...Object.entries(wallItemClashes(st())).flat(2)]
    expect(said()).toEqual(['outside', 'w', 'row'])
    empty()
    expect(said()).toEqual([])
  })

  it('is no obstacle to what is moved or turned, and no item of the planner', () => {
    const sofa = { id: 's', furniture_id: 'divan', name: 'divan', x: 0, y: -450, rotation: 0 }
    useRoomStore.setState({ furniture: [row, sofa] })
    expect(nudgeFurniture('s', 0, -100)).toBe(false)
    expect(plannerSession(st()).input.items.map((i) => i.id)).toEqual(['piece-r', 'piece-s'])
    empty()
    expect(nudgeFurniture('s', 0, -100)).toBe(true)
    expect(plannerSession(st()).input.items.map((i) => i.id)).toEqual(['piece-s'])
  })

  it('cannot be moved, turned or removed itself', () => {
    empty()
    expect([nudgeFurniture('r', 100, 100), turnFurnitureQuarter('r')]).toEqual([false, false])
    const { container } = render(<FurnitureActions id="r" close={() => {}} />)
    expect(container).toBeEmptyDOMElement()
    expect(st().furniture).toEqual([row])
  })

  it('is in no list, no prompt and not in the room seen through a door', () => {
    const named = () => {
      const view = render(<RoomItemPicker pick={() => {}} />)
      fireEvent.click(screen.getByRole('button'))
      const n = screen.queryAllByText(/row$/).length
      view.unmount()
      return n
    }
    const other = { id: 'o', name: 'Zal', geometry: { walls: [4, 3, 4, 3].map((length, i) => ({ id: 'ABCD'[i], length, elements: [] })) }, state: { furniture: [row, lamp] } } as never
    const through = () => siblingRoomView(other, 0, 0, st().emptyMade)!.furniture.map((f) => f.id)
    const cost = () => siblingLoad([other], [{ id: 'o', offsetXM: 0, offsetZM: 0 }] as never, 'o', st().emptyMade)
    useRoomStore.setState({ furniture: [row, lamp] })
    expect([named(), promptSceneFromStore(st(), {}).furniture.length, through(), cost()]).toEqual([1, 2, ['r', 'l'], 2])
    empty()
    expect([named(), promptSceneFromStore(st(), {}).furniture.length, through(), cost()]).toEqual([0, 1, ['l'], 1])
  })

  it('what stood on it stands on the floor, and moves as what stands there does', () => {
    useRoomStore.setState({ furniture: [row, lamp] })
    empty()
    expect(placedFurnitureBoxes()).toMatchObject([{ id: 'l', x: 1200, y: 800 }])
    expect(placedFurnitureBoxes()[0].hung).toBeFalsy()
    expect(nudgeFurniture('l', 50, 0)).toBe(true)
    expect(st().furniture[1]).toMatchObject({ x: 1250, y: 800 })
    expect(st().furniture[1].tabletop).toBeUndefined()
  })

  it('rejects a cached menu pick after the model is replaced or taken off the shelf', () => {
    const pick = uploadPick(ROW)
    useRoomStore.setState({ userFurniture: [{ ...ROW, version: 2, blobId: 'row:v2' }] })
    expect(placeOnFloor(pick, { x: 0, z: 0 })).toBeNull()
    expect(hangOnWall(pick, 'A', null)).toBeNull()
    empty()
    expect(addFromCorner(pick, null)).toBeNull()
    expect(st().furniture).toEqual([row])
  })

  it('uses the current name and price in the render card, including removal of a price', () => {
    useRoomStore.setState({ furniture: [{ ...row, name: 'Old', unitPriceUzs: 310000 }] })
    const { container } = render(<QueryClientProvider client={queryClient}><RenderProducts pins={[]} selected="r" pick={() => {}} edited={() => {}} /></QueryClientProvider>)
    act(() => useRoomStore.setState({ userFurniture: [{ ...ROW, name: 'Yangi', priceUzs: 2600000 }] }))
    expect(screen.getByText('Yangi')).toBeInTheDocument()
    expect(container).toHaveTextContent((2600000).toLocaleString())
    act(() => useRoomStore.setState({ userFurniture: [ROW] }))
    expect(container).not.toHaveTextContent((310000).toLocaleString())
    expect(container).not.toHaveTextContent((2600000).toLocaleString())
  })

  it('does not reselect the same piece when it returns in the 2D plan', () => {
    // The plan can already select the footprint while the GLB is in flight.
    const show = () => st().setShelf({ userFurniture: [{ ...ROW, modelPath: '' }], emptyMade: [], shelfOwner: 'u' })
    show()
    render(<MebelPlanView />)
    const button = (pressed: boolean) => screen.queryByRole('button', { name: /row/, pressed })
    fireEvent.click(button(false)!)
    expect(button(true)).toBeInTheDocument()
    act(empty)
    expect(button(true)).toBeNull()
    act(show)
    expect(button(false)).toBeInTheDocument()
  })

  it('is let go of when it was selected, and Delete has nothing to remove', () => {
    const { result, unmount } = renderHook(() => {
      const [id, setId] = useState<string | null>('r')
      useDropHiddenSelection(id, setId)
      return id
    })
    expect(result.current).toBe('r')
    act(empty)
    expect(result.current).toBeNull()
    act(fill) // and is not back selected
    expect(result.current).toBeNull()
    unmount()
  })

  it('back with something to show: where it stood, in its colour, and what stood on it is on it', () => {
    useRoomStore.setState({ furniture: [row, lamp] })
    const { result, unmount } = renderHook(() => useShownFurniture())
    const before = result.current
    act(empty)
    expect(result.current.map((f) => f.id)).toEqual(['l'])
    expect(st().furniture).toBe(before) // the room has it all along
    act(fill)
    expect(result.current).toBe(before)
    expect(result.current[0]).toMatchObject({ x: 0, y: -1200, colorOverrides: { '*': '#123456' } })
    unmount()
  })
})

describe('what stood on a made piece that is empty now', () => {
  const shop = (id: string, cm: number) => ({ id, name_uz: `Guldon ${id}`, category: 'dekor', placement: 'pol', footprint_w: cm, footprint_d: cm, height_cm: 40, glb_url: 'x', price_uzs: 1000 })

  it('is swapped for another product where it is shown, not where the piece stood', () => {
    useRoomStore.setState({ furniture: [row, { ...lamp, furniture_id: 'v30' }], catalogFurniture: [shop('v30', 30), shop('v20', 20)] } as never)
    empty()
    render(<QueryClientProvider client={queryClient}><RenderProducts pins={[]} selected="l" pick={() => {}} edited={() => {}} /></QueryClientProvider>)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'v20' } })
    fireEvent.click(screen.getAllByRole('button').at(-1)!)
    expect(st().furniture[1]).toMatchObject({ furniture_id: 'v20', x: 1200, y: 800 })
  })

  it('put on another table and taken off it, is back on the floor where it was shown', () => {
    useRoomStore.setState({ furniture: [row, lamp, { id: 't', furniture_id: 'divan', x: -1000, y: 0, rotation: 0 }] })
    empty()
    st().setTabletop('l', { id: 't', heightMm: 750 })
    expect(st().furniture[1]).toMatchObject({ x: -1000, y: 0, elevationMm: 750 })
    st().setTabletop('l', null)
    expect(st().furniture[1]).toMatchObject({ x: 1200, y: 800 })
  })

  it('stays linked to it in a layout that leaves it where it is shown, and not in one that moves it', () => {
    useRoomStore.setState({ furniture: [row, lamp, { id: 's', furniture_id: 'divan', name: 'divan', x: 0, y: 900, rotation: Math.PI }] })
    empty()
    const s = plannerSession(st())
    const layout = (dx: number, turn = 0) => s.project({
      placements: s.input.items.map((i) => ({ ...i, rect: { ...i.rect, ...(i.id === 'piece-l' ? { x: i.rect.x + dx, rotation: i.rect.rotation + turn } : { x: i.rect.x + 0.3 }) } })),
    } as never, new Set()).furniture
    expect(s.input.items.map((i) => i.id)).toEqual(['piece-l', 'piece-s'])
    expect(layout(0).slice(0, 2)).toEqual([row, lamp])
    expect(layout(0)[2].x).toBeCloseTo(300)
    expect(layout(0.2)[1]).toMatchObject({ x: 1400, y: 800 })
    expect([layout(0.2)[1].tabletop, layout(0, Math.PI / 2)[1].tabletop]).toEqual([undefined, undefined])
    expect(layout(0, 2 * Math.PI)[1]).toEqual(lamp)
  })
})
