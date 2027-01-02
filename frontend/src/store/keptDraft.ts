/**
 * The room store's copy on the device (zustand's persist writes it after every set(), changed or not).
 *
 * The tabs of a browser share that one place, and each holds the whole store in its memory as it was when
 * the tab was opened. So a tab writes only what it has changed itself: the shelf of the user's own models
 * (whose it is and which made pieces are empty go with it) apart from the room, and of the shelf only the
 * entries it added, changed or took off. What another tab has written since stays. The room is one whole:
 * the walls of one with the furniture of another would be no room at all.
 *
 * Two tabs that write within the same few milliseconds have read the same old text, and the later write
 * goes over the other. So each tab remembers the shelf as it last left or read it, and what was done to an
 * entry is written down beside the state (`Mark`): an entry that is missing there, with no word of its
 * having been taken off, was written over, and is put back. At once: a tab hears of the other's write.
 */
import type { PersistStorage } from 'zustand/middleware'
import { nanoid } from 'nanoid'
import type { UserFurnitureEntry } from './types'

export interface Shelf { userFurniture: UserFurnitureEntry[]; emptyMade: string[]; shelfOwner: string | null }

/** How many times the entry was changed, taken off or had again, and whether it is off now. Of two tabs' marks
 *  the higher one is the later. An entry that was only ever put on the shelf has none. */
type Mark = [id: string, times: number, off?: 1]
/** The shelf on the device. `era` is another one after every sign-out, and only then: what was there before it is
 *  not put back, and what the tab of the person before then writes over the next one's is. */
interface KeptShelf extends Shelf { marks: Mark[]; era?: string }

export const KEPT_KEY = 'andoza-ai-room-draft'
const NO_SHELF: Shelf = { userFurniture: [], emptyMade: [], shelfOwner: null }
/** An old mark is of no use once the tabs of its day are closed. */
const MARKS_KEPT = 200

/** The two things that are kept, each as its text. */
interface Parts { room: string; shelf: string }
interface Left extends Parts { text: string; kept: KeptShelf }
/** What this tab had to keep last, and what it left there or read: another tab's work may be in the latter. */
let mine: Parts | null = null
let left: Left | null = null
/** The store's version, as the text says it. */
let written: number | undefined

const shelfText = ({ userFurniture, emptyMade, shelfOwner }: Shelf) => JSON.stringify({ userFurniture, emptyMade, shelfOwner })

function split(state: Partial<Shelf>): Parts {
  const { userFurniture = [], emptyMade = [], shelfOwner = null, ...room } = state
  return { room: JSON.stringify(room), shelf: shelfText({ userFurniture, emptyMade, shelfOwner }) }
}

/** The text persist reads back, which looks at `state` and `version` alone. Put together from the two parts:
 *  the store is large, and written often. */
function join({ room, shelf }: Parts, version = 0, { marks, era }: KeptShelf): string {
  const state = [room, shelf].map((part) => part.slice(1, -1)).filter(Boolean).join(',')
  const beside = (marks.length ? `,"marks":${JSON.stringify(marks.slice(-MARKS_KEPT))}` : '') + (era ? `,"era":${JSON.stringify(era)}` : '')
  return `{"state":{${state}},"version":${version}${beside}}`
}

function read(text: string, kept: { state: Partial<Shelf>; marks?: Mark[]; era?: string }): Left {
  const parts = split(kept.state)
  return { ...parts, text, kept: { ...JSON.parse(parts.shelf), marks: kept.marks ?? [], ...(kept.era ? { era: kept.era } : {}) } }
}

/** What is there now, or null when it is nothing this version of the app can add to. */
function partsOf(there: string | null, version?: number): Left | null {
  if (there === null) return null
  if (there === left?.text) return left
  try {
    const kept = JSON.parse(there)
    return kept?.state && (version === undefined || kept.version === version) ? read(there, kept) : null
  } catch { return null }
}

const idOf = (e: UserFurnitureEntry) => e.id
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const shelfOf = (parts: Parts | null): Shelf => (parts ? JSON.parse(parts.shelf) : NO_SHELF)
/** Another person's shelf is not added to, and a sign-out leaves nothing there. */
const samePerson = (theirs: Shelf, owner: string | null) => theirs.shelfOwner === null || theirs.shelfOwner === owner

/** Whether what this tab did goes on to the shelf that is there. A tab that was never told whose its shelf is
 *  (the wizard's, opened before the studio wrote it down) is no sign-out: the one that was told goes on. */
