import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import { FakeMebelServer } from '@/pages/mebel/fakeMebelServer'
import type { MebelProject } from '@/lib/api'
import type { ProjectSaver } from '../projectSaver'

/*
 * One project open in two tabs: each has its own copy of the modules, and they share the device's storage.
 * Edits dropped in one tab leave a copy kept there (MebelDraft.kept), and the other tab may remove that record:
 * it typed the dropped size again and saved it, or only took the record over as it was opened.
 */
const load = async () => {
  vi.resetModules()
  const [saver, api, drafts, left] = await Promise.all(
    [import('../projectSaver'), import('@/lib/api'), import('../projectDraft'), import('../leftEdits')])
  return { ...saver, ...api, ...drafts, ...left }
}
type Tab = Awaited<ReturnType<typeof load>>
let one: Tab
let two: Tab
beforeAll(async () => { one = await load(); two = await load() })

let server: FakeMebelServer
let base: FurnitureProject
let pages: Page[]
const wide = (w: number): FurnitureProject => ({ ...base, cabinets: [{ ...base.cabinets[0], width: w }] })
const widthOf = (p: { data: FurnitureProject }) => p.data.cabinets[0].width
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)

interface Page { saver: ProjectSaver; width: number; type(w: number): void; drop(): void; leave(): void }
/** The project opened in a tab, as useMebelProject does it. */
async function open(tab: Tab): Promise<Page> {
  const copy: MebelProject = await tab.getMebelProject('p1')
  const saver = tab.createProjectSaver({
    id: 'p1', userId: 'u1', copy, onSaved: () => {},
    onTheirs: (theirs) => { if (saver.noteCopy(theirs)) page.width = widthOf(theirs) },
  })
  const left = tab.editsLeft('u1', 'p1', copy)
  const page: Page = {
    saver,
    width: widthOf((left?.goOn ? null : saver.keepOn()) ?? copy),
    type(w) { page.width = w; saver.edit(wide(w), true) },
    drop() { saver.drop(left!.draft) },
    leave() { saver.stop() },
  }
  if (left?.goOn) { saver.takeOver(left.draft); page.type(widthOf(left.draft)) }
  saver.start()
  pages.push(page)
  return page
}
const screen = ({ saver, width }: Page) => [width, saver.state()]
/** Saves fail, while the project can be read. */
let down = false
/** The connection breaks during the next save of that size: the page hears of a failure, and the server takes
 *  it so long after that. */
