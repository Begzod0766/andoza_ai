import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getRoom, RoomChangedError, updateRoom, type Room } from '@/lib/api'
import { sentOf } from '@/lib/roomDraft'
import { saveRoomDesign } from '../saveRoomDesign'

vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: vi.fn(),
  updateRoom: vi.fn(),
}))

const original = { id: 'one', updated_at: 'v1', name: 'Room', state: { width: 3 } } as Room
const patch = { name: 'Room', state: { width: 3.2 } }

describe('versioned Studio saves', () => {
  beforeEach(() => vi.resetAllMocks())

  it('does not overwrite another window, even when the server has a newer timestamp', async () => {
    vi.mocked(updateRoom).mockRejectedValueOnce(new RoomChangedError())
    vi.mocked(getRoom).mockResolvedValueOnce({ ...original, updated_at: 'v2', state: { width: 4 } })
    await expect(saveRoomDesign(original, patch)).rejects.toBeInstanceOf(RoomChangedError)
    expect(updateRoom).toHaveBeenCalledTimes(1)
    expect(updateRoom).toHaveBeenCalledWith('one', { ...patch, expected_updated_at: 'v1' })
  })

  it('can save after a thumbnail-only change, checking the newer version too', async () => {
    const latest = { ...original, updated_at: 'v2', thumbnail_url: '/thumb.jpg' }
    vi.mocked(updateRoom).mockRejectedValueOnce(new RoomChangedError()).mockResolvedValueOnce({ ...latest, ...patch })
    vi.mocked(getRoom).mockResolvedValueOnce(latest)
    await saveRoomDesign(original, patch)
    expect(updateRoom).toHaveBeenLastCalledWith('one', { ...patch, expected_updated_at: 'v2' }, expect.anything())
  })

  it.each([['with the copy they were made on', original], ['without it', { id: 'one', updated_at: 'v1' }]])('goes over an earlier save of these edits, its answer lost (%s), and over nothing else', async (_, base) => {
    const latest = { ...original, updated_at: 'v2', state: { width: 3.1 } }
    const theirs = { ...latest, state: { width: 3.1, furniture: [1] } }
    const sent = [sentOf({ name: 'Room', state: { width: 3.05 } }), sentOf(latest), sentOf(patch)]
    vi.mocked(updateRoom).mockRejectedValueOnce(new RoomChangedError()).mockResolvedValueOnce({ ...latest, ...patch })
    vi.mocked(getRoom).mockResolvedValueOnce(latest)
    await saveRoomDesign(base, patch, false, sent)
    expect(updateRoom).toHaveBeenLastCalledWith('one', { ...patch, expected_updated_at: 'v2' }, expect.anything())
    vi.mocked(updateRoom).mockClear().mockRejectedValueOnce(new RoomChangedError())
    vi.mocked(getRoom).mockResolvedValueOnce(theirs)
    await expect(saveRoomDesign(base, patch, false, sent)).rejects.toBeInstanceOf(RoomChangedError)
    expect(updateRoom).toHaveBeenCalledTimes(1)
  })

  it('does not issue an unguarded update for an unknown version', async () => {
    await expect(saveRoomDesign({ ...original, updated_at: null }, patch)).rejects.toBeInstanceOf(RoomChangedError)
    expect(updateRoom).not.toHaveBeenCalled()
  })
})
