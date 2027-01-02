/**
 * One room open in several tabs of one browser (Codex's check of 2027-01-02, finding 2). Its unsaved copy had
 * one key for them all: a save of one tab removed what another one had not managed to save.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeLocks } from './fakeLocks'

type Draft = import('@/lib/roomDraft').RoomDraft
type Lib = typeof import('@/lib/roomDraft') & { thisTab: string; leave(): void }

const T0 = '2027-01-02T09:00:00.000000+00:00'
const ceiling = (ceilingHeight: number) => ({ name: 'Oshxona', state: { ceilingHeight } })
const SERVER = { id: 'r1', name: 'Oshxona', state: { ceilingHeight: 2700 }, updated_at: T0 }
const LATER = Date.parse(T0) + 60_000

let locks: ReturnType<typeof fakeLocks>

/** Another page load: a second tab, a duplicated one, or the same one reloaded. With the room open, until it is left. */
async function openTab(): Promise<Lib> {
  vi.resetModules()
  const { thisTab, showRoomOpen } = await import('@/lib/openTabs')
  return { ...(await import('@/lib/roomDraft')), thisTab, leave: showRoomOpen('r1') }
}
const settle = () => new Promise((r) => setTimeout(r, 0))

/** What opening the room in `tab` offers. */
async function offered(tab: Lib, copy: typeof SERVER | null = SERVER, user = 'u1') {
  let draft: Draft | null = null
  tab.offerRoomDraft(user, 'r1', copy, (d) => { draft = d })
  await new Promise((r) => setTimeout(r, 0))
  return draft as Draft | null
}
const ceilingOf = (d: Draft | null) => (d?.payload.state as { ceilingHeight?: number } | undefined)?.ceilingHeight

beforeEach(() => { localStorage.clear(); locks = fakeLocks() })
afterEach(() => { locks.remove(); vi.restoreAllMocks() })

describe('a tab clears only what it wrote itself', () => {
  it("another tab's save leaves this one's edits, which are offered once it is closed", async () => {
    const a = await openTab()
    const b = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    b.writeRoomDraft('u1', 'r1', T0, ceiling(2860), { editedAt: LATER + 5 })
    b.clearRoomDraft('u1', 'r1', LATER + 5)
    expect(b.readRoomDraft('u1', 'r1')).toBeNull()
    expect(ceilingOf(a.readRoomDraft('u1', 'r1'))).toBe(3170)
    locks.close(a.thisTab)
    expect(ceilingOf(await offered(await openTab()))).toBe(3170)
  })

  it('an edit of one tab is not written over by one of another', async () => {
    const a = await openTab()
    const b = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    b.writeRoomDraft('u1', 'r1', T0, ceiling(2860), { editedAt: LATER + 5 })
    expect([a, b].map((t) => ceilingOf(t.readRoomDraft('u1', 'r1')))).toEqual([3170, 2860])
  })

  it('a refused save marks its own copy only', async () => {
    const a = await openTab()
    const b = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170))
    b.writeRoomDraft('u1', 'r1', T0, ceiling(2860))
    b.markRoomDraft('u1', 'r1', { conflict: true })
    expect([a, b].map((t) => !!t.readRoomDraft('u1', 'r1')?.conflict)).toEqual([false, true])
  })
})

describe('what a room opened offers', () => {
  it('not the copy of a tab still open', async () => {
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    const b = await openTab() // also a duplicate of `a`
    expect(await offered(b)).toBeNull()
    expect(await offered(b, null)).toBeNull() // offline
    expect(ceilingOf(a.readRoomDraft('u1', 'r1'))).toBe(3170)
  })

  it('that of a tab open still which has left the room', async () => {
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    a.leave()
    await settle()
    const b = await openTab()
    expect(ceilingOf(await offered(b))).toBe(3170)
  })

  it('not that of a page brought back from the browser\'s memory, until it has left the room', async () => {
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    window.dispatchEvent(new Event('pagehide'))
    await settle()
    expect(locks.open()).toEqual([])
    window.dispatchEvent(new Event('pageshow'))
    expect(locks.open()).toEqual([])
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(await offered(await openTab())).toBeNull()
    a.leave()
    await settle()
    expect(ceilingOf(await offered(await openTab()))).toBe(3170)
  })

  it('this tab\'s own at once, the page left and opened again', async () => {
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    const offer = vi.fn()
    a.offerRoomDraft('u1', 'r1', SERVER, offer)
    expect(offer).toHaveBeenCalledTimes(1)
  })

  it('what the tab had before it was reloaded', async () => {
    const before = await openTab()
    before.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    window.dispatchEvent(new Event('pagehide'))
    await new Promise((r) => setTimeout(r, 0))
    expect(ceilingOf(await offered(await openTab()))).toBe(3170)
  })

  it('several left: this tab\'s own first, then the newest, one after another', async () => {
    const [a, b, c] = [await openTab(), await openTab(), await openTab()]
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3100), { editedAt: LATER + 1 })
    b.writeRoomDraft('u1', 'r1', T0, ceiling(3200), { editedAt: LATER + 2 })
    c.writeRoomDraft('u1', 'r1', T0, ceiling(3000), { editedAt: LATER })
    locks.close(a.thisTab); locks.close(b.thisTab)
    const seen: (number | undefined)[] = []
    for (let d = await offered(c); d; d = await offered(c)) { seen.push(ceilingOf(d)); c.dropRoomDraft(d) }
    expect(seen).toEqual([3000, 3200, 3100])
  })

  it('a copy left under the old key, from before there was one per tab', async () => {
    localStorage.setItem('andoza-ai-room-draft:u1:r1', JSON.stringify({
      v: 1, userId: 'u1', roomId: 'r1', isDirty: true, baseUpdatedAt: T0, editedAt: LATER, payload: ceiling(3170),
    }))
    const a = await openTab()
    const d = await offered(a)
    expect(ceilingOf(d)).toBe(3170)
    a.clearRoomDraft('u1', 'r1') // a save of this tab says nothing of it
    expect(localStorage.getItem('andoza-ai-room-draft:u1:r1')).not.toBeNull()
    a.dropRoomDraft(d!)
    expect(localStorage.getItem('andoza-ai-room-draft:u1:r1')).toBeNull()
  })

  it('in a browser that cannot tell which tabs are open: any, as before', async () => {
    locks.remove()
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER })
    expect(ceilingOf(await offered(await openTab()))).toBe(3170)
  })

  it('nothing the server has: those copies go, those of other rooms and accounts stay', async () => {
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(2700), { editedAt: LATER })
    a.writeRoomDraft('u1', 'r2', T0, ceiling(2700), { editedAt: LATER })
    a.writeRoomDraft('u2', 'r1', T0, ceiling(2700), { editedAt: LATER })
    locks.close(a.thisTab)
    expect(await offered(await openTab())).toBeNull()
    expect(a.readRoomDraft('u1', 'r1')).toBeNull()
    expect(a.readRoomDraft('u1', 'r2')).not.toBeNull()
    expect(a.readRoomDraft('u2', 'r1')).not.toBeNull()
  })
})

