import { useEffect, useLayoutEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'
import { KEPT_KEY, withOtherTabs } from '@/store/keptDraft'
import { restoreModel } from '@/lib/restoreModel'
import { listUserModels } from '@/lib/api'
import { resendModelEdits } from '@/lib/modelEdits'
import { tellResized, useMadeSizeNotice } from '@/features/studio/useMadeSizeNotice'
import { refreshMade } from '@/lib/refreshMade'
import { mergeShelf, USER_MODELS_KEY } from '@/lib/userShelf'

/**
 * Keeps the user's own models on their shelf, and alive.
 *
 * Two restore paths, tried in order per entry:
 *  1. IndexedDB — the local copy saved at import time (blob URLs expire on
 *     refresh, so the URL is recreated from the stored bytes).
 *  2. The server copy (entry.remoteUrl) — when site data was cleared, the
 *     bytes are fetched back and re-cached into IndexedDB.
 *
 * Restoring means recreating the blob URL only. Deliberately NO
 * useGLTF.preload here: parsing every shelf model up front is minutes of
 * blocked main thread once the shelf holds a dozen real scans (hundreds of
 * MB) — the page froze outright. A model parses when something actually
 * renders it (placement, or the shelf's own 3D preview), which is when the
 * cost buys anything.
 *
 * The server's list is read when the studio opens and again when the person comes back to it, so a
 * model added elsewhere (another device, the /mebel page) is here without a reload. What the list
 * changes is worked out in lib/userShelf.
 */
export function useRestoreUserModels() {
  const userFurniture = useRoomStore((s) => s.userFurniture)
  const shelfOwner = useRoomStore((s) => s.shelfOwner)
  const userId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : undefined))
  useMadeSizeNotice()

  const { data: rows, dataUpdatedAt, refetch } = useQuery({
    queryKey: [...USER_MODELS_KEY, userId],
    queryFn: listUserModels,
    enabled: !!userId,
    staleTime: 0,
  })

  // react-query itself only listens for visibilitychange, which the iOS WebView does not always send
  // (lib/appUpdate, #409) and two windows side by side never do. Both at once are one request.
  useEffect(() => {
    if (!userId) return
    const back = () => { if (document.visibilityState !== 'hidden') void refetch({ cancelRefetch: false }) }
    // A late response can land before the browser delivers the other tab's empty revision.
    // Reconcile it in the open Studio too, without issuing another network request.
    const changed = (event: StorageEvent) => {
      if (event.key !== KEPT_KEY || !event.newValue) return
      const s = useRoomStore.getState()
      if (s.shelfOwner !== userId) return
      const next = withOtherTabs({
        userFurniture: s.userFurniture, emptyMade: s.emptyMade, emptyVersions: s.emptyVersions, shelfOwner: userId,
      })
      if (next.emptyVersions !== s.emptyVersions) s.setShelf(next)
    }
    window.addEventListener('focus', back)
    window.addEventListener('storage', changed)
    return () => {
      window.removeEventListener('focus', back)
      window.removeEventListener('storage', changed)
    }
  }, [userId, refetch])

  // The shelf is the signed-in person's: someone else's goes before anything is painted, whether or
  // not the list ever answers, and the list is merged into what is theirs. In one synchronous write,
  // from the store as it is now and not as it was when the list was asked for: a model may have been
  // added meanwhile, and the other mount of this hook may have merged this very answer.
  // `shelfOwner` is among the reasons to run because a room switch clears it (resetRoom), and
  // `dataUpdatedAt` because an answer equal to the last one is the same `rows`.
  useLayoutEffect(() => {
    if (!userId) return
    const s = useRoomStore.getState()
    const mine = s.shelfOwner === null || s.shelfOwner === userId
    const shelf = withOtherTabs(mine
      ? { userFurniture: s.userFurniture, emptyMade: s.emptyMade, emptyVersions: s.emptyVersions, shelfOwner: userId }
      : { userFurniture: [], emptyMade: [], emptyVersions: undefined, shelfOwner: userId })
    if (!rows) { s.setShelf(shelf); return }
    const merged = mergeShelf(shelf.userFurniture, rows, shelf.emptyMade, shelf.emptyVersions)
    s.setShelf({ userFurniture: merged.shelf, emptyMade: merged.empty, emptyVersions: merged.emptyVersions, shelfOwner: userId })
    if (merged.stale.length > 0) void refreshMade(merged.stale).then(tellResized)
    resendModelEdits(rows)
  }, [userId, shelfOwner, rows, dataUpdatedAt])

  // Reactive: room switches can reload userFurniture entries with empty
  // modelPath (blob URLs never survive persistence) — restore whenever any
  // entry is missing its live URL, not only on first mount. And whenever the
  // list has been read: a file that could not be had (offline) is asked for again.
  useEffect(() => {
    for (const entry of userFurniture) if (!entry.modelPath) void restoreModel(entry)
  }, [userFurniture, dataUpdatedAt])
}
