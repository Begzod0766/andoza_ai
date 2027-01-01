/**
 * The shelf of the user's own models is theirs, not a room's: reading a room must not empty it.
 * Leaving the account (resetRoom) and a shared room, seen with nobody's own models, still do.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { PublicRoom } from '@/lib/api'
import { enterSharedRoom } from '@/pages/share/sharedRoomSession'
import { useRoomStore, type UserFurnitureEntry } from '../roomStore'

const SOFA: UserFurnitureEntry = {
  id: 'u1', name: 'Divanim', emoji: '📦', blobId: 'u1', modelPath: 'blob:u1', serverId: 'u1',
  remoteUrl: 'https://x/u1.glb', scale: 1, sizeM: { w: 2, d: 0.9, h: 0.8 }, hasTextures: true,
}
const shelf = () => useRoomStore.getState().userFurniture

beforeEach(() => {
  window.localStorage.clear()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ userFurniture: [SOFA] })
})

describe("the user's own models", () => {
  it('stay on the shelf when a room is read', () => {
    useRoomStore.getState().loadDraftState({ name: 'X' })
    expect(useRoomStore.getState().name).toBe('X')
    expect(shelf()).toEqual([SOFA])
  })

  it('are replaced by a shelf that is given', () => {
    useRoomStore.getState().loadDraftState({ userFurniture: [] })
    expect(shelf()).toEqual([])
  })

  it('go with the room when it is reset, as a sign-out does', () => {
    useRoomStore.getState().resetRoom()
    expect(shelf()).toEqual([])
  })

  it('are not in a shared room, and are back after it', () => {
    const leave = enterSharedRoom({ name: 'Ulashilgan', state: {} } as unknown as PublicRoom, [])
    expect(shelf()).toEqual([])
    leave()
    expect(shelf()).toEqual([SOFA])
  })
})
