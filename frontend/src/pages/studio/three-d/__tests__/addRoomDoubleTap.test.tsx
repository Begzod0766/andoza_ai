/**
 * Tapping "add room" twice in quick succession must add one room, not two.
 *
 * The guard used to be React state (`addingRoom`), which only changes on the
 * next render; a second tap landing before that render passed the guard too,
 * and the flat got two rooms in the same spot.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Room } from '@/lib/api'
import type { WallAnchor } from '@/lib/newRoomFromWall'

const api = vi.hoisted(() => ({
  createRoom: vi.fn(),
  getRooms: vi.fn(),
  updateRoom: vi.fn(),
}))
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), ...api }))

import { useAddRoomNavigation } from '../useAddRoomNavigation'
import { useRoomStore } from '@/store/roomStore'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'

const ROOM = { id: 'r1', apartment_id: 'apt1', name: 'Xona', state: {} } as unknown as Room
const EAST: WallAnchor = { wallId: 'B', midXM: 2, midZM: 0, outX: 1, outZ: 0, side: 'right' } as WallAnchor
const DIMS = { widthMm: 3000, depthMm: 3000, heightMm: 2700, wallThicknessMm: 100 }

function setup() {
  const navigate = vi.fn()
  const onSave = vi.fn(async () => {})
  const { result } = renderHook(
    () => useAddRoomNavigation({ room: ROOM, onSave, resetRoom: () => {}, navigate, W: 4, D: 3 }),
    { wrapper: FeedbackProvider },
  )
  return { result, navigate }
}

beforeEach(() => {
  vi.clearAllMocks()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ layoutPos: { x: 0, z: 0 } })
  api.getRooms.mockResolvedValue([])
  api.updateRoom.mockResolvedValue({})
  api.createRoom.mockImplementation(async () => {
    await new Promise((r) => setTimeout(r, 20))
    return { id: 'new-room' }
  })
})

describe('adding a room through a wall', () => {
  it('creates one room when the button is tapped twice before the first finishes', async () => {
    const { result, navigate } = setup()
    await act(async () => {
      await Promise.all([
        result.current.createRoomThroughWall(EAST, DIMS),
        result.current.createRoomThroughWall(EAST, DIMS),
      ])
    })
    expect(api.createRoom).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('can add another room once the first has finished', async () => {
    const { result } = setup()
    await act(async () => { await result.current.createRoomThroughWall(EAST, DIMS) })
    await act(async () => { await result.current.createRoomThroughWall(EAST, DIMS) })
    expect(api.createRoom).toHaveBeenCalledTimes(2)
  })
})

describe('a door in the wall the new room is added behind', () => {
  // The user's flat d6b6bb15: the new room got a copy of the door, the
  // original was then moved, and the partition showed one door's leaf beside
  // the other door's hole. The doorway is the owner's alone; the new room's
  // hole is cut from it when the flat is drawn.
  it('is not copied into the new room', async () => {
    const g = useRoomStore.getState().geometry
    useRoomStore.setState({
      geometry: {
        ...g,
        walls: g.walls.map((w) => w.id === 'B'
          ? { ...w, elements: [{ id: 'd1', type: 'eshik', width: 900, height: 2100, position: 1000, sill_height: 0 }] }
          : w),
      },
    })
    const { result } = setup()
    await act(async () => { await result.current.createRoomThroughWall(EAST, DIMS) })
    const geometry = api.createRoom.mock.calls[0][1].geometry
    expect(geometry.walls.flatMap((w: { elements: unknown[] }) => w.elements)).toEqual([])
  })
})

describe('a wall with no door in it (QA J3)', () => {
  it('gives the new room a door of its own in the wall it shares, so it is not sealed off', async () => {
    const { result } = setup()
    await act(async () => { await result.current.createRoomThroughWall(EAST, DIMS) })
    const geometry = api.createRoom.mock.calls[0][1].geometry
    const withOpenings = geometry.walls.filter((w: { elements: unknown[] }) => w.elements.length > 0)
    expect(withOpenings).toHaveLength(1)
    expect(withOpenings[0].id).toBe('D') // added east → its west wall faces back
    expect(withOpenings[0].elements[0]).toMatchObject({ type: 'eshik', position: 0.5 })
  })
})

describe('a room added through a wall of a room drawn at an angle', () => {
  // Tester, 2026-12-03 (iPhone): «Mening xonam» was drawn on the phone at an
  // angle — saved with its real vertices — and the new «Xona» landed across
  // it, walls crossing. It was hung off the slanted wall's midpoint, so the
  // wall's far end stood inside it.
  it('lands clear of it, and with no door into the gap between them', async () => {
    const t = (35 * Math.PI) / 180
    const c = Math.cos(t), s = Math.sin(t)
    const vertices = ([[0, 0], [4000, 0], [4000, 3500], [0, 3500]] as [number, number][])
      .map(([x, z]) => [x * c - z * s, x * s + z * c] as [number, number])
    const geometry = {
      ...useRoomStore.getState().geometry,
      vertices,
      walls: vertices.map((_, i) => ({
        id: String(i),
        length: Math.hypot(vertices[(i + 1) % 4][0] - vertices[i][0], vertices[(i + 1) % 4][1] - vertices[i][1]),
        elements: [],
      })),
    }
    useRoomStore.setState({ geometry })
    const { wallAnchorOf } = await import('@/lib/newRoomFromWall')
    const { flatOutlineOf, overlappingRooms } = await import('@/lib/flatBoxes')
    const wall = wallAnchorOf(geometry, '0')!
    const { result } = setup()
    await act(async () => { await result.current.createRoomThroughWall(wall, { ...DIMS, wallThicknessMm: 200 }) })

    const pos = api.updateRoom.mock.calls[0][1].state.layoutPos as { x: number; z: number }
    const created = api.createRoom.mock.calls[0][1].geometry as { walls: { id: string; length: number; elements: unknown[] }[] }
    const fresh = { walls: created.walls.map((w) => ({ ...w, length: w.length * 1000 })) }
    expect(overlappingRooms([
      flatOutlineOf('old', geometry, 0, 0),
      flatOutlineOf('new', fresh as never, pos.x, pos.z),
    ])).toEqual([])
    expect(created.walls.every((w) => w.elements.length === 0)).toBe(true)
  })
})
