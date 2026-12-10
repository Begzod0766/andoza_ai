/**
 * A piece or machine the room already had (taken from the scan): «Sizniki». The estimate reads the
 * same four fields by the same rules (backend smeta): removed wins, then replaced, else it stays.
 */
export type OwnedStatus = 'stays' | 'replaced' | 'removed'

export interface OwnedFields {
  owned?: true
  removed?: true
  replacedBy?: string
}

/** The owner's choice for an owned entry; null for anything that is not owned. */
export function ownedStatus(e: OwnedFields): OwnedStatus | null {
  if (e.owned !== true) return null
  if (e.removed) return 'removed'
  if (e.replacedBy) return 'replaced'
  return 'stays'
}

/** Owned and not staying: not drawn, takes no floor. */
export function isHidden(e: OwnedFields): boolean {
  const s = ownedStatus(e)
  return s !== null && s !== 'stays'
}

/**
 * Deleting entries keeps the estimate honest: an owned entry is never erased, it becomes «Olib
 * tashlanadi» (its replacement goes with it); a replacement that is deleted puts its owned entry
 * back to «Qoladi». Anything else is dropped. Returns the same array when nothing changes.
 */
export function removeEntries<T extends OwnedFields & { id: string }>(list: T[], ids: Iterable<string>): T[] {
  const drop = new Set(ids)
  const gone = new Set<string>()
  for (const e of list) {
    if (!drop.has(e.id)) continue
    if (e.owned === true) { if (e.replacedBy) gone.add(e.replacedBy) } else gone.add(e.id)
  }
  let changed = false
  const out: T[] = []
  for (const e of list) {
    if (gone.has(e.id)) { changed = true; continue }
    if (e.owned === true && drop.has(e.id)) {
      if (e.removed && !e.replacedBy) { out.push(e); continue }
      const { replacedBy: _r, ...rest } = e
      out.push({ ...rest, removed: true } as T)
      changed = true
      continue
    }
    if (e.owned === true && e.replacedBy && gone.has(e.replacedBy)) {
      const { replacedBy: _r, ...rest } = e
      out.push(rest as T)
      changed = true
      continue
    }
    out.push(e)
  }
  return changed ? out : list
}
