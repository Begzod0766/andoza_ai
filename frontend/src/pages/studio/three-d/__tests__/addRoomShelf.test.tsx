/**
 * Adding a room clears the one on screen, not the user's own models: they are of no one room.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Room } from '@/lib/api'
import type { WallAnchor } from '@/lib/newRoomFromWall'

const api = vi.hoisted(() => ({ createRoom: vi.fn(), getRooms: vi.fn(), updateRoom: vi.fn() }))
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), ...api }))

import { useAddRoomNavigation } from '../useAddRoomNavigation'
import { useRoomStore, type UserFurnitureEntry } from '@/store/roomStore'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'

const ROOM = { id: 'r1', apartment_id: 'apt1', name: 'Xona', state: {} } as unknown as Room
const EAST: WallAnchor = { wallId: 'B', midXM: 2, midZM: 0, outX: 1, outZ: 0, side: 'right' } as WallAnchor
const DIMS = { widthMm: 3000, depthMm: 3000, heightMm: 2700, wallThicknessMm: 100 }
const SOFA: UserFurnitureEntry = {
  id: 'u1', name: 'Divanim', emoji: '📦', blobId: 'u1', modelPath: 'blob:u1', serverId: 'u1',
  scale: 1, sizeM: { w: 2, d: 0.9, h: 0.8 }, hasTextures: true,
}

function setup() {
  const navigate = vi.fn()
  const { result } = renderHook(
    () => useAddRoomNavigation({
      room: ROOM, onSave: async () => {}, resetRoom: useRoomStore.getState().resetRoom, navigate, W: 4, D: 3,
    }),
    { wrapper: FeedbackProvider },
  )
  return { result, navigate }
}

beforeEach(() => {
  vi.clearAllMocks()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ layoutPos: { x: 0, z: 0 }, roomId: 'r1', userFurniture: [SOFA], emptyMade: ['m1'], shelfOwner: 'u1' })
  api.getRooms.mockResolvedValue([])
  api.updateRoom.mockResolvedValue({})
  api.createRoom.mockResolvedValue({ id: 'new-room' })
})

/** The shelf whole: the models, which made pieces are empty, and whose it is. */
const shelfIsKept = () => expect(useRoomStore.getState()).toMatchObject({ userFurniture: [SOFA], emptyMade: ['m1'], shelfOwner: 'u1' })

describe("the user's own models when a room is added", () => {
  it('stay on the shelf when it is added through a wall', async () => {
    const { result, navigate } = setup()
    await act(async () => { await result.current.createRoomThroughWall(EAST, DIMS) })
    expect(navigate).toHaveBeenCalledWith('/studio/new-room/ichkarida')
    expect(useRoomStore.getState().roomId).toBeNull()
    shelfIsKept()
  })

  it('stay on the shelf when it is added in the wizard', async () => {
    const { result, navigate } = setup()
    await act(async () => { await result.current.handleAddRoom('right') })
    expect(navigate).toHaveBeenCalledWith(expect.stringContaining('/wizard?'))
    expect(useRoomStore.getState().roomId).toBeNull()
    shelfIsKept()
  })
})