const goesOn = (theirs: Shelf, was: Shelf, here: Shelf) =>
  here.shelfOwner === null ? was.shelfOwner === null : samePerson(theirs, here.shelfOwner)

/** Whether the shelf that is there is the one this tab remembers, and not one begun after a sign-out. The version
 *  of the app before this one writes no `era`, and an empty shelf that is nobody's when it signs out. */
const sameShelf = (ours: KeptShelf, theirs: KeptShelf) =>
  (ours.shelfOwner === null || samePerson(theirs, ours.shelfOwner))
  && (theirs.era !== undefined ? theirs.era === ours.era : theirs.shelfOwner !== null || theirs.userFurniture.length > 0)

/** The shelf as this tab remembers it and the one that is there, made one: of each entry what was done last. */
function together(ours: KeptShelf, theirs: KeptShelf): KeptShelf {
  const marks = new Map(theirs.marks.map((m) => [m[0], m]))
  const later = new Set<string>()
  for (const m of ours.marks) {
    const [id, times, off] = m, there = marks.get(id)
    if (times < (there?.[1] ?? 0) || (times === there?.[1] && (!off || there[2]))) continue
    marks.set(id, m)
    later.add(id)
  }
  const our = new Map(ours.userFurniture.map((e) => [e.id, e])), there = new Set(theirs.userFurniture.map(idOf))
  const userFurniture = [
    ...theirs.userFurniture.map((e) => (later.has(e.id) ? our.get(e.id) ?? e : e)),
    ...ours.userFurniture.filter((e) => !there.has(e.id)),
  ].filter((e) => !marks.get(e.id)?.[2])
  const on = new Set(userFurniture.map(idOf))
  // What is taken off the shelf that is there has its mark at the end, where it is not dropped: a tab that had
  // never heard of it would put the thing back, and the two would answer each other for ever.
  for (const id of there) {
    const m = marks.get(id)
    if (m?.[2]) { marks.delete(id); marks.set(id, m) }
  }
  return {
    userFurniture, emptyMade: [...new Set([...theirs.emptyMade, ...ours.emptyMade])].filter((id) => !on.has(id)),
    shelfOwner: theirs.shelfOwner ?? ours.shelfOwner, marks: [...marks.values()], era: theirs.era ?? ours.era,
  }
}

/**
 * What this tab did to its shelf (`was` to `here`), done to the one that is there.
 *
 * A piece made on /mebel that is empty there, and whose version is a new one here, was filled again since: it is
 * on the shelf and not empty, though this tab may never have seen it so. Any other change to a thing that the
 * other tab took off does not bring it back.
 */
function withChanges(onto: KeptShelf, was: Shelf, here: Shelf): KeptShelf {
  const marks = new Map(onto.marks.map((m) => [m[0], m])), shelf = new Map(onto.userFurniture.map((e) => [e.id, e]))
  const before = new Map(was.userFurniture.map((e) => [e.id, e])), now = new Set(here.userFurniture.map(idOf))
  const isOff = (id: string) => !!marks.get(id)?.[2]
  const mark = (id: string, off?: 1) => {
    const times = (marks.get(id)?.[1] ?? 0) + 1
    marks.delete(id)
    marks.set(id, off ? [id, times, off] : [id, times])
  }
  for (const e of here.userFurniture) {
    const old = before.get(e.id), there = shelf.get(e.id)
    if (old && (same(old, e) || (!there && !(onto.emptyMade.includes(e.id) && e.version !== old.version)))) continue
    if (there ? !same(there, e) : isOff(e.id)) mark(e.id)
    shelf.set(e.id, e)
  }
  for (const { id } of was.userFurniture) if (!now.has(id) && !isOff(id)) mark(id, 1)
  const emptied = here.emptyMade.filter((id) => !was.emptyMade.includes(id))
  for (const id of emptied) if (shelf.has(id) && !isOff(id)) mark(id, 1)
  const userFurniture = [...shelf.values()].filter((e) => !isOff(e.id)), on = new Set(userFurniture.map(idOf))
  return {
    ...onto, userFurniture, marks: [...marks.values()],
    emptyMade: [...new Set([...onto.emptyMade, ...emptied])].filter((id) => !on.has(id)),
    shelfOwner: here.shelfOwner ?? onto.shelfOwner,
  }
}

