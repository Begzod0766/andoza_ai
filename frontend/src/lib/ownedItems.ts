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

export const ownedChoiceLabel: Record<OwnedStatus, string> = {
  stays: 'Qoladi',
  replaced: 'Almashtiriladi',
  removed: 'Olib tashlanadi',
}
