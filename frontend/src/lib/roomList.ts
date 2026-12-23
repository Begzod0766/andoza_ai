/**
 * The rooms of a flat, as the ⋮ menu lists them.
 *
 * This list is the way into another room: tapping a neighbouring room in the
 * 3D view used to open it, and the user asked for that to stop ("no switch
 * needed"), choosing a list in the menu instead.
 *
 * Rooms made through a wall are all called "Xona", so names that repeat are
 * numbered in list order — otherwise a three-room flat would offer three
 * identical rows.
 */
import i18n from '@/i18n'
import { isRoomType, ROOM_TYPES } from '@/lib/roomType'

export interface RoomListEntry { id: string; label: string; current: boolean }

/** The name a room is given when made without one (lib/defaultNames), in every interface language. */
function defaultRoomNames(): string[] {
  const names = new Set(['xona', 'комната', 'room'])
  for (const lng of ['uz', 'ru', 'en']) {
    for (const key of ['wizard.xona', 'studio.lib.unnamed_room', 'studio.new_room.title'] as const) names.add(i18n.t(key, { lng }).toLowerCase())
  }
  return [...names]
}

/**
 * The name a room is shown by. A room still on the default name ("Xona", maybe numbered) whose kind
 * is known shows the kind: a room made through a wall is "Xona", and picking «Oshxona» for it left
 * the flat view reading «Xona» (prod QA #453). A name the person typed is never replaced.
 */
/** A name the app gave the room («Xona», «Yangi xona 3», …), not one the person typed. */
export function isDefaultRoomName(name: string | null | undefined): boolean {
  const n = (name ?? '').trim()
  return !n || defaultRoomNames().some((d) => new RegExp(`^${d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s+\\d+)?$`, 'i').test(n))
}

/** The name of a room kind in any interface language («Oshxona», «Кухня», «Kitchen»)? */
export function isRoomTypeName(name: string | null | undefined): boolean {
  const n = (name ?? '').trim().toLowerCase()
  if (!n) return false
  return ROOM_TYPES.some((type) => ['uz', 'ru', 'en'].some((lng) => i18n.t(`rooms.type.${type}`, { lng }).toLowerCase() === n))
}

export function roomShownName(name: string | null | undefined, type: string | null | undefined): string {
  const n = (name ?? '').trim()
  const isDefault = isDefaultRoomName(n)
  if (isDefault && isRoomType(type)) return i18n.t(`rooms.type.${type}`)
  return n || i18n.t('studio.lib.unnamed_room')
}

export function roomListEntries(
  rooms: readonly { id: string; name?: string | null; room_type?: string | null; created_at?: string; state?: unknown }[] | undefined,
  currentId: string,
): RoomListEntry[] {
  // One room is the whole project; there is nowhere else to go.
  if (!rooms || rooms.length < 2) return []
  // The rooms endpoint currently supplies positions but no creation dates.
  // Walk outwards from the flat origin. Leave unplaced rooms in stable server order.
  const distance = (state: unknown) => {
    const pos = (state as { layoutPos?: { x?: number; z?: number } } | null)?.layoutPos
    return pos && typeof pos.x === 'number' && typeof pos.z === 'number'
      ? Math.hypot(pos.x, pos.z) : Infinity
  }
  const dated = rooms.every(r => Number.isFinite(Date.parse(r.created_at ?? '')))
  const ordered = [...rooms].sort((a, b) => {
    if (dated) return Date.parse(a.created_at!) - Date.parse(b.created_at!) || a.id.localeCompare(b.id)
    const left = distance(a.state)
    const right = distance(b.state)
    return left === right ? 0 : left - right
  })
  const names = ordered.map((r) => roomShownName(r.name, r.room_type))
  const total = new Map<string, number>()
  for (const n of names) total.set(n, (total.get(n) ?? 0) + 1)
  const seen = new Map<string, number>()
  return ordered.map((r, i) => {
    const n = names[i]
    const k = (seen.get(n) ?? 0) + 1
    seen.set(n, k)
    return { id: r.id, label: total.get(n)! > 1 ? `${n} ${k}` : n, current: r.id === currentId }
  })
}