/**
 * The shelf of this tab with the models another one has put on it since: a part taken off a model there is
 * here too when the person comes back. The very same shelf when there are none.
 */
export function withOtherTabs<T extends Shelf>(here: T): T {
  let there: Parts | null = null
  try { there = partsOf(localStorage.getItem(KEPT_KEY)) } catch { /* storage unavailable */ }
  if (!there || there.shelf === mine?.shelf) return here
  const theirs: Shelf = JSON.parse(there.shelf)
  if (!samePerson(theirs, here.shelfOwner)) return here
  const known = new Set([...here.userFurniture, ...shelfOf(mine).userFurniture].map(idOf))
  const added = theirs.userFurniture.filter((e) => !known.has(e.id))
  return added.length ? { ...here, userFurniture: [...here.userFurniture, ...added] } : here
}

/** The last write asked for inside `oneWrite`, while it runs. */
let waiting: (() => void) | null = null
let holding = false

/** Several set() with one write at the end: what is between them is on the way, and is nobody's to keep. */
export function oneWrite(change: () => void): void {
  if (holding) return change()
  holding = true
  try { change() } finally {
    holding = false
    const write = waiting
    waiting = null
    write?.()
  }
}

// Local drafts are best-effort. Storage quota or private-mode restrictions must not interrupt room hydration
// or the independent server autosave.
export const keptDraft: PersistStorage<unknown> = {
  getItem(key) {
    try {
      const text = localStorage.getItem(key)
      const kept = text ? JSON.parse(text) : null
      left = kept?.state ? read(text!, kept) : null
      mine = left && { room: left.room, shelf: left.shelf }
      written = kept?.version
      return kept
    } catch { return null }
  },
  setItem(key, value) {
    if (holding) { waiting = () => keptDraft.setItem(key, value); return }
    try {
      const now = split(value.state as Partial<Shelf>)
      const text = localStorage.getItem(key)
      if (text !== null && now.room === mine?.room && now.shelf === mine.shelf) return
      const there = partsOf(text, value.version)
      const was = shelfOf(mine), here = shelfOf(now)
      let { room, shelf } = now
      const signsOut = was.shelfOwner !== null && here.shelfOwner === null
      const era = there && !signsOut ? there.kept.era ?? left?.kept.era : mine ? nanoid(8) : undefined
      let onto: KeptShelf | null = null
      if (there && goesOn(there.kept, was, here)) {
        if (now.room === mine?.room) room = there.room
        onto = there !== left && left && sameShelf(left.kept, there.kept) ? together(left.kept, there.kept) : there.kept
      } else if (left && left.kept.era === era && left.kept.shelfOwner === here.shelfOwner) {
        onto = left.kept // another person's is there: this one's goes on from where it was
      }
      let kept: KeptShelf = { ...here, marks: [], era }
      if (onto) {
        kept = { ...withChanges(onto, was, here), era }
        // Nobody else's work is there: it is as it is here, to the order of it.
        if (shelfText(onto) === mine?.shelf) kept = { ...kept, ...here }
        shelf = shelfText(kept)
      }
      leave(key, { room, shelf }, value.version, kept, text)
      mine = now
      written = value.version
    } catch { /* in-memory only */ }
  },
  removeItem(key) {
    try { localStorage.removeItem(key) } catch { /* storage unavailable */ }
  },
}

function leave(key: string, parts: Parts, version: number | undefined, kept: KeptShelf, there: string | null): void {
  const text = join(parts, version, kept)
  if (text !== there) localStorage.setItem(key, text)
  left = { ...parts, text, kept }
}

/**
 * Another tab has written. Where that went over something of the shelf this tab remembers, it is put back; the
 * room that is there stays. A tab writes only when something is missing, and what it then writes has all of
 * both: the others find nothing missing in it, so no two go on answering each other.
 */
function answer(): void {
  try {
    const there = partsOf(localStorage.getItem(KEPT_KEY), written)
    if (!there || there === left) return
    const own = shelfOf(mine)
    if (!goesOn(there.kept, own, own)) return
    if (!left || !sameShelf(left.kept, there.kept)) { left = there; return }
    const kept = together(left.kept, there.kept), shelf = shelfText(kept)
    if (shelf === there.shelf) left = { ...there, kept }
    else leave(KEPT_KEY, { room: there.room, shelf }, written, kept, there.text)
  } catch { /* in-memory only */ }
}
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEPT_KEY) answer() })
