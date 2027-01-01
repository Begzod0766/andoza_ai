/**
 * The shelf of the user's own models is theirs, not a room's: reading a room must not empty it.
 * Leaving the account (resetRoom) and a shared room, seen with nobody's own models, still do.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
    useRoomStore.setState({ emptyMade: ['m1'], shelfOwner: 'person-1' })
    useRoomStore.getState().resetRoom()
    expect(useRoomStore.getState()).toMatchObject({ userFurniture: [], emptyMade: [], shelfOwner: null })
  })

  it('are not in a shared room, and are back after it', () => {
    const leave = enterSharedRoom({ name: 'Ulashilgan', state: {} } as unknown as PublicRoom, [])
    expect(shelf()).toEqual([])
    leave()
    expect(shelf()).toEqual([SOFA])
  })
})

describe('setShelf', () => {
  const next = () => ({ userFurniture: [SOFA], emptyMade: ['m1'], shelfOwner: 'person-1' })

  it('sets the three at once, and is neither an edit of the room nor an undo step', () => {
    const furniture = [{ id: 'f1', furniture_id: 'm1', x: 0, y: 0, rotation: 0 }]
    useRoomStore.setState({ furniture, isDirty: false })
    useRoomStore.temporal.getState().clear()
    const seen: unknown[] = []
    const stop = useRoomStore.subscribe((s) => seen.push([s.userFurniture, s.emptyMade, s.shelfOwner]))
    useRoomStore.getState().setShelf(next())
    stop()
    expect(seen).toEqual([[[SOFA], ['m1'], 'person-1']])
    expect(useRoomStore.getState().furniture).toBe(furniture)
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(useRoomStore.temporal.getState().pastStates).toEqual([])
  })

  it('tells nobody when nothing differs, the storage included', () => {
    useRoomStore.getState().setShelf(next())
    const before = useRoomStore.getState()
    const { storage } = useRoomStore.persist.getOptions()
    const setItem = vi.fn()
    useRoomStore.persist.setOptions({ storage: { ...storage!, setItem } })
    useRoomStore.getState().setShelf(next())
    useRoomStore.persist.setOptions({ storage })
    expect(useRoomStore.getState()).toBe(before)
    expect(setItem).not.toHaveBeenCalled() // persist writes after every set(), changed or not
  })
})

describe('what this tab keeps on the device', () => {
  const KEY = 'andoza-ai-room-draft'

  it('is written once: another tab may have written since', () => {
    useRoomStore.getState().setName('Zal')
    localStorage.setItem(KEY, 'of another tab')
    useRoomStore.getState().setSunHour(9) // not among what is kept
    expect(localStorage.getItem(KEY)).toBe('of another tab')
    useRoomStore.getState().setName('Oshxona')
    expect(JSON.parse(localStorage.getItem(KEY)!).state.name).toBe('Oshxona')
  })

  it('and again when it is no longer there', () => {
    useRoomStore.getState().setName('Zal')
    localStorage.clear()
    useRoomStore.getState().setSunHour(9)
    expect(JSON.parse(localStorage.getItem(KEY)!).state.name).toBe('Zal')
  })

  it('a write the device refused is tried again', () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    useRoomStore.getState().setName('Zal')
    full.mockRestore()
    localStorage.setItem(KEY, 'older')
    useRoomStore.getState().setSunHour(9)
    expect(JSON.parse(localStorage.getItem(KEY)!).state.name).toBe('Zal')
  })
})
