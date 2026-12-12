/**
 * The room's kind, the same ids as the backend (`app/services/room_type.py`).
 * `guessRoomType` is that file's GUESS_RULES: first matching rule wins, so
 * "Bolalar yotoqxonasi" is `bolalar`, not `yotoqxona`.
 */
export type RoomType = 'mehmonxona' | 'yotoqxona' | 'bolalar' | 'oshxona' | 'kabinet' | 'hammom' | 'balkon'
  // Kinds RoomPlan cannot name (2026-12-12): a hallway, an office, a classroom or training room.
  | 'dahliz' | 'ofis' | 'sinf'

export const ROOM_TYPES: RoomType[] = [
  'mehmonxona', 'yotoqxona', 'bolalar', 'oshxona', 'kabinet', 'hammom', 'balkon', 'dahliz', 'ofis', 'sinf',
]

export const GUESS_RULES: ReadonlyArray<readonly [RoomType, readonly string[]]> = [
  ['bolalar', ['bolalar', 'детск']],
  ['yotoqxona', ['yotoq', 'спальн']],
  ['oshxona', ['oshxona', 'кухн']],
  ['kabinet', ['kabinet', 'ish xona', 'кабинет']],
  ['hammom', ['hammom', 'vanna', 'ванн', 'санузел']],
  ['balkon', ['balkon', 'балкон']],
  ['dahliz', ['dahliz', 'koridor', 'коридор', 'прихож', 'hallway']],
  ['ofis', ['ofis', 'офис', 'office']],
  ['sinf', ['sinf', 'класс', 'classroom', "o'quv", 'oʻquv', 'o‘quv']],
  ['mehmonxona', ['mehmon', 'zal', 'гостин']],
]

export function isRoomType(value: unknown): value is RoomType {
  return typeof value === 'string' && (ROOM_TYPES as string[]).includes(value)
}

export function guessRoomType(name: string): RoomType | null {
  const low = (name ?? '').toLowerCase()
  for (const [type, needles] of GUESS_RULES) {
    if (needles.some((n) => low.includes(n))) return type
  }
  return null
}

/**
 * The catalog's room for a room type: the catalog has no children's room, study, office or classroom (the
 * backend's `_CATALOG_ROOM_TYPE`), so a children's room takes bedroom pieces and the others living-room ones.
 */
const CATALOG_ROOM_TYPE: Partial<Record<string, string>> = {
  bolalar: 'yotoqxona', kabinet: 'mehmonxona', ofis: 'mehmonxona', sinf: 'mehmonxona',
}

export function catalogRoomType(type: string | undefined): string | undefined {
  return type === undefined ? undefined : CATALOG_ROOM_TYPE[type] ?? type
}

/** What the AI designer is told: the room's own type, else the guess from its name, else nothing. */
export function effectiveRoomType(type: string | null | undefined, name: string): RoomType | undefined {
  return (isRoomType(type) ? type : null) ?? guessRoomType(name) ?? undefined
}

/**
 * The kind the studio's menus go by: the store's while it holds this room — a pick (PhoneMenuRows,
 * RoomTypeBadge) is there at once, while the room's fetched copy only follows once its PATCH is back
 * and the query refetched — else that copy's; either way the guess from the name when there is none.
 */
export function menuRoomType(
  store: { roomId: string | null; roomType: string | null },
  room: { id: string; room_type?: string | null; name: string },
): RoomType | undefined {
  return effectiveRoomType(store.roomId === room.id ? store.roomType : room.room_type, room.name)
}
