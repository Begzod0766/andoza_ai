import { create } from 'zustand'
import { useRoomStore } from '@/store/roomStore'
import type { UserFurnitureEntry } from '@/store/types'
import { getModelFromDb, saveModelToDb, arrayBufferToBlobUrl } from '@/lib/modelDb'
import { IMPORTED_FILE_MS, MADE_FILE_MS, readGlb } from '@/lib/readGlb'
import { isMade } from '@/lib/userShelf'

// A retry and both mounted restore hooks share the same file request. Failure is transient UI state.
const pending = new Map<string, Promise<boolean>>()
export const useFailedModels = create<ReadonlySet<string>>(() => new Set<string>())

async function load(entry: UserFurnitureEntry): Promise<boolean> {
  const stored = await getModelFromDb(entry.blobId).catch(() => undefined)
  const ms = isMade(entry) ? MADE_FILE_MS : IMPORTED_FILE_MS
  const bytes = stored ?? (entry.remoteUrl ? await readGlb(entry.remoteUrl, ms) : null)
  const s = useRoomStore.getState()
  const now = s.userFurniture.find(e => e.id === entry.id)
  if (!now || now.blobId !== entry.blobId || s.emptyMade.includes(entry.id)) return false
  if (now.modelPath) return true
  if (!bytes) return false
  if (!stored) void saveModelToDb(entry.blobId, bytes).catch(() => {})
  s.setUserFurniturePath(entry.id, arrayBufferToBlobUrl(bytes))
  return true
}

export function restoreModel(entry: UserFurnitureEntry): Promise<boolean> {
  const key = entry.blobId
  const request = pending.get(key)
  if (request) return request
  const task = load(entry).catch(() => false).then(ok => {
    pending.delete(key)
    if (isMade(entry)) {
      const failed = useFailedModels.getState()
      const missing = !ok && useRoomStore.getState().userFurniture.some(e => e.blobId === key && !e.modelPath)
      if (failed.has(key) !== missing) {
        const next = new Set(failed)
        if (missing) next.add(key)
        else next.delete(key)
        useFailedModels.setState(next, true)
      }
    }
    return ok
  })
  pending.set(key, task)
  return task
}
