/**
 * The room store's copy on the device (zustand's persist writes it after every set(), changed or not).
 *
 * The tabs of a browser share that one place, and each holds the whole store in its memory as it was when
 * the tab was opened. So a tab writes only what it has changed itself: the shelf of the user's own models
 * (whose it is and which made pieces are empty go with it) apart from the room, and of the shelf only the
 * entries it added, changed or took off. What another tab has written since stays. The room is one whole:
 * the walls of one with the furniture of another would be no room at all.
 */
import type { PersistStorage } from 'zustand/middleware'
import type { UserFurnitureEntry } from './types'

export interface Shelf { userFurniture: UserFurnitureEntry[]; emptyMade: string[]; shelfOwner: string | null }

export const KEPT_KEY = 'andoza-ai-room-draft'
const NO_SHELF: Shelf = { userFurniture: [], emptyMade: [], shelfOwner: null }

/** The two things that are kept, each as its text. */
interface Parts { room: string; shelf: string }
/** What this tab had to keep last, and what it left there or read: another tab's work may be in the latter. */
let mine: Parts | null = null
let left: (Parts & { text: string }) | null = null

function split(state: Partial<Shelf>): Parts {
  const { userFurniture = [], emptyMade = [], shelfOwner = null, ...room } = state
  return { room: JSON.stringify(room), shelf: JSON.stringify({ userFurniture, emptyMade, shelfOwner }) }
}

/** The text persist reads back. Put together from the two parts: the store is large, and written often. */
const join = ({ room, shelf }: Parts, version = 0) =>
  `{"state":{${[room, shelf].map((part) => part.slice(1, -1)).filter(Boolean).join(',')}},"version":${version}}`

/** What is there now, or null when it is nothing this version of the app can add to. */
function partsOf(there: string | null, version?: number): Parts | null {
  if (there === null) return null
  if (there === left?.text) return left
  try {
    const kept = JSON.parse(there)
    return kept?.state && (version === undefined || kept.version === version) ? split(kept.state) : null
  } catch { return null }
}

/** `onto` with what was added, changed and taken away between `from` and `to`. */
function withChanges<T>(onto: T[], from: T[], to: T[], id: (x: T) => string): T[] {
  const by = (list: T[]) => new Map(list.map((x) => [id(x), x]))
  const was = by(from), is = by(to), there = by(onto)
  const changed = (x: T) => !was.has(id(x)) || JSON.stringify(was.get(id(x))) !== JSON.stringify(x)
  return [
    ...onto.filter((x) => is.has(id(x)) || !was.has(id(x))).map((x) => { const now = is.get(id(x)); return now !== undefined && changed(now) ? now : x }),
    ...to.filter((x) => !was.has(id(x)) && !there.has(id(x))),
  ]
}

const idOf = (e: UserFurnitureEntry) => e.id
const itself = (id: string) => id
const shelfOf = (parts: Parts | null): Shelf => (parts ? JSON.parse(parts.shelf) : NO_SHELF)
/** Another person's shelf is not added to, and a sign-out leaves nothing there. */
const samePerson = (theirs: Shelf, owner: string | null) => theirs.shelfOwner === null || theirs.shelfOwner === owner

/**
 * What this tab did to its shelf (`was` to `here`), done to `theirs`.
 *
 * A piece made on /mebel that `theirs` has as empty, and whose version is a new one here, was filled again
 * since: it is on the shelf and not empty, though this tab may never have seen it so.
 */
function shelfWithChanges(theirs: Shelf, was: Shelf, here: Shelf): Shelf {
  const before = new Map(was.userFurniture.map((e) => [e.id, e.version]))
  const filled = here.userFurniture.filter((e) => theirs.emptyMade.includes(e.id) && e.version !== before.get(e.id))
  const userFurniture = withChanges(theirs.userFurniture, was.userFurniture, here.userFurniture, idOf)
  const there = new Set(userFurniture.map(idOf)), full = new Set(filled.map(idOf))
  return {
    userFurniture: [...userFurniture, ...filled.filter((e) => !there.has(e.id))],
    emptyMade: withChanges(theirs.emptyMade, was.emptyMade, here.emptyMade, itself).filter((id) => !full.has(id)),
    shelfOwner: here.shelfOwner ?? theirs.shelfOwner,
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
      mine = kept?.state ? split(kept.state) : null
      left = mine && { ...mine, text: text! }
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
      const next = { ...now }
      if (there && (there.room !== mine?.room || there.shelf !== mine.shelf)) {
        const theirs: Shelf = JSON.parse(there.shelf), here: Shelf = JSON.parse(now.shelf), was = shelfOf(mine)
        // A tab that was never told whose its shelf is (the wizard's, opened before the studio wrote it
        // down) is no sign-out: the one that was told goes on.
        const neverTold = was.shelfOwner === null && here.shelfOwner === null
        if (neverTold || samePerson(theirs, here.shelfOwner)) {
          if (now.room === mine?.room) next.room = there.room
          next.shelf = JSON.stringify(shelfWithChanges(theirs, was, here))
        }
      }
      const written = join(next, value.version)
      if (written !== text) localStorage.setItem(key, written)
      mine = now
      left = { ...next, text: written }
    } catch { /* in-memory only */ }
  },
  removeItem(key) {
    try { localStorage.removeItem(key) } catch { /* storage unavailable */ }
  },
}
