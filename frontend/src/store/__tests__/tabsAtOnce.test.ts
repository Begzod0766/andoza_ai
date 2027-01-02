/**
 * Two tabs of one browser that write at the same moment. Each is a process of its own: it has read the
 * device before the other's write got there, so its own goes over that one. Here the tabs are copies of
 * the store, and the browser between them is written out (`Browser`), as twoTabs.test.ts cannot have it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserFurnitureEntry } from '@/store/types'

const KEY = 'andoza-ai-room-draft'
const model = (id: string, over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry =>
  ({ id, name: id, emoji: '', blobId: id, modelPath: `blob:${id}`, scale: 1, sizeM: { w: 1, d: 1, h: 1 }, hasTextures: false, ...over })

/**
 * localStorage as Chromium has it. A tab reads and writes a copy of its own; what it wrote is on its way to
 * the browser, which puts all writes in one order and sends each to the other tabs with a `storage` event.
 * A copy with a write of its own still on its way is not written over by one that came before it.
 */
class Browser {
  text: string | null = null
  written = 0
  private at = 0
  private copies: Array<string | null> = []
  private hears: Array<(e: StorageEvent) => void> = []
  private way: Array<{ from: number; text: string | null }> = []
  private put(text: string | null) { this.copies[this.at] = text; this.way.push({ from: this.at, text }); this.written++ }
  readonly storage = {
    getItem: (key: string) => (key === KEY ? this.copies[this.at] : null),
    setItem: (key: string, text: string) => { if (key === KEY) this.put(text) },
    removeItem: (key: string) => { if (key === KEY) this.put(null) },
  }
  as<T>(tab: number, act: () => T): T { this.at = tab; return act() }
  /** A page of another version of the app, or none of ours at all: it reads and writes, and hears nothing. */
  page(hears: (e: StorageEvent) => void = () => {}): number { this.copies.push(this.text); return this.hears.push(hears) - 1 }

  async open() {
    vi.resetModules()
    const hears: Array<(e: StorageEvent) => void> = []
    const listen = vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, f: (e: Event) => void) => { if (type === 'storage') hears.push(f) }) as never)
    const n = this.page((e) => hears.forEach((f) => f(e)))
    this.at = n
    const { useRoomStore } = await import('@/store/roomStore')
    listen.mockRestore()
    const now = () => useRoomStore.getState()
    return {
      n, now,
      do: (act: (s: ReturnType<typeof now>) => void) => this.as(n, () => act(now())),
      shelf: (change: (own: { userFurniture: UserFurnitureEntry[]; emptyMade: string[] }) => object) => this.as(n, () => {
        const own = { userFurniture: now().userFurniture, emptyMade: now().emptyMade }
        now().setShelf({ ...own, shelfOwner: 'u1', ...change(own) })
      }),
      signOut: () => this.as(n, () => { this.storage.removeItem(KEY); now().resetRoom() }),
      close: () => { hears.length = 0 },
    }
  }
  /** All that is on its way gets there. `last`: whose write is the last one of those made at once. */
  settle({ last, heard = true }: { last?: number; heard?: boolean } = {}) {
    if (last !== undefined) this.way = [...this.way.filter((w) => w.from !== last), ...this.way.filter((w) => w.from === last)]
    const enough = this.way.length + 50
    for (let sent = 0; this.way.length; sent++) {
      if (sent > enough) throw new Error('the tabs answer each other for ever')
      const { from, text } = this.way.shift()!
      this.text = text
      this.copies.forEach((_, tab) => {
        if (tab === from) return
        if (!this.way.some((w) => w.from === tab)) this.copies[tab] = text
        if (heard) this.as(tab, () => this.hears[tab](new StorageEvent('storage', { key: KEY, newValue: text })))
      })
    }
  }
  kept() { return JSON.parse(this.text!).state }
  shelf(): string[] { return this.kept().userFurniture.map((e: UserFurnitureEntry) => e.id) }
}
type Tab = Awaited<ReturnType<Browser['open']>>

let web: Browser, a: Tab, b: Tab
beforeEach(async () => {
  web = new Browser()
  vi.stubGlobal('localStorage', web.storage)
  const first = await web.open()
  first.shelf(() => ({ userFurniture: [model('old'), model('m', { version: 1, mebelPart: 'floor' })] }))
  web.settle()
  a = await web.open()
  b = await web.open()
})
afterEach(() => vi.unstubAllGlobals())