const landsLate = (w: number, ms: number) => {
  vi.stubGlobal('fetch', async (input: RequestInfo, init: RequestInit = {}) => {
    const sent = init.method === 'PUT' && widthOf(JSON.parse(String(init.body)) as { data: FurnitureProject })
    if (sent !== w) return server.fetch(input, init)
    vi.stubGlobal('fetch', server.fetch)
    setTimeout(() => {
      const was = down
      down = false
      void server.fetch(input, { ...init, signal: null })
      down = was
    }, ms)
    throw new TypeError('Failed to fetch')
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  pages = []
  server = new FakeMebelServer()
  base = newProject('Oshxona')
  server.add('p1', base)
  down = false
  server.intercept = (method) => (down && method === 'PUT' ? Promise.reject(new TypeError('Failed to fetch')) : undefined)
  vi.stubGlobal('fetch', server.fetch)
})
afterEach(async () => {
  pages.forEach((p) => p.leave())
  await tick(60_000)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// saver-705c-1
describe('a size is dropped in tab 2 while tab 1\'s own save of it, typed before that, is on its way', () => {
  const dropped = async () => {
    server.saveTakes = 5000
    const first = await open(one)
    first.type(701)
    await tick(1100)
    const second = await open(two)
    expect(second.width).toBe(600)
    second.drop()
    return { first, second }
  }

  it('tab 1 hears that it is saved: the copy kept in tab 2 goes over it all the same', async () => {
    const { first, second } = await dropped()
    await tick(4950)
    expect([server.width('p1'), ...screen(first)]).toEqual([701, 701, 'saved'])
    await tick(60_000)
    expect([server.width('p1'), ...screen(second), two.readKeptCopies('u1', 'p1')]).toEqual([600, 600, 'saved', []])
  })

  it('and so it does when tab 2 was left before that, and is opened again', async () => {
    const { second } = await dropped()
    second.leave()
    await tick(10_000)
    expect(server.width('p1')).toBe(701)
    const next = await open(two)
    expect(next.width).toBe(600)
    await tick(60_000)
    expect([server.width('p1'), ...screen(next)]).toEqual([600, 600, 'saved'])
  })
})

/** 701 typed in tab 1, left, and dropped there as it is opened again. Its save lands after that, and the
 *  copy kept fails to go over it. */
const keptInOne = async (ms = 10_000) => {
  const first = await open(one)
  landsLate(701, ms)
  first.type(701)
  await tick(1100)
  down = true
  first.leave()
  await tick(1000)
  const page = await open(one)
  page.drop()
  await tick(1000)
  return page
}
const landed = async (page: Page) => {
  await tick(10_000)
  expect([server.width('p1'), page.width]).toEqual([701, 600])
}

// saver-705c-2
describe('the project is only opened in tab 2 while the copy kept in tab 1 waits to be saved', () => {
  it('both tabs stay at the copy kept', async () => {
    const first = await keptInOne()
    await landed(first)
    const second = await open(two)
    await tick(9000) // tab 1 is the first to try again
    down = false
    await tick(60_000)
    expect([server.width('p1'), ...screen(first), ...screen(second)]).toEqual([600, 600, 'saved', 600, 'saved'])
    expect(two.readKeptCopies('u1', 'p1')).toEqual([])
  })

  it('also when tab 2 is closed before its save', async () => {
    const first = await keptInOne()
    await landed(first)
    const second = await open(two)
    await tick(3000)
    second.leave()
    await tick(1000)
    down = false
    await tick(60_000)
    expect([server.width('p1'), ...screen(first)]).toEqual([600, 600, 'saved'])
    expect(one.readKeptCopies('u1', 'p1')).toEqual([])
  })
})

// saver-705b-2
describe('the dropped size is typed again in tab 2, and saved there', () => {
  const typedAgain = async () => {
    const first = await keptInOne()
    await landed(first)
    const second = await open(two)
    await tick(100)
    second.type(701)
    down = false
    await tick(1100)
    down = true
    expect([server.width('p1'), ...screen(second)]).toEqual([701, 701, 'saved'])
    return { first, second }
  }

  it('tab 1 takes it', async () => {
    const { first } = await typedAgain()
    down = false
    await tick(60_000)
    expect([server.width('p1'), ...screen(first)]).toEqual([701, 701, 'saved'])
  })

  it('and so it does with a later size dropped in tab 2, which keeps that one', async () => {
    const { first, second } = await typedAgain()
    second.type(702)
    await tick(1100)
    second.leave()
    await tick(1000)
    const next = await open(two)
    expect(next.width).toBe(701)
    next.drop()
    await tick(1000)
    next.leave()
    expect(two.readKeptCopies('u1', 'p1').map(widthOf)).toEqual([701])
    down = false
    await tick(60_000)
    expect([server.width('p1'), ...screen(first)]).toEqual([701, 701, 'saved'])
  })
})

it('a size is dropped in each tab, and tab 2 is opened again: neither comes back', async () => {
  const other = await open(two)
  down = true
  other.type(702)
  await tick(1100)
  other.leave()
  await tick(500) // its last save has failed: opened before that, the tab goes on from 702 by itself
  const second = await open(two)
  const first = await keptInOne()
  second.drop()
  await tick(1000)
  second.leave()
  await tick(500)
  expect(two.readKeptCopies('u1', 'p1')).toHaveLength(2)
  const last = await open(two)
  await landed(first)
  down = false
  await tick(60_000)
  expect([server.width('p1'), ...screen(first), ...screen(last)]).toEqual([600, 600, 'saved', 600, 'saved'])
})

it('a size is dropped while the copy kept in place of another is on its way: the device knows of both', async () => {
  const other = await open(two)
  down = true
  other.type(701)
  await tick(1100)
  const page = await open(one)
  page.drop()
  await tick(500)
  page.leave()
  other.type(702)
  await tick(1100)
  // The copy kept takes long to send, and is lost.
  vi.stubGlobal('fetch', async (input: RequestInfo, init: RequestInit = {}) => {
    if (init.method !== 'PUT' || widthOf(JSON.parse(String(init.body)) as { data: FurnitureProject }) !== 600) return server.fetch(input, init)
    await new Promise((r) => { setTimeout(r, 8000) })
    throw new TypeError('Failed to fetch')
  })
  const first = await open(one)
  first.drop()
  down = false
  await other.saver.saveNow()
  expect([server.width('p1'), ...screen(other)]).toEqual([702, 702, 'saved'])
  other.leave()
  await tick(500)
  const last = await open(two)
  expect([first.width, last.width]).toEqual([600, 600])
  vi.stubGlobal('fetch', server.fetch)
  await tick(60_000)
  expect([server.width('p1'), ...screen(first), ...screen(last)]).toEqual([600, 600, 'saved', 600, 'saved'])
})

/** Saves of that size are lost: on their way (`landed`: the server has taken them), until `down` is put back. */
const loses = (w: number, { landed = false } = {}) => {
  server.intercept = (method, _path, body) => {
    if (method !== 'PUT' || widthOf(body) !== w) return
    if (!landed) return Promise.reject(new TypeError('Failed to fetch'))
    server.intercept = () => undefined
    return server.fetch('/api/v1/mebel/projects/p1', { method, body: JSON.stringify(body) }).then(() => { throw new TypeError('Failed to fetch') })
  }
}

// tabs-708-1
describe('a size dropped in tab 2, and then "Mening nusxamni saqlash" for it in tab 1: that is the newer choice', () => {
  /** Typed in tab 1, its save lost, and dropped in tab 2. */
  const dropped = async () => {
    const first = await open(one)
    loses(701)
    first.type(701)
    await tick(1100)
    const second = await open(two)
    expect([second.width, first.saver.state()]).toEqual([600, 'error'])
    return { first, second }
  }
  const mine = async (first: Page) => {
    await first.saver.saveNow()
    expect(first.saver.state()).toBe('conflict')
    first.saver.keepMine()
    await tick(1000)
    expect([server.width('p1'), ...screen(first)]).toEqual([701, 701, 'saved'])
  }

  it.each([['now', 1000], ['three days later', 3 * 86_400_000]])('tab 2 was closed before it heard that the copy kept is saved: opened again %s, the project is as chosen', async (_when, ms) => {
    const { first, second } = await dropped()
    loses(600, { landed: true })
    second.drop()
    second.leave()
    await tick(500)
    await mine(first)
    first.leave()
    await tick(ms)
    const next = await open(two)
    expect(next.width).toBe(701)
    await tick(60_000)
    expect([server.width('p1'), ...screen(next)]).toEqual([701, 701, 'saved'])
  })

  it('tab 2 is open, and has yet to save the copy kept: it takes the one chosen', async () => {
    const { first, second } = await dropped()
    loses(600)
    second.drop()
    await tick(500)
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = 610 })
    await mine(first)
    server.intercept = () => undefined
    await tick(60_000)
    expect([server.width('p1'), ...screen(first), ...screen(second)]).toEqual([701, 701, 'saved', 701, 'saved'])
  })
})

// tabs-708-2
it('a size dropped in tab 1 is typed again in tab 2, and then the edit tab 1 still asks about is dropped: the size typed stays', async () => {
  const second = await open(two)
  down = true
  const left = await open(one)
  left.type(701)
  await tick(1100)
  left.leave()
  await tick(500)
  const first = await open(one)
  first.drop()
  await tick(500)
  second.type(702)
  await tick(1100)
  first.leave()
  await tick(500)
  const again = await open(one)
  expect(again.width).toBe(600)
  down = false
  second.type(701)
  await tick(1100)
  expect([server.width('p1'), ...screen(second), one.readKeptCopies('u1', 'p1')]).toEqual([701, 701, 'saved', []])
  again.drop()
  await tick(60_000)
  expect([server.width('p1'), ...screen(again), ...screen(second)]).toEqual([701, 701, 'saved', 701, 'saved'])
})

// tabs-708-3
it('the dropped size is typed again in tab 1, which the server has already: tab 2 does not save the copy kept over it', async () => {
  const first = await keptInOne()
  await landed(first)
  const second = await open(two)
  await tick(9000)
  expect(second.width).toBe(600)
  down = false
  first.type(701)
  await tick(1100)
  expect([server.width('p1'), ...screen(first)]).toEqual([701, 701, 'saved'])
  await tick(60_000)
  expect([server.width('p1'), ...screen(first), ...screen(second)]).toEqual([701, 701, 'saved', 701, 'saved'])
})

it('the browser\'s data is cleared while the copy kept waits, before the dropped save lands: it is saved all the same, and that save refused', async () => {
  const page = await keptInOne(20_000)
  localStorage.clear()
  down = false
  await tick(60_000)
  expect([server.puts.map((p) => [widthOf(p.body), p.status]), server.width('p1'), ...screen(page)]).toEqual([[[600, 200], [701, 409]], 600, 600, 'saved'])
})
