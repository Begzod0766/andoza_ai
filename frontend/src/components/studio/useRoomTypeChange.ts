import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { QueryClientContext } from '@tanstack/react-query'
import { showToast } from '@/components/ui/Toast'
import type { Room } from '@/lib/api'
import type { RoomType } from '@/lib/roomType'
import { useRoomStore } from '@/store/roomStore'
import { isDefaultRoomName, isRoomTypeName } from '@/lib/roomList'
import { newerRoom, saveRoomType } from '@/pages/studio/saveRoomDesign'

/**
 * Picking the room's kind, shared by RoomTypePicker (the header's popover) and PhoneMenuRows (the
 * phone's ⋮ menu): kept in the store at once, so every menu follows it, and for a room that is already
 * saved (`roomId`) PATCHed to the server (saveRoomType); a failed PATCH puts the previous kind back (unless the
 * person has picked again meanwhile) and says so.
 *
 * `otherRoom`: given the id of a room the store does not hold (the URL has moved on while it loads),
 * a pick would PATCH that room with what was read off the other, so `change` does nothing. A failed
 * PATCH is reverted only while the store still holds the room it was for.
 */
export function useRoomTypeChange(roomId?: string | null, onPicked?: () => void) {
  const { t } = useTranslation()
  // Optional: the pickers also render outside a query provider (tests, the wizard's draft).
  const queryClient = useContext(QueryClientContext)
  const stored = useRoomStore((s) => s.roomType)
  const storeRoomId = useRoomStore((s) => s.roomId)
  const setRoomType = useRoomStore((s) => s.setRoomType)
  const otherRoom = !!roomId && roomId !== 'local' && !!storeRoomId && storeRoomId !== roomId

  async function change(next: RoomType | null) {
    if (otherRoom) return
    const previous = stored
    setRoomType(next)
    // The name follows the kind while it is one the app gave («Xona», «Yangi xona 3») or an earlier
    // kind's («Oshxona» → «Yotoqxona»). A name the person typed stays.
    const { name, setName } = useRoomStore.getState()
    if (next && (isDefaultRoomName(name) || isRoomTypeName(name))) setName(t(`rooms.type.${next}`))
    onPicked?.()
    if (!roomId || roomId === 'local') return
    try {
      const answer = await saveRoomType(roomId, next, queryClient)
      if (!answer?.saved) return
      const { saved, later } = answer
      // The room's own copy is the answer. Read again instead, it could come with a later version (the picture for the
      // room's card) that the store, with edits in it, does not take: the next save would not know it for its own.
      const copy = queryClient?.setQueryData<Room>(['room', roomId], (kept) => kept && newerRoom(kept, saved)) ?? saved
      // The store may have taken the server's copy meanwhile, with the type from before. A type picked later is the
      // page's until it is saved; of two saved, the one the server has.
      if (!later && useRoomStore.getState().roomId === roomId) setRoomType(copy.updated_at === saved.updated_at ? next : copy.room_type ?? null)
      // The apartment's room list (the AI "all rooms" list reads it).
      void queryClient?.invalidateQueries({ queryKey: ['apt-rooms'] })
    } catch {
      const now = useRoomStore.getState()
      if (now.roomId === storeRoomId && now.roomType === next) {
        const cached = queryClient?.getQueryData<Room>(['room', roomId])
        const confirmed = cached && 'room_type' in cached ? cached.room_type ?? null : previous
        setRoomType(confirmed)
        // Only undo our automatic label. A typed name always wins.
        if (next && now.name === t(`rooms.type.${next}`)) {
          now.setName(confirmed ? t(`rooms.type.${confirmed}`) : cached?.name ?? name)
        }
      }
      showToast({ variant: 'error', title: t('rooms.type_save_failed') })
    }
  }

  return { change, otherRoom }
}
