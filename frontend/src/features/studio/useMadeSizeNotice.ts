/**
 * A piece made on /mebel changes its size there, and with it in every room it stands in. In the open room that is
 * said when it happens; in another, when it is opened and the piece is through a wall or over the ceiling.
 */
import { useEffect } from 'react'
import i18n from '@/i18n'
import { showToast } from '@/components/ui/Toast'
import { isHidden } from '@/lib/ownedItems'
import { shownFurniture } from '@/lib/shownFurniture'
import { isMade } from '@/lib/userShelf'
import { useRoomStore } from '@/store/roomStore'
import { fitWords } from './fitWords'
import { roomFitWarnings } from './fixtureClearance'

/** The files whose new size was told: the hook that asks for them is mounted twice. */
const resized = new Set<string>()
/** The open room, its made pieces that were looked at, and the rooms the user was told of. */
let room: string | null = null
let looked = new Set<string>()
const told = new Set<string>()

const standing = () => new Set(shownFurniture(useRoomStore.getState()).filter((f) => !isHidden(f)).map((f) => f.furniture_id))

/** The pieces of these rows have a new size (lib/refreshMade): one message when any stands in the open room. */
export function tellResized(rowIds: readonly string[]): void {
  const here = standing()
  const news = useRoomStore.getState().userFurniture.filter((e) => rowIds.includes(e.serverId ?? e.id) && here.has(e.id) && !resized.has(e.blobId))
  if (news.length === 0) return
  for (const e of news) resized.add(e.blobId)
  showToast({ variant: 'warning', title: i18n.t('studio.furn.made_resized') })
}

/** Looks at the made pieces that are in the open room since the last look, each once as long as it is there. */
function look(): void {
  const s = useRoomStore.getState()
  if (s.roomId !== room) { room = s.roomId; looked = new Set() }
  if (!room) return
  const here = standing()
  const made = s.userFurniture.filter((e) => isMade(e) && here.has(e.id)).map((e) => e.id)
  const fresh = new Set(made.filter((id) => !looked.has(id)))
  looked = new Set(made)
  if (fresh.size === 0 || told.has(room)) return
  const pieces = new Map(shownFurniture(s).map((f) => [f.id, f.furniture_id]))
  const unfit = roomFitWarnings(s).filter((w) => fresh.has(pieces.get(w.id) ?? '') && (w.kind === 'outside' || w.over))
  if (unfit.length === 0) return
  told.add(room)
  showToast({ variant: 'warning', title: i18n.t('studio.furn.made_unfit'), description: unfit.map((w) => fitWords(w, w.name, i18n.t)).join(' ') })
}

export function useMadeSizeNotice(): void {
  useEffect(() => {
    // After the writes of this moment: a room is opened in several.
    let waiting = window.setTimeout(look)
    const off = useRoomStore.subscribe((s, was) => {
      if (s.roomId === was.roomId && s.furniture === was.furniture && s.userFurniture === was.userFurniture) return
      window.clearTimeout(waiting)
      waiting = window.setTimeout(look)
    })
    return () => { off(); window.clearTimeout(waiting) }
  }, [])
}
