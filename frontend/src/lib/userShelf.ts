/**
 * The shelf of the user's own models (`userFurniture`) brought in line with the server's list
 * (GET /user-models). Pure: hooks/useRestoreUserModels asks for the list and puts the answer here.
 *
 * Three kinds of model stand on it. An ordinary one (an import) is the device's: the list only adds what
 * is missing. A part taken off another model is on this device alone, and no row is ever it. A piece made
 * on /mebel is the server's: its name, price and file follow the row, and a row without a file takes it
 * off the shelf.
 */
import type { UserModelOut } from '@/lib/api'
import type { FurnitureCategory, FurniturePlacement } from '@/lib/furnitureCatalog'
import type { UserFurnitureEntry } from '@/store/types'

/** The list's query key is this and the user's id. */
export const USER_MODELS_KEY = ['user-models'] as const

/** Made on /mebel, whether or not its project is still there. */
export const isMade = (e: { mebelPart?: string } | undefined): boolean => !!e?.mebelPart

/** Taken off another model (StudioFurniture detachSelectedPart). Such parts were never sent to the server; the
 *  ones from before the mark are told by their sign, which nothing else on the shelf has. */
export const isPart = (e: { part?: true; emoji?: string }): boolean => !!e.part || e.emoji === '🧩'

/** The server's model an entry is, for a delete or an edit of it. None for a part: an id there is from when the
 *  name alone linked the two, and is another model's. */
export const serverIdOf = (e: { part?: true; emoji?: string; serverId?: string }): string | undefined =>
  (isPart(e) ? undefined : e.serverId)

const SAME_SIZE_M = 0.001 + 1e-9 // a millimetre, and not the rounding of one
/** The sizes agree; one that is not known agrees with none. */
const sameSize = ({ sizeM }: UserFurnitureEntry, row: UserModelOut): boolean =>
  ([[sizeM.w, row.size_w_m], [sizeM.d, row.size_d_m], [sizeM.h, row.size_h_m]] as const)
    .every(([a, b]) => a > 0 && Math.abs(a - b) <= SAME_SIZE_M)

export const madeVersion = (row: UserModelOut): number => row.version ?? 1

/** Where a made piece's file is kept on the device: one key a version, so an old file never answers for a new one. */
export const madeBlobId = (row: UserModelOut): string => `${row.id}:v${madeVersion(row)}`

/** What a made piece's entry takes from its row without touching the file. */
export function madeWords(row: UserModelOut) {
  return {
    name: row.name,
    priceUzs: row.price_uzs ?? undefined,
    mebelPart: row.mebel_part ?? undefined,
    mebelProjectId: row.mebel_project_id ?? undefined,
    priceIncomplete: !!row.price_incomplete,
    hasBase: !!row.has_base,
  }
}

/** The entry of a row nobody here has seen. `modelPath` is for the caller, or the hook, to fill. */
export function entryOf(row: UserModelOut): UserFurnitureEntry {
  return {
    id: row.id,
    name: row.name,
    emoji: '📦',
    blobId: row.id,
    modelPath: '',
    serverId: row.id,
    remoteUrl: row.url,
    thumbnailUrl: row.thumbnail_url ?? undefined,
    scale: row.scale,
    sizeM: { w: row.size_w_m, d: row.size_d_m, h: row.size_h_m },
    hasTextures: row.has_textures,
    category: (row.category as FurnitureCategory | null) ?? undefined,
    placement: (row.placement as FurniturePlacement | null) ?? undefined,
    priceUzs: row.price_uzs ?? undefined,
    ...(row.mebel_part ? { ...madeWords(row), version: madeVersion(row), blobId: madeBlobId(row) } : {}),
  }
}

/** A part without the link an earlier guess gave it. */
function unlinked(e: UserFurnitureEntry): UserFurnitureEntry {
  if (!isPart(e) || !(e.serverId || e.remoteUrl)) return e
  const { serverId: _id, remoteUrl: _url, ...part } = e
  return part
}

/** The entry with `words`, or the very same one when they say nothing new. */
function withWords(e: UserFurnitureEntry, words: Partial<UserFurnitureEntry>): UserFurnitureEntry {
  const keys = Object.keys(words) as (keyof UserFurnitureEntry)[]
  return keys.every((k) => e[k] === words[k]) ? e : { ...e, ...words }
}

export interface ShelfMerge {
  shelf: UserFurnitureEntry[]
  /** Made pieces that have nothing to show now; a room may still hold copies of them. */
  empty: string[]
  /** Made pieces whose file here is of another version (lib/refreshMade swaps it). */
  stale: UserModelOut[]
}

/**
 * `emptyBefore`: the pieces known to be empty so far. One the answer says nothing of stays empty:
 * with its entry gone from the shelf, a second merge has no other way to know of it.
 */
export function mergeShelf(
  current: readonly UserFurnitureEntry[],
  rows: readonly UserModelOut[],
  emptyBefore: readonly string[] = [],
): ShelfMerge {
  const shelf = current.map(unlinked)
  const empty: string[] = []
  const stale: UserModelOut[] = []
  const at = (test: (e: UserFurnitureEntry) => boolean) => shelf.findIndex(test)
  const take = (i: number) => { if (i >= 0) shelf.splice(i, 1) }

  for (const row of rows) {
    // The entry linked to the row; its server-made copy has the row's id for its own, and comes second.
    const linked = at((e) => e.serverId === row.id && e.id !== row.id)
    const i = linked >= 0 ? linked : at((e) => e.id === row.id)

    if (row.mebel_part) {
      if (row.is_empty) { take(i); empty.push(row.id) }
      else if (i < 0) shelf.push(entryOf(row))
      else if (shelf[i].version !== madeVersion(row)) stale.push(row)
      else shelf[i] = withWords(shelf[i], madeWords(row))
      continue
    }

    if (linked >= 0) {
      // Healing what a double merge once left behind: the same model twice.
      take(at((e) => e.id === row.id))
      continue
    }
    if (i >= 0) continue
    // Same name and size, not linked: this is the same model, whose link was lost (another tab wrote over
    // localStorage) or whose upload has just landed. A second entry would have no bytes here and
    // fetch the whole GLB again on every load. The name alone is not enough: deleting the entry deletes
    // the model it is linked to.
    const lost = at((e) => !e.serverId && !isMade(e) && !isPart(e) && e.name === row.name && sameSize(e, row))
    if (lost >= 0) shelf[lost] = { ...shelf[lost], serverId: row.id, remoteUrl: row.url }
    else shelf.push(entryOf(row))
  }

  const named = new Set(rows.map((r) => r.id))
  for (const e of shelf) if (isMade(e) && !named.has(e.serverId ?? e.id)) empty.push(e.id)
  for (const id of emptyBefore) if (!named.has(id) && !empty.includes(id)) empty.push(id)
  return { shelf: shelf.filter((e) => !empty.includes(e.id)), empty, stale }
}