describe('two writes at the same moment', () => {
  it('a part put on the shelf under the other\'s edit of the room is on the device at once, and so is that edit', () => {
    a.do((s) => s.addUserFurniture(model('part')))
    b.do((s) => s.setCeilingHeight(2880))
    web.settle({ last: b.n })
    expect([web.shelf(), web.kept().ceilingHeight]).toEqual([['old', 'm', 'part'], 2880])
  })

  it('keeps the room edit too when the shelf-only write arrives last', () => {
    for (let i = 1; i <= 8; i++) {
      a.do((s) => s.addUserFurniture(model(`part${i}`)))
      b.do((s) => s.setCeilingHeight(2800 + i))
      web.settle({ last: a.n })
      expect(web.kept().ceilingHeight).toBe(2800 + i)
      expect(web.shelf()).toHaveLength(i + 2)
    }
  })

  it('eight times over, from either side: all the parts are there', () => {
    for (let i = 0; i < 8; i++) {
      a.do((s) => s.addUserFurniture(model(`a${i}`)))
      b.do((s) => (i % 2 ? s.addUserFurniture(model(`b${i}`)) : s.setCeilingHeight(2700 + i)))
      web.settle({ last: i % 3 ? b.n : a.n })
    }
    expect(web.shelf().sort()).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'b1', 'b3', 'b5', 'b7', 'm', 'old'])
  })

  it('is put right by the next edit where the tab heard nothing of it', () => {
    a.do((s) => s.addUserFurniture(model('part')))
    b.do((s) => s.setCeilingHeight(2880))
    web.settle({ last: b.n, heard: false })
    expect(web.shelf()).toEqual(['old', 'm'])
    a.do((s) => s.setWizardStep(3))
    web.settle({ heard: false })
    expect(web.shelf()).toEqual(['old', 'm', 'part'])
  })

  it('what was taken off, changed or emptied stays so', () => {
    a.do((s) => s.removeUserFurniture('old'))
    b.do((s) => s.setCeilingHeight(2880))
    web.settle({ last: b.n })
    expect(web.shelf()).toEqual(['m'])

    b.do((s) => s.addUserFurniture(model('part')))
    web.settle()
    b.do((s) => s.setUserFurniturePrice('part', 500))
    a.do((s) => s.setCeilingHeight(2890))
    web.settle({ last: a.n })
    expect(web.kept().userFurniture[1]).toMatchObject({ id: 'part', priceUzs: 500 })

    a.shelf((own) => ({ userFurniture: own.userFurniture.filter((e) => e.id !== 'm'), emptyMade: ['m'] }))
    b.do((s) => s.setCeilingHeight(2900))
    web.settle({ last: b.n })
    expect([web.shelf(), web.kept().emptyMade]).toEqual([['part'], ['m']])
    b.do((s) => s.setCeilingHeight(2910)) // that one has it on its own shelf still
    web.settle()
    expect([web.shelf(), web.kept().emptyMade]).toEqual([['part'], ['m']])
  })

  it('what was taken off and had again is there, whoever goes on', () => {
    a.do((s) => s.removeUserFurniture('old'))
    web.settle()
    a.do((s) => s.addUserFurniture(model('old', { name: 'yana' })))
    web.settle()
    b.do((s) => s.setCeilingHeight(2880))
    a.do((s) => s.setWizardStep(2))
    web.settle({ last: b.n })
    expect(web.kept().userFurniture.map((e: UserFurnitureEntry) => [e.id, e.name])).toEqual([['m', 'm'], ['old', 'yana']])
  })

  it('a tab that is only open answers nothing, and no two go on answering each other', () => {
    web.written = 0
    a.do((s) => s.setCeilingHeight(2880))
    web.settle()
    expect(web.written).toBe(1)
    a.do((s) => s.addUserFurniture(model('pa')))
    b.do((s) => s.addUserFurniture(model('pb')))
    web.settle({ last: b.n })
    // The two edits, and one answer each from the two tabs that knew of `pa`.
    expect([web.shelf(), web.written]).toEqual([['old', 'm', 'pb', 'pa'], 1 + 2 + 2])
  })
})

