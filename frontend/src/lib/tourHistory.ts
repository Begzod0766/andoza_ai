import { useRoomStore, type RoomTemporalState } from '@/store/roomStore'

/**
 * Deep equality of plain data whatever the order of an object's keys. An absent key and one set
 * to `undefined` are the same, as they are once saved. Arrays keep their order: in a room it means
 * something (which point is which, what is drawn over what).
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const bs = b as unknown[]
    return a.length === bs.length && a.every((v, i) => sameValue(v, bs[i]))
  }
  const ao = a as Record<string, unknown>
  const bo = b as Record<string, unknown>
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)])
  return [...keys].every((k) => sameValue(ao[k], bo[k]))
}

/**
 * Takes the tour's practice furniture out of the room AND out of the undo history.
 *
 * Adding the practice table was an ordinary step, and so was taking it out again, so undo after the
 * tour brought the table back (phone QA 2026-11-23 #2). The removal runs with the history paused,
 * and every entry of the history loses the practice ids too: the step that added them then equals
 * the one before it and is dropped. What the user did before the tour, and any other step taken
 * during it, stays undoable.
 */
export function removePracticeOutOfHistory(allIds: readonly string[]): void {
  // The owner's own («Sizniki») pieces and their replacements are never practice, whatever an
  // older record says.
  const keep = new Set<string>()
  for (const f of useRoomStore.getState().furniture) if (f.owned) { keep.add(f.id); if (f.replacedBy) keep.add(f.replacedBy) }
  const ids = allIds.filter((i) => !keep.has(i))
  if (ids.length === 0) return
  const temporal = useRoomStore.temporal
  temporal.getState().pause()
  try {
    useRoomStore.getState().removeFurnitureMany(ids)
  } finally {
    temporal.getState().resume()
  }

  type Entry = Partial<RoomTemporalState>
  const drop = new Set(ids)
  // A practice fixture (a sink in a bathroom) also wrote its own water points into plumbing: they
  // go with it, or the steps that moved it stay behind as steps that changed plumbing only.
  const strip = (e: Entry): Entry => {
    let out = e
    if (out.furniture?.some((f) => drop.has(f.id))) out = { ...out, furniture: out.furniture.filter((f) => !drop.has(f.id)) }
    if (out.plumbing?.some((p) => p.fixtureId && drop.has(p.fixtureId))) {
      out = { ...out, plumbing: out.plumbing.filter((p) => !(p.fixtureId && drop.has(p.fixtureId))) }
    }
    return out
  }
  // By value where the references differ: the removal recomputes derived fields (plumbing's
  // fixture points) into new objects of the same content — in the code's key order, while the
  // room loaded from the server has them in JSONB's (tour QA 2026-12-01: a step that changed
  // nothing was left behind). So not by JSON text, which reads a reordering as a change.
  const same = (x: Entry, y: Entry) => sameValue(x, y)

  const { pastStates, futureStates } = temporal.getState()
  const room = useRoomStore.getState() as unknown as Record<string, unknown>
  // The room as it is now, in the shape of a history entry, for comparing the entries next to it.
  const sample = pastStates[pastStates.length - 1] ?? futureStates[futureStates.length - 1]
  if (!sample) return
  const current = Object.fromEntries(Object.keys(sample).map((k) => [k, room[k]])) as Entry
  const NOW = Symbol('now')

  // Oldest first, through now, to the step that redo would bring back last (futureStates is the
  // other way round: its last entry is the next redo).
  const line: (Entry | typeof NOW)[] = [...pastStates.map(strip), NOW, ...[...futureStates].reverse().map(strip)]
  const kept: (Entry | typeof NOW)[] = []
  for (const e of line) {
    const prev = kept[kept.length - 1]
    if (prev !== undefined) {
      const a = prev === NOW ? current : prev
      const b = e === NOW ? current : e
      if (same(a, b)) {
        // Equal neighbours are one step: keep now in place of an equal past one.
        if (e === NOW) kept[kept.length - 1] = NOW
        continue
      }
    }
    kept.push(e)
  }
  const at = kept.indexOf(NOW)
  temporal.setState({
    pastStates: kept.slice(0, at) as Entry[],
    futureStates: (kept.slice(at + 1) as Entry[]).reverse(),
  })
}
