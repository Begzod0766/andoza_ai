import type { CatalogFurniture } from '@/lib/api'
import { inferRole, ROLE_GROUP, type FurnitureRole } from '@/lib/furnitureRole'

/**
 * What each catalog room is furnished with, by what a piece is for. A rug or a decorative piece
 * suits any room.
 */
const ROOM_ROLES: Record<string, ReadonlySet<FurnitureRole>> = {
  mehmonxona: new Set(['sofa', 'armchair', 'coffee_table', 'tv_unit', 'shelf', 'desk', 'desk_chair', 'dining_table', 'dining_chair']),
  oshxona: new Set(['kitchen_set', 'dining_table', 'dining_chair', 'shelf', 'sink']),
  yotoqxona: new Set(['bed', 'nightstand', 'wardrobe', 'shelf', 'desk', 'desk_chair', 'armchair', 'tv_unit']),
  hammom: new Set(['bathtub', 'sink', 'toilet', 'shower', 'bidet']),
  dahliz: new Set(['wardrobe', 'shelf', 'armchair']),
}
const ANY_ROOM: ReadonlySet<FurnitureRole> = new Set(['rug', 'decor'])

/**
 * The catalog rooms a seller's type is made for, when the model is filed under no room (seller types,
 * 2026-12-12; a seller's kitchen, bedroom and bathroom pieces are filed under their room). Read before the role:
 * an office or children's piece is not an "any room" decor piece, and showed in the bathroom.
 * A study, an office and a classroom are furnished from the living room's pieces, a children's room
 * from the bedroom's (lib/roomType catalogRoomType).
 */
const CATEGORY_ROOMS: Record<string, ReadonlySet<string>> = {
  ofis: new Set(['mehmonxona', 'yotoqxona']),
  bolalar: new Set(['yotoqxona']),
}

/** The room kinds whose own pieces an office piece is: listed first there (`mebelForRoom`). */
const WORK_KINDS = new Set(['kabinet', 'ofis', 'sinf'])

/**
 * Does a room of catalog type `roomTypeKey` offer this piece? A piece filed under a room only
 * there. A piece with no room of its own (the online shops' imports have none) where what it is
 * for belongs: taken as "every room", the shelves and office desks showed in the bathroom
 * (prod, 2026-11-07).
 */
export function fitsCatalogRoom(item: Pick<CatalogFurniture, 'room_type' | 'category' | 'name_uz'>, roomTypeKey: string): boolean {
  if (item.room_type !== null && item.room_type !== undefined) return item.room_type === roomTypeKey
  const rooms = CATEGORY_ROOMS[item.category ?? '']
  if (rooms) return rooms.has(roomTypeKey)
  const role = inferRole(item.category, item.name_uz)
  if (ANY_ROOM.has(role)) return true
  const roles = ROOM_ROLES[roomTypeKey]
  return roles ? roles.has(role) : true
}

/**
 * What a room of each kind is furnished with, most wanted first: its own pieces are listed in this
 * order. In the catalog's order a bedroom opened on the shop's desks and shelves and its bed was about
 * five turns of the ring away; a living room on «Стеллаж», not a sofa (phone QA 2026-12, K1). Keyed by
 * the room's own kind, so a study (furnished from the living room's pieces) still opens on its desks.
 */
const ROLE_ORDER: Record<string, readonly FurnitureRole[]> = {
  mehmonxona: ['sofa', 'armchair', 'coffee_table', 'tv_unit', 'dining_table', 'dining_chair', 'shelf', 'desk', 'desk_chair', 'rug', 'decor'],
  yotoqxona: ['bed', 'wardrobe', 'nightstand', 'armchair', 'desk', 'desk_chair', 'tv_unit', 'shelf', 'rug', 'decor'],
  bolalar: ['bed', 'wardrobe', 'desk', 'desk_chair', 'nightstand', 'shelf', 'armchair', 'rug', 'decor'],
  oshxona: ['kitchen_set', 'dining_table', 'dining_chair', 'shelf', 'rug', 'decor'],
  kabinet: ['desk', 'desk_chair', 'shelf', 'wardrobe', 'armchair', 'sofa', 'coffee_table', 'rug', 'decor'],
  ofis: ['desk', 'desk_chair', 'shelf', 'wardrobe', 'armchair', 'sofa', 'coffee_table', 'rug', 'decor'],
  sinf: ['desk', 'desk_chair', 'shelf', 'wardrobe', 'rug', 'decor'],
  dahliz: ['wardrobe', 'shelf', 'armchair', 'rug', 'decor'],
}