/** A page of the version before: all that is in its memory, over what is there. */
const writes = (page: number, state: object) => { web.as(page, () => web.storage.setItem(KEY, JSON.stringify({ state, version: 3 }))); web.settle() }

describe('a made piece, empty and filled again', () => {
  const m = (version: number) => model('m', { version, mebelPart: 'floor' })
  const empties = (tab: Tab, id: string) => tab.shelf((own) => ({ userFurniture: own.userFurniture.filter((e) => e.id !== id), emptyMade: [id] }))

  it('converges when two tabs empty different pieces together', () => {
    a.shelf(() => ({ userFurniture: [model('old')], emptyMade: ['m'], emptyVersions: { m: 2 } }))
    b.shelf(() => ({ emptyMade: ['other'], emptyVersions: { other: 5 } }))
    web.settle()
    expect(web.kept().emptyVersions).toEqual({ m: 2, other: 5 })
    expect(web.shelf()).toEqual(['old'])
  })

  it.each(['empty', 'refilled'])('keeps a newer upload even when the %s reply writes last', (last) => {
    a.shelf(() => ({ userFurniture: [model('old')], emptyMade: ['m'], emptyVersions: { m: 2 } }))
    b.shelf(() => ({ userFurniture: [model('old'), m(3)] }))
    web.settle({ last: last === 'empty' ? a.n : b.n })
    expect(web.kept().userFurniture.find((e: UserFurnitureEntry) => e.id === 'm')?.version).toBe(3)
    expect(web.kept().emptyMade).toEqual([])
    expect(web.kept().emptyVersions).toBeUndefined()
  })

  it('is on the shelf and not empty, though the others remember it so', () => {
    empties(a, 'm')
    web.settle()
    expect([web.shelf(), web.kept().emptyMade]).toEqual([['old'], ['m']])
    b.shelf((own) => ({ userFurniture: own.userFurniture.map((e) => (e.id === 'm' ? m(3) : e)) }))
    web.settle()
    a.do((s) => s.setCeilingHeight(2880))
    web.settle()
    expect([web.shelf(), web.kept().emptyMade]).toEqual([['old', 'm'], []])
  })

  it('one that only the other tab has on its shelf is off it all the same', () => {
    b.do((s) => s.addUserFurniture(model('m2', { version: 1, mebelPart: 'wall' })))
    web.settle()
    empties(a, 'm2')
    web.settle()
    expect([web.shelf(), web.kept().emptyMade]).toEqual([['old', 'm'], ['m2']])
  })
})

it('one tab alone keeps its shelf as it is, to the order of it', () => {
  a.shelf((own) => ({ userFurniture: [model('new'), ...[...own.userFurniture].reverse()] }))
  web.settle()
  expect(web.shelf()).toEqual(['new', 'm', 'old'])
})

describe('a tab of the version before, which writes all it has in its memory', () => {
  it('leaves the new one\'s part, and brings back nothing it took off', () => {
    const before = web.text!
    const old = web.page()
    a.do((s) => s.addUserFurniture(model('part')))
    a.do((s) => s.removeUserFurniture('old'))
    web.settle()
    const write = (ceilingHeight: number) => writes(old, { ...JSON.parse(before).state, ceilingHeight })
    write(2880)
    expect([web.shelf(), web.kept().ceilingHeight]).toEqual([['m', 'part'], 2880])
    b.do((s) => s.setWizardStep(3))
    write(2890)
    a.do((s) => s.setWizardStep(4))
    web.settle()
    expect([web.shelf().sort(), web.kept().wizardStep]).toEqual([['m', 'part'], 4])
  })

  it('and when it was never told whose the shelf is', () => {
    const state = { ...web.kept(), shelfOwner: null }
    const old = web.page()
    a.do((s) => s.addUserFurniture(model('part')))
    web.settle()
    writes(old, state)
    expect([web.shelf(), web.kept().shelfOwner]).toEqual([['old', 'm', 'part'], 'u1'])
  })

  it('its sign-out stands, and so does what is there when the same person is back', () => {
    const state = web.kept()
    const old = web.page()
    writes(old, { ...state, userFurniture: [], shelfOwner: null })
    expect([web.shelf(), web.kept().shelfOwner]).toEqual([[], null])
    writes(old, { ...state, userFurniture: [model('again')] })
    a.do((s) => s.setWizardStep(4))
    web.settle()
    expect(web.shelf()).toEqual(['again'])
  })

  it('another person\'s shelf is not added to by a tab that was never told whose its own is', async () => {
    const state = web.kept()
    web = new Browser()
    vi.stubGlobal('localStorage', web.storage)
    writes(web.page(), { ...state, shelfOwner: null })
    await web.open() // told nothing, but it sees all that comes by
    const told = await web.open()
    told.shelf((own) => ({ userFurniture: [...own.userFurniture, model('part')] }))
    web.settle()
    expect([web.shelf(), web.kept().shelfOwner]).toEqual([['old', 'm', 'part'], 'u1'])
    writes(web.page(), { ...state, userFurniture: [model('hers')], shelfOwner: 'u2' })
    expect([web.shelf(), web.kept().shelfOwner]).toEqual([['hers'], 'u2'])
  })
})

