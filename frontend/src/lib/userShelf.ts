/**
 * The shelf of the user's own models (`userFurniture`) brought in line with the server's list
 * (GET /user-models). Pure: hooks/useRestoreUserModels asks for the list and puts the answer here.
 *
 * Three kinds of model stand on it. An ordinary one (an import) has its file and name from the device, and
 * its price, kind and place from the server, but for an edit made here that the server has not confirmed
 * (lib/modelEdits). A part taken off another model is on this device alone, and no row is ever it. A piece made
 * on /mebel is the server's: its name, price and file follow the row, and a row without a file takes it
 * off the shelf.
 */
import type { UserModelOut } from '@/lib/api'
import type { FurnitureCategory, FurniturePlacement } from '@/lib/furnitureCatalog'
import type { UserFurnitureEntry } from '@/store/types'

/** The list's query key is this and the user's id. */
export const USER_MODELS_KEY = ['user-models'] as const

/** Made on /mebel, whether or not its project is still there. */
export const isMade = (e: object | undefined): boolean => !!(e as { mebelPart?: string } | undefined)?.mebelPart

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

/** What can be edited on the card of an ordinary model, and the server's name for it. */
const EDITABLE = { category: 'category', placement: 'placement', priceUzs: 'price_uzs' } as const
type Edit = keyof typeof EDITABLE
type Edits = Partial<Pick<UserFurnitureEntry, Edit>>
/** When each thing was edited, by this device's clock. */
export type EditTimes = NonNullable<UserFurnitureEntry['unsent']>
const timesOf = (e: { unsent?: EditTimes }) => Object.entries(e.unsent ?? {}) as [Edit, number][]

let lastEditAt = 0
/** No two edits of a tab are made at once. */
const editTime = () => (lastEditAt = Math.max(Date.now(), lastEditAt + 1))

/** The entry with an edit made here, marked as not confirmed yet when there is a model of the server's to edit. */
export function edited(e: UserFurnitureEntry, edits: Edits): UserFurnitureEntry {
  const next = { ...e, ...edits }
  if (!serverIdOf(e) || isMade(e)) return next
  const at = editTime()
  return { ...next, unsent: { ...e.unsent, ...Object.fromEntries(Object.keys(edits).map((k) => [k, at])) } }
}

/** The edits not confirmed yet, as the server takes them. */
export const unsentPatch = (e: UserFurnitureEntry): { category?: string; placement?: string; price_uzs?: number } =>
  Object.fromEntries(timesOf(e).map(([k]) => [EDITABLE[k], e[k]]))

/** The entry with what was edited up to `had` no longer to go: the server has it, or has had a later edit in its
 *  place. One made since stays. The very same entry when there is none. */
export function withoutHad(e: UserFurnitureEntry, had: EditTimes | undefined): UserFurnitureEntry {
  const left = timesOf(e).filter(([k, at]) => !(had?.[k]! >= at))
  if (left.length === timesOf(e).length) return e
  const { unsent: _had, ...rest } = e
  return left.length ? { ...rest, unsent: Object.fromEntries(left) } : rest
}

/** What an ordinary model's entry takes from its row. A field the server has nothing in was never told to it, and
 *  no device can empty one: that stays as it is here. */
function rowWords(e: UserFurnitureEntry, row: UserModelOut): Edits {
  const said = { category: row.category, placement: row.placement, priceUzs: row.price_uzs }
  return Object.fromEntries(Object.entries(said).filter(([k, v]) => v != null && e.unsent?.[k as Edit] === undefined))
}

/** The entry as its row says, but for the edits still to go. */
export const fromRow = (e: UserFurnitureEntry, row: UserModelOut): UserFurnitureEntry => withWords(e, rowWords(e, row))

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
  emptyVersions?: Record<string, number>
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
  versionsBefore: Readonly<Record<string, number>> = {},
): ShelfMerge {
  const shelf = current.map(unlinked)
  const empty: string[] = []
  const versions = { ...versionsBefore }
  const stale: UserModelOut[] = []
  const at = (test: (e: UserFurnitureEntry) => boolean) => shelf.findIndex(test)
  const take = (i: number) => { if (i >= 0) shelf.splice(i, 1) }

  for (const row of rows) {
    // The entry linked to the row; its server-made copy has the row's id for its own, and comes second.
    const linked = at((e) => e.serverId === row.id && e.id !== row.id)
    const i = linked >= 0 ? linked : at((e) => e.id === row.id)

    if (row.mebel_part) {
      const version = madeVersion(row)
      if (i >= 0 && (shelf[i].version ?? 0) > version) continue
      // An explicit empty row has its own server revision. Only a later upload may revive it.
      if (row.is_empty || version <= (versions[row.id] ?? 0)) {
        take(i)
        empty.push(row.id)
        versions[row.id] = Math.max(version, versions[row.id] ?? 0)
        continue
      }
      delete versions[row.id]
      if (i < 0) shelf.push(entryOf(row))
      else if (shelf[i].version !== version) stale.push(row)
      else shelf[i] = withWords(shelf[i], madeWords(row))
      continue
    }

    if (i >= 0) {
      shelf[i] = fromRow(shelf[i], row)
      // Healing what a double merge once left behind: the same model twice.
      if (linked >= 0) take(at((e) => e.id === row.id))
      continue
    }
    // Same name and size, not linked: this is the same model, whose link was lost (another tab wrote over
    // localStorage) or whose upload has just landed. A second entry would have no bytes here and
    // fetch the whole GLB again on every load. The name alone is not enough: deleting the entry deletes
    // the model it is linked to.
    const lost = at((e) => !e.serverId && !isMade(e) && !isPart(e) && e.name === row.name && sameSize(e, row))
    if (lost >= 0) shelf[lost] = { ...shelf[lost], serverId: row.id, remoteUrl: row.url, ...rowWords(shelf[lost], row) }
    else shelf.push(entryOf(row))
  }

  const named = new Set(rows.map((r) => r.id))
  for (const e of shelf) if (isMade(e) && !named.has(e.serverId ?? e.id)) empty.push(e.id)
  for (const id of emptyBefore) if (!named.has(id) && !empty.includes(id)) empty.push(id)
  return {
    shelf: shelf.filter((e) => !empty.includes(e.id)), empty, stale,
    ...(Object.keys(versions).length ? { emptyVersions: versions } : {}),
  }
}
