import type { QueryClient } from '@tanstack/react-query'
import type { Room } from '@/lib/api'

// A flat can be edited while a different room is open. Its detail query is
// fresh for five minutes, so updating only the flat leaves the next editor
// with an old geometry AND an old expected_updated_at.
const pending = new WeakMap<QueryClient, Map<string, Promise<Room>>>()

export function trackNeighbourSave(client: QueryClient, id: string, save: Promise<Room>) {
  let writes = pending.get(client)
  if (!writes) pending.set(client, writes = new Map())
  writes.set(id, save)
  const finish = () => {
    if (writes.get(id) === save) writes.delete(id)
  }
  void save.then(finish, finish)
}

export async function waitForNeighbour(client: QueryClient, id: string) {
  const writes = pending.get(client)
  while (writes?.has(id)) {
    try { await writes.get(id) } catch { return false }
  }
  return true
}

export function rememberRoom(client: QueryClient, saved: Room) {
  const key = ['room', saved.id]
  // A GET started before the PATCH must not put the old dimensions back.
  void client.cancelQueries({ queryKey: key, exact: true })
  client.setQueryData<Room>(key, old => {
    if (old?.updated_at && saved.updated_at && Date.parse(old.updated_at) > Date.parse(saved.updated_at)) return old
    return saved
  })
}