/**
 * A hallway piece, by name (phone QA 2026-12-06 #7): a shoe rack or a hallway wardrobe filed under no
 * room. Read by its role it suited the living room, the kitchen and the bedroom at once, and the hallway
 * had no group of its own; the ring's Mebel lists these under «Dahliz» alone (mebelRing).
 */
const HALLWAY_NAME = /dahliz|yo.?lak|prixoj|прихож|коридор|oyoq kiyim|обувн|shoe\s*rack|вешалк/i
export function isHallwayPiece(f: Pick<CatalogFurniture, 'room_type' | 'name_uz'>): boolean {
  return (f.room_type === null || f.room_type === undefined) && HALLWAY_NAME.test(f.name_uz)
}

/** A piece made for children, by name: a children's room offers it whatever room it is filed under. */
const KIDS_NAME = /bolalar|\bkids?\b|child|детск|baby|chaqaloq/i
/** A children's piece: of the seller's «Bolalar mebeli» type, or named so. */
const isKidsPiece = (f: Pick<CatalogFurniture, 'category' | 'name_uz'>) => f.category === 'bolalar' || KIDS_NAME.test(f.name_uz)

/**
 * The catalog rows Mebel offers for one room, wherever Mebel is (the corner menu, the floor and wall
 * rings): the pieces that fit the room (`fitsCatalogRoom`), without the lamps — they have their own
 * category — and without the plumbing fixtures, which are Jihozlar's (owner, 2026-12-01).
 *
 * `kind` is the room's own kind (`bolalar`, `kabinet`...) when these are the room's own pieces: they are
 * then listed by what it is furnished with (`ROLE_ORDER`), and a children's room takes the children's
 * pieces too, first. Without it, the catalog's order.
 */
export function mebelForRoom<T extends Pick<CatalogFurniture, 'room_type' | 'category' | 'name_uz'>>(catalog: readonly T[], roomTypeKey: string, kind?: string): T[] {
  const kids = kind === 'bolalar'
  const work = !!kind && WORK_KINDS.has(kind)
  // A room of a known kind other than a children's: the «Bolalar mebeli» type is not its (a cot in the
  // parents' bedroom). Without a kind (a ring's «Boshqa xonalar» group), the bedroom's as filed.
  const pieces = catalog.filter((f) => f.category !== 'lampa' && ROLE_GROUP[inferRole(f.category, f.name_uz)] !== 'plumbing'
    && !(kind && !kids && f.category === 'bolalar')
    && (fitsCatalogRoom(f, roomTypeKey) || (kids && isKidsPiece(f))))
  const order = kind ? ROLE_ORDER[kind] ?? ROLE_ORDER[roomTypeKey] : undefined
  if (!order) return pieces
  const rank = (f: T) => {
    const at = order.indexOf(inferRole(f.category, f.name_uz))
    const first = (kids && isKidsPiece(f)) || (work && f.category === 'ofis')
    return (first ? -order.length - 1 : 0) + (at < 0 ? order.length : at)
  }
  // A stable sort: pieces of one role keep the catalog's order.
  return pieces.map((f, i) => ({ f, i, r: rank(f) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.f)
}

/** The catalog's lamps (`category = 'lampa'`) that hang `placement` — a bra on a wall, a chandelier from the
 *  ceiling — and have a model. Mebel leaves the lamps out (`mebelForRoom`); the wall ring's «Mebel», the
 *  ceiling ring's and the corner menu's «Chiroq» and the Chiroq panel list these (2026-12-06). */
export function catalogLamps<T extends Pick<CatalogFurniture, 'category' | 'placement' | 'glb_url'>>(catalog: readonly T[], placement: 'pol' | 'devor' | 'shift'): T[] {
  return catalog.filter((f) => f.category === 'lampa' && (f.placement ?? 'pol') === placement && !!f.glb_url)
}

/**
 * The catalog's plumbing fixtures (a bath, a shower, a toilet, a basin) for a room, the Jihozlar list:
 * those that fit the room, or all of them when the room's kind is not known. Read by the tablet's
 * corner menu and, on a phone, by the floor and wall rings' «Santexnika» (2026-12-02).
 */
export function plumbingForRoom<T extends Pick<CatalogFurniture, 'room_type' | 'category' | 'name_uz'>>(catalog: readonly T[], roomTypeKey: string | undefined): T[] {
  return catalog.filter((f) => ROLE_GROUP[inferRole(f.category, f.name_uz)] === 'plumbing' && (!roomTypeKey || fitsCatalogRoom(f, roomTypeKey)))
}
