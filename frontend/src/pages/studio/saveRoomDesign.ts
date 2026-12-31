import { getRoom, RoomChangedError, updateRoom, type Room, type UpdateRoomData } from '@/lib/api'

// A thumbnail upload or a room-type pick also advances updated_at. Only
// rebase across a change outside the fields this particular save replaces.
export async function saveRoomDesign(base: Room, patch: UpdateRoomData, keepalive = false): Promise<Room> {
  const write = (version: string) => {
    const data = { ...patch, expected_updated_at: version }
    return keepalive ? updateRoom(base.id, data, { keepalive }) : updateRoom(base.id, data)
  }
  if (!base.updated_at) throw new RoomChangedError()
  try {
    return await write(base.updated_at)
  } catch (error) {
    if (!(error instanceof RoomChangedError)) throw error
    const latest = await getRoom(base.id)
    if (latest.id !== base.id || !latest.updated_at || latest.updated_at === base.updated_at) throw error
    for (const key of Object.keys(patch) as (keyof UpdateRoomData)[]) {
      if (key === 'expected_updated_at') continue
      if (JSON.stringify(latest[key]) !== JSON.stringify(base[key])) throw error
    }
    return write(latest.updated_at)
  }
}

/** Of two copies of a room, the one the server made later. */
export const newerRoom = (a: Room, b: Room): Room =>
  Date.parse(a.updated_at ?? '') > Date.parse(b.updated_at ?? '') ? a : b
