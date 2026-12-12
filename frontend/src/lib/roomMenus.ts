/**
 * Which ring buttons a room puts in front (spec 2026-12-01, xona turiga mos menyular). One table for
 * every surface ring, so the rule lives in one place: a bathroom's wall offers tile first, a bedroom's
 * floor parquet. A button the table does not list is not lost, it goes under the ring's last «Boshqalar».
 *
 * `mebel` (spec 2026-12-02) is in front in every room: on the floor after the floor's material, on the
 * wall after Elektr. It is only there when the room has something of that kind to place.
 *
 * The floor's `santexnika` (a bathroom, a kitchen) is a phone's only (2026-12-02): the catalog's
 * fixtures, which were the corner menu's before it was taken off the phone. A desktop floor has none.
 *
 * `radiator` («Isitish», 2026-12-07) is in front in every room, right before `elektr`: in Montaj the wall ring
 * opens facing Elektr and shows three buttons, so Isitish is in view beside it (Mebel stays right after Elektr). Under «Boshqalar» — the ninth
 * button of a kitchen's ring — nobody found it (phone QA on prod b95b677b).
 *
 * Keys are `buildRadialItems`' own. A key the ring does not have at the moment (no `new-room` in a shared
 * view, no `santexnika` outside a bathroom or kitchen) is simply skipped.
 */
import { isRoomType, type RoomType } from './roomType'

export type RoomMenu = 'wall' | 'floor' | 'ceiling'

const BEDROOM = {
  wall: ['paint', 'oboy', 'radiator', 'elektr', 'mebel', 'window', 'door'],
  floor: ['parket', 'mebel', 'skirting', 'floor:panel'],
  ceiling: ['light', 'ceiling', 'karniz'],
}
const LIVING = {
  wall: ['paint', 'oboy', 'radiator', 'elektr', 'mebel', 'window', 'door', 'new-room'],
  floor: ['parket', 'mebel', 'skirting', 'floor:panel'],
  ceiling: ['light', 'ceiling', 'karniz'],
}

export const ROOM_MENUS: Record<RoomType, Record<RoomMenu, readonly string[]>> = {
  hammom: {
    wall: ['wall-kafel', 'paint', 'santexnika', 'radiator', 'elektr', 'mebel', 'window', 'door'],
    floor: ['kafel', 'mebel', 'santexnika', 'skirting', 'floor:panel'],
    ceiling: ['light', 'ceiling'],
  },
  oshxona: {
    wall: ['paint', 'wall-kafel', 'santexnika', 'radiator', 'elektr', 'mebel', 'window', 'door', 'oboy'],
    floor: ['kafel', 'parket', 'mebel', 'santexnika', 'skirting', 'floor:panel'],
    ceiling: ['light', 'ceiling', 'karniz'],
  },
  yotoqxona: BEDROOM,
  bolalar: BEDROOM,
  mehmonxona: LIVING,
  kabinet: LIVING,
  ofis: LIVING,
  sinf: LIVING,
  // A hallway: tile or parquet underfoot, no curtains.
  dahliz: {
    wall: ['paint', 'oboy', 'radiator', 'elektr', 'mebel', 'door', 'window'],
    floor: ['kafel', 'parket', 'mebel', 'skirting', 'floor:panel'],
    ceiling: ['light', 'ceiling'],
  },
  balkon: {
    wall: ['paint', 'wall-kafel', 'radiator', 'elektr', 'mebel', 'window', 'door'],
    floor: ['kafel', 'mebel', 'skirting', 'floor:panel'],
    ceiling: ['light', 'ceiling'],
  },
}

/**
 * The buttons a room puts in front, in the table's order, and the rest in their own order. A room of no
 * known type changes nothing: everything in front, nothing left over, so no «Boshqalar».
 */
export function splitForRoom<T extends { key: string }>(
  items: T[], menu: RoomMenu, roomType: string | undefined,
): { front: T[]; rest: T[] } {
  if (!isRoomType(roomType)) return { front: items, rest: [] }
  const order = ROOM_MENUS[roomType][menu]
  const front = order.flatMap((key) => items.filter((it) => it.key === key))
  return { front, rest: items.filter((it) => !order.includes(it.key)) }
}