describe('a sign-out in the one tab', () => {
  const signIn = (tab: Tab, id: string) => tab.do((s) => s.setShelf({ userFurniture: [model(`of-${id}`)], emptyMade: [], shelfOwner: id }))

  it('is not answered by the other, which has the shelf still, nor undone by its next edit', () => {
    b.do((s) => s.addUserFurniture(model('part')))
    web.settle()
    a.signOut()
    web.settle()
    expect([web.shelf(), web.kept().shelfOwner]).toEqual([[], null])
    b.do((s) => s.setCeilingHeight(2880))
    web.settle()
    expect(web.shelf()).toEqual([])
  })

  it('nor when the other wrote just before the last of it', () => {
    web.as(a.n, () => web.storage.removeItem(KEY))
    web.settle()
    b.do((s) => s.setCeilingHeight(2880))
    web.settle()
    a.do((s) => s.resetRoom())
    web.settle()
    b.do((s) => s.setWizardStep(2))
    web.settle()
    expect(web.shelf()).toEqual([])
  })

  it('nor when somebody signs in again: the other person, or the same one', async () => {
    for (const id of ['u2', 'u1']) {
      const c = await web.open(), d = await web.open()
      c.do((s) => s.setShelf({ userFurniture: [model('part')], emptyMade: [], shelfOwner: 'u1' }))
      web.settle()
      d.do((s) => s.setShelf({ userFurniture: [model('part')], emptyMade: [], shelfOwner: 'u1' }))
      web.settle()
      d.signOut()
      signIn(d, id)
      web.settle({ heard: false }) // not even heard of yet
      c.do((s) => s.setWizardStep(5))
      web.settle()
      if (id === 'u1') expect([web.shelf(), web.kept().shelfOwner]).toEqual([['of-u1'], 'u1'])
      d.do((s) => s.setWizardStep(6))
      web.settle()
      expect([web.shelf(), web.kept().shelfOwner]).toEqual([[`of-${id}`], id])
    }
  })
})

describe('the tab of the person before, left open, which writes its own shelf over the next one\'s', () => {
  const owner = () => [web.shelf(), web.kept().shelfOwner]

  for (const heard of [true, false]) {
    it(`costs the next person no part, ${heard ? 'and it is back at once' : 'also where nobody heard of it'}`, async () => {
      const go = () => web.settle({ heard })
      const u2 = await web.open()
      u2.signOut()
      u2.do((s) => s.setShelf({ userFurniture: [model('hers')], emptyMade: [], shelfOwner: 'u2' }))
      go()
      const too = await web.open()
      too.do((s) => s.addUserFurniture(model('part')))
      go()
      a.do((s) => s.setCeilingHeight(2880))
      go()
      expect(owner()).toEqual([['old', 'm'], 'u1'])
      // She opens one more: what is there is not hers, so it begins with what the server has.
      const more = await web.open()
      more.do((s) => s.setShelf({ userFurniture: [model('hers')], emptyMade: [], shelfOwner: 'u2' }))
      go()
      if (!heard) { too.do((s) => s.setWizardStep(3)); go() }
      expect(owner()).toEqual([['hers', 'part'], 'u2'])
    })
  }

  /** Two tabs of hers; the one has put a part on the shelf, which the other heard of, and is closed. */
  async function partOfAClosedTab() {
    const u2 = await web.open(), too = await web.open()
    u2.signOut()
    web.settle()
    for (const t of [u2, too]) { t.do((s) => s.setShelf({ userFurniture: [model('hers')], emptyMade: [], shelfOwner: 'u2' })); web.settle() }
    too.do((s) => s.addUserFurniture(model('part')))
    web.settle()
    return { u2, too }
  }

  it('her next edit brings back all of hers, whatever version the old tab is of', async () => {
    const old = web.page(), state = web.kept()
    const { u2, too } = await partOfAClosedTab()
    too.close()
    a.do((s) => s.setCeilingHeight(2880))
    web.settle()
    u2.do((s) => s.setWizardStep(3))
    web.settle()
    expect(owner()).toEqual([['hers', 'part'], 'u2'])
    writes(old, state)
    u2.do((s) => s.setWizardStep(4))
    web.settle()
    expect(owner()).toEqual([['hers', 'part'], 'u2'])
  })

  it('but not once she has signed out', async () => {
    const { u2, too } = await partOfAClosedTab()
    too.signOut()
    too.do((s) => s.setShelf({ userFurniture: [model('his')], emptyMade: [], shelfOwner: 'u1' }))
    web.settle({ heard: false })
    u2.do((s) => s.setWizardStep(3))
    web.settle()
    expect(owner()).toEqual([['hers'], 'u2']) // what is in that tab's own memory, as ever
  })
})

