/**
 * A piece made on /mebel was changed there: its new file takes the place of the one on the shelf
 * (the `stale` rows of lib/userShelf mergeShelf), and every copy placed in a room with it.
 *
 * The old piece stays whole until the new file is here, then everything about it changes in one
 * step: a new size with the old file, or an entry without a file, is never on screen.
 */
import type { UserModelOut } from '@/lib/api'
import { arrayBufferToBlobUrl, deleteModelFromDb, saveModelToDb } from '@/lib/modelDb'
import { entryOf, madeBlobId, madeVersion } from '@/lib/userShelf'
import { useRoomStore } from '@/store/roomStore'
import type { UserFurnitureEntry } from '@/store/types'

/** The scene may be reading the old file at the very moment it is replaced. */
const REVOKE_AFTER_MS = 10_000
const MOVED_M = 0.001 + 1e-9 // a millimetre, and not the rounding of one

/** The swaps on their way, by file: the hook that asks is mounted twice. */
const underWay = new Map<string, Promise<boolean>>()

/** The entry this row is to replace: on the shelf still, and of an earlier version. */
const replacedBy = (row: UserModelOut) => (e: UserFurnitureEntry) =>
  (e.serverId === row.id || e.id === row.id) && (e.version ?? 0) < madeVersion(row)

/** The file at `url`, or null. Not every 200 is one: a Wi-Fi login page answers for any address. */
async function readGlb(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const bytes = await res.arrayBuffer()
    return new TextDecoder().decode(bytes.slice(0, 4)) === 'glTF' ? bytes : null
  } catch {
    return null
  }
}

/** Swaps one piece; true when its size changed. Whatever goes wrong, the old one stays and the next list asks again. */
async function swap(row: UserModelOut): Promise<boolean> {
  const replaces = replacedBy(row)
  const wanted = () => useRoomStore.getState().userFurniture.some(replaces)
  if (!row.url || !wanted()) return false
  const bytes = await readGlb(row.url)
  if (!bytes || !wanted()) return false
  const blobId = madeBlobId(row)
  await saveModelToDb(blobId, bytes).catch(() => {}) // no room on the device: it is fetched again on the next load

  // Looked up again: a later version, or a shelf without the piece, may have come while it was being saved.
  const old = useRoomStore.getState().userFurniture.find(replaces)
  if (!old) {
    if (!useRoomStore.getState().userFurniture.some((e) => e.blobId === blobId)) void deleteModelFromDb(blobId).catch(() => {})
    return false
  }
  const fresh: UserFurnitureEntry = { ...old, ...entryOf(row), id: old.id, modelPath: arrayBufferToBlobUrl(bytes) }
  useRoomStore.setState((s) => ({ userFurniture: s.userFurniture.map((e) => (e === old ? fresh : e)) }))

  if (old.blobId !== blobId) void deleteModelFromDb(old.blobId).catch(() => {})
  if (old.modelPath.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old.modelPath), REVOKE_AFTER_MS)
  return (['w', 'd', 'h'] as const).some((k) => Math.abs(fresh.sizeM[k] - old.sizeM[k]) > MOVED_M)
}

/**
 * Answers the ids of the pieces whose width, depth or height changed by more than 1 mm. Never
 * rejects. Asked for the same version twice at once, both get the same answer from one request.
 */
export async function refreshMade(rows: readonly UserModelOut[]): Promise<string[]> {
  const resized = await Promise.all(rows.map((row) => {
    const key = madeBlobId(row)
    let swapping = underWay.get(key)
    if (!swapping) {
      swapping = swap(row).catch(() => false).finally(() => underWay.delete(key))
      underWay.set(key, swapping)
    }
    return swapping
  }))
  return rows.filter((_, i) => resized[i]).map((row) => row.id)
}