describe('a copy the server was seen to have', () => {
  it('goes, and is not asked about once the room has been changed on from it', async () => {
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER }) // sent as the page closed, and never heard of
    locks.close(a.thisTab)
    const b = await openTab()
    b.dropSavedDrafts('u1', { ...SERVER, state: { ceilingHeight: 3170 } })
    expect(await offered(b, { ...SERVER, state: { ceilingHeight: 2500 } })).toBeNull()
  })

  it('one it does not have stays, as does this tab\'s own, which its save clears', async () => {
    const a = await openTab()
    const b = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170))
    b.writeRoomDraft('u1', 'r1', T0, ceiling(2700))
    b.dropSavedDrafts('u1', SERVER)
    expect([a, b].map((t) => ceilingOf(t.readRoomDraft('u1', 'r1')))).toEqual([3170, 2700])
  })
})

describe('the copy of a closed tab restored here', () => {
  const left = async () => {
    const a = await openTab()
    a.writeRoomDraft('u1', 'r1', T0, ceiling(3170), { editedAt: LATER, apartmentId: 'apt' })
    locks.close(a.thisTab)
    return a
  }
  const bodies = () => Object.keys(localStorage).filter((k) => k.startsWith('andoza-ai-room-draft:u1:r1'))

  it('is this tab\'s from then on: its save clears it, and it is not offered again', async () => {
    const a = await left()
    const b = await openTab()
    expect(b.takeRoomDraft((await offered(b))!, T0)).toBe(true)
    expect(a.readRoomDraft('u1', 'r1')).toBeNull()
    expect(b.readRoomDraft('u1', 'r1')).toMatchObject({ editedAt: LATER, apartmentId: 'apt', payload: ceiling(3170) })
    b.clearRoomDraft('u1', 'r1', LATER)
    expect(bodies()).toEqual([])
  })

  it('with room for one copy only on the device: moved all the same', async () => {
    await left()
    const b = await openTab()
    const d = (await offered(b))!
    const set = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (bodies().some((other) => other !== k)) throw new DOMException('full', 'QuotaExceededError')
      set.call(this, k, v)
    })
    expect(b.takeRoomDraft(d, T0)).toBe(true)
    expect(ceilingOf(b.readRoomDraft('u1', 'r1'))).toBe(3170)
  })

  it('that will not be written again at all: it stays where it was', async () => {
    const a = await left()
    const b = await openTab()
    const d = (await offered(b))!
    const set = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (k.endsWith(b.thisTab)) throw new DOMException('full', 'QuotaExceededError')
      set.call(this, k, v)
    })
    expect(b.takeRoomDraft(d, T0)).toBe(false)
    expect(ceilingOf(a.readRoomDraft('u1', 'r1'))).toBe(3170)
  })
})

it('a sign-out, and a sign-in as someone else, find the copies of every tab', async () => {
  const a = await openTab()
  a.writeRoomDraft('u1', 'r1', T0, ceiling(3170))
  const b = await openTab()
  b.writeRoomDraft('u1', 'r1', T0, ceiling(2860))
  b.clearAllRoomDrafts()
  expect([a, b].map((t) => t.readRoomDraft('u1', 'r1'))).toEqual([null, null])

  a.claimRoomDrafts('u1')
  a.writeRoomDraft('u1', 'r1', T0, ceiling(3170))
  expect(b.claimRoomDrafts('u2')).toBe(true)
  expect(a.readRoomDraft('u1', 'r1')).toBeNull()
})