describe('the record of what was taken off', () => {
  it('has an end, and no tab answers for ever for it', () => {
    for (let i = 0; i < 260; i++) a.do((s) => { s.addUserFurniture(model(`x${i}`)); s.removeUserFurniture(`x${i}`) })
    web.settle()
    expect(JSON.parse(web.text!).marks.length).toBeLessThanOrEqual(200)
    expect(web.shelf()).toEqual(['old', 'm'])
    b.do((s) => s.removeUserFurniture('old'))
    a.do((s) => s.setWizardStep(4))
    web.settle({ last: a.n })
    expect(web.shelf()).toEqual(['m'])
  })

  it('what was taken off longest ago is taken off again, and the tab that never knew is told so', async () => {
    const before = web.kept()
    web = new Browser()
    vi.stubGlobal('localStorage', web.storage)
    writes(web.page(), before)
    const only = await web.open()
    only.do((s) => s.removeUserFurniture('old'))
    for (let i = 0; i < 450; i++) only.do((s) => { s.addUserFurniture(model(`x${i}`)); s.removeUserFurniture(`x${i}`) })
    web.settle()
    await web.open()
    writes(web.page(), before)
    expect(web.shelf()).toEqual(['m'])
  })

  it('a device where nothing was taken off or changed has none', () => {
    a.do((s) => s.addUserFurniture(model('part')))
    web.settle()
    expect(Object.keys(JSON.parse(web.text!))).toEqual(['state', 'version'])
  })
})

describe('any order of writes, three tabs', () => {
  it('loses nothing, brings back nothing that was taken off, and comes to an end', async () => {
    for (let seed = 1; seed <= 12; seed++) {
      let x = seed * 2654435761 >>> 0
      const r = (n: number) => { x = (Math.imul(x ^ (x >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return x % n }
      web = new Browser()
      vi.stubGlobal('localStorage', web.storage)
      const tabs = [await web.open()]
      tabs[0].shelf(() => ({ userFurniture: [model('s0'), model('s1')] }))
      web.settle()
      tabs.push(await web.open(), await web.open())
      for (const t of tabs) t.shelf(() => ({}))
      web.settle()
      const there = new Set(['s0', 's1'])
      for (let i = 0; i < 40; i++) {
        for (let k = r(3); k >= 0; k--) {
          const t = tabs[r(3)], own = t.now().userFurniture.map((e) => e.id)
          const what = r(5), id = own[r(own.length || 1)]
          if (what < 2) { t.do((s) => s.addUserFurniture(model(`p${i}-${k}`))); there.add(`p${i}-${k}`) }
          else if (what === 2 && id) { t.do((s) => s.removeUserFurniture(id)); there.delete(id) }
          else if (what === 3 && id) t.do((s) => s.setUserFurniturePrice(id, i))
          else t.do((s) => s.setCeilingHeight(2500 + i * 10 + k))
        }
        web.settle({ last: r(3) })
        expect([seed, i, web.shelf().sort()]).toEqual([seed, i, [...there].sort()])
      }
    }
  }, 60_000)
})
