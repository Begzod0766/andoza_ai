import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import { FakeMebelServer } from '@/pages/mebel/fakeMebelServer'
import { getMebelProject, type MebelProject } from '@/lib/api'
import { fingerprint } from '../openProject'
import { claimGuestDrafts, noteGuest, readKeptCopies, readMebelDraft, readMebelDrafts, unsavedMebelProjects, writeMebelDraft } from '../projectDraft'
import { createProjectSaver, type ProjectSaver } from '../projectSaver'

/** The copy kept when edits of an earlier page are dropped (ProjectSaver.drop, keepOn), page by page:
 *  what mebelKeptCopy.test.tsx cannot bring about on the screen. */
let server: FakeMebelServer
let base: FurnitureProject
let savers: ProjectSaver[]
const onTheirs = vi.fn()
const wide = (w: number): FurnitureProject => ({ ...base, cabinets: [{ ...base.cabinets[0], width: w }] })
const mark = (w: number) => fingerprint({ name: base.name, data: wide(w) })
const widthOf = (p: { data: FurnitureProject } | null) => p?.data.cabinets[0].width
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const elsewhere = (w: number) => server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
const read = () => getMebelProject('p1')
/** The server's copy, also with no connection here. */
const stored = async () => { const { offline } = server; server.offline = false; const copy = await read(); server.offline = offline; return copy }
const page = (copy: MebelProject) => {
  const saver = createProjectSaver({ id: 'p1', userId: 'u1', copy, onSaved: () => {}, onTheirs })
  saver.start()
  savers.push(saver)
  return saver
}
/** What an earlier page left: edits made on that version, and those sent without an answer. */
const draftOf = (w: number, on: string | null, sent: number[], writer = 'w') => {
  const draft = { userId: 'u1', projectId: 'p1', name: base.name, data: wide(w), baseUpdatedAt: on, writer, editedAt: 1, known: [600, ...sent].map(mark) }
  writeMebelDraft(draft)
  return draft
}
const later = (at: string | null) => new Date(Date.parse(at!) + 500).toISOString()

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  onTheirs.mockClear()
  savers = []
  server = new FakeMebelServer()
  base = newProject('Oshxona')
  server.add('p1', base)
  vi.stubGlobal('fetch', server.fetch)
})
afterEach(async () => {
  savers.forEach((s) => s.stop())
  await tick(60_000)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('is no unsaved edit, and goes with a guest to their account', () => {
  noteGuest({ id: 'guest', is_guest: true })
  writeMebelDraft({ ...draftOf(600, 't1', [701]), userId: 'guest', kept: { on: 't1', cutAt: null } })
  localStorage.removeItem('andoza-mebel-draft:u1:p1:w')
  expect([readMebelDrafts('guest', 'p1'), readMebelDraft('guest', 'p1'), unsavedMebelProjects('guest')]).toEqual([[], null, []])
  claimGuestDrafts('u1', ['p1'])
  expect(readKeptCopies('u1', 'p1')).toMatchObject([{ writer: 'w', kept: { on: 't1' } }])
  expect(readKeptCopies('guest', 'p1')).toEqual([])
})

it('names itself, then the dropped edits', async () => {
  const saver = page(await read())
  server.offline = true
  saver.drop(draftOf(701, saver.version(), [701]))
  expect(readKeptCopies('u1', 'p1')).toMatchObject([{ known: [mark(600), mark(701)], baseUpdatedAt: saver.version() }])
})

it('the dropped save lands from the page it was made on: that does not take the copy kept off this device', async () => {
  const first = page(await read())
  let release = () => {}
  server.intercept = (m, _, body) => (m === 'PUT' && widthOf(body) === 701 ? new Promise((r) => { release = () => r(undefined) }) : undefined)
  first.edit(wide(701), true)
  await tick(1010)
  first.stop()
  const second = page(await read())
  server.saveTakes = 5000
  second.drop(readMebelDraft('u1', 'p1')!)
  release()
  await tick(100)
  expect(server.width('p1')).toBe(701)
  expect(readKeptCopies('u1', 'p1')).toHaveLength(1)
  second.stop()
  await tick(10_000)
  expect(server.width('p1')).toBe(701) // a page left sends it no more
  const third = page(await read())
  expect(widthOf(third.keepOn())).toBe(600)
  await tick(10_000)
  expect([server.width('p1'), third.state(), readKeptCopies('u1', 'p1')]).toEqual([600, 'saved', []])
})

describe('the server is known to have the dropped edits, and the job is cut at them before the copy kept goes over', () => {
  const behind = async () => {
    const saver = page(await read())
    server.offline = true
    saver.drop(draftOf(701, saver.version(), [701]))
    await tick(100)
    server.offline = false
    elsewhere(701)
    expect(saver.noteCopy(await read())).toBe(false)
    server.cut('p1', 1)
    return saver
  }

  it('the save is refused, and the cut job is for the page to show', async () => {
    const saver = await behind()
    await tick(60_000)
    expect(onTheirs.mock.calls.map(([theirs]) => [widthOf(theirs), theirs.cut_at !== null])).toEqual([[701, true]])
    expect(saver.noteCopy(await read())).toBe(true)
    await tick(60_000)
    expect([server.width('p1'), server.okPuts().length, saver.state(), readKeptCopies('u1', 'p1')]).toEqual([701, 0, 'saved', []])
  })

  it('and when it is read before that', async () => {
    const saver = await behind()
    expect(saver.noteCopy(await read())).toBe(true)
    await tick(60_000)
    expect([server.width('p1'), server.puts.length, saver.state(), readKeptCopies('u1', 'p1')]).toEqual([701, 0, 'saved', []])
  })
})

it('the job was cut at the dropped edits, and that is read while the save of the copy kept is on its way', async () => {
  const saver = page(await read())
  server.saveTakes = 3000
  saver.drop(draftOf(701, saver.version(), [701]))
  elsewhere(701)
  server.cut('p1', 1)
  expect(saver.noteCopy(await read())).toBe(false)
  await tick(60_000)
  expect([server.width('p1'), server.okPuts().length, onTheirs.mock.calls.length]).toEqual([701, 0, 1])
})

describe('dropped on a page opened from memory, on an older copy than theirs', () => {
  const dropped = async () => {
    const saver = page(await read())
    saver.drop(draftOf(701, later(saver.version()), [701]))
    expect(readKeptCopies('u1', 'p1')).toHaveLength(1)
    return saver
  }

  it('the job was cut at them: it is shown, and nothing goes over it', async () => {
    const saver = await dropped()
    elsewhere(701)
    server.cut('p1', 1)
    expect(saver.noteCopy(await read())).toBe(true)
    await tick(60_000)
    expect([server.width('p1'), server.puts.length, saver.state()]).toEqual([701, 0, 'saved'])
  })

  it('another device saved since: the copy kept is done with, on this device too', async () => {
    const saver = await dropped()
    elsewhere(650)
    expect(saver.noteCopy(await read())).toBe(true)
    expect(readKeptCopies('u1', 'p1')).toEqual([])
  })
})

it('edits made on an older version than the page\'s cannot land any more: nothing is saved over the same size from elsewhere', async () => {
  const { updated_at } = await read()
  elsewhere(650)
  const saver = page(await read())
  saver.drop(draftOf(701, updated_at, [701]))
  elsewhere(701)
  expect(saver.noteCopy(await read())).toBe(true)
  await tick(60_000)
  expect([server.width('p1'), server.puts.length, readKeptCopies('u1', 'p1')]).toEqual([701, 0, []])
})

describe('the page opened next', () => {
  /** A copy kept over 701, made on that version, as a page since closed left it. */
  const left = (w: number, on: string | null, cutAt: string | null = null) =>
    writeMebelDraft({ ...draftOf(w, on, [701], 'k'), kept: { on, cutAt } })

  it('goes on keeping it before it is even on the screen: that one may be closed too', async () => {
    left(600, (await read()).updated_at!)
    server.offline = true
    for (let i = 0; i < 3; i++) {
      const next = createProjectSaver({ id: 'p1', userId: 'u1', copy: await stored(), onSaved: () => {} })
      next.keepOn()
      await tick(100)
      next.start()
      next.stop()
      await tick(100)
    }
    server.offline = false
    elsewhere(701)
    expect(widthOf(page(await read()).keepOn())).toBe(600)
  })

  it('does not say "saved" while the server still has the dropped edits', async () => {
    const { updated_at } = await read()
    elsewhere(701)
    left(600, updated_at!)
    const saver = page(await read())
    server.offline = true
    expect(widthOf(saver.keepOn())).toBe(600)
    expect(saver.state()).toBe('saving')
    await tick(100)
    expect(saver.state()).toBe('error')
  })

  it('is on an older copy, from memory: it shows the one kept, and goes by its version and its cut', async () => {
    const memory = await read()
    elsewhere(650)
    server.cut('p1', 1)
    const now = await read()
    left(650, now.updated_at!, now.cut_at)
    const saver = page(memory)
    server.offline = true
    expect(widthOf(saver.keepOn())).toBe(650)
    expect(saver.version()).toBe(now.updated_at)
    await tick(100)
    server.offline = false
    elsewhere(701) // the dropped edits, over the job as it was cut when they were dropped
    await tick(60_000)
    expect([server.width('p1'), saver.state(), onTheirs.mock.calls]).toEqual([650, 'saved', []])
  })

  it('takes over what was dropped on the same version only: the same size as an older one is another device\'s', async () => {
    left(600, (await read()).updated_at!)
    elsewhere(650)
    const on = (await read()).updated_at!
    writeMebelDraft({ ...draftOf(650, on, [702]), editedAt: 2, kept: { on, cutAt: null } })
    const saver = page(await read())
    server.offline = true
    expect(saver.keepOn()).toBeNull()
    server.offline = false
    elsewhere(701)
    await tick(60_000)
    expect([server.width('p1'), widthOf(onTheirs.mock.calls[0]?.[0])]).toEqual([701, 701])
  })

  it('goes on from other edits, and saves them: the one kept has nothing to go over any more', async () => {
    left(600, (await read()).updated_at!)
    const saver = page(await read())
    saver.edit(wide(720), true)
    await tick(2000)
    expect([server.width('p1'), readKeptCopies('u1', 'p1')]).toEqual([720, []])
  })
})

describe('more edits are dropped on a page that goes on keeping a copy', () => {
  /** A copy of 600 kept over 701, on this device. */
  const kept = (on: string | null, base = on) => writeMebelDraft({ ...draftOf(600, base, [701], 'k'), kept: { on, cutAt: null } })

  it.each([[[702]], [[]]])('the first ones do not come back either (sent since: %j)', async (sent) => {
    const saver = page(await read())
    kept(saver.version())
    server.offline = true
    expect(saver.keepOn()).toBeNull()
    saver.drop(draftOf(702, saver.version(), sent))
    server.offline = false
    elsewhere(701)
    await tick(60_000)
    expect([server.width('p1'), saver.state()]).toEqual([600, 'saved'])
  })

  it.each([[[702]], [[]]])('nor on a page opened from memory (sent since: %j)', async (sent) => {
    const saver = page(await read())
    const on = later(saver.version())
    kept(on, saver.version())
    expect(saver.keepOn()).toBeNull()
    saver.drop(draftOf(702, on, sent))
    elsewhere(701)
    expect(saver.noteCopy(await read())).toBe(false)
    await tick(60_000)
    expect([server.width('p1'), saver.state()]).toEqual([600, 'saved'])
  })
})

describe('the page stays open, its save failing, and the dropped size is typed again in another tab', () => {
  const dropped = async () => {
    const saver = page(await read())
    server.offline = true
    saver.drop(draftOf(701, saver.version(), [701]))
    await tick(5000)
    return saver
  }
  const stays = async (saver: ProjectSaver) => {
    await tick(60_000)
    expect(widthOf(onTheirs.mock.calls[0]?.[0])).toBe(701)
    expect(saver.noteCopy(await read())).toBe(true)
    await tick(60_000)
    expect([server.width('p1'), saver.state(), readKeptCopies('u1', 'p1')]).toEqual([701, 'saved', []])
  }

  it('that tab was told that it is saved: it stays', async () => {
    const saver = await dropped()
    server.offline = false
    const other = page(await read())
    server.offline = true
    other.edit(wide(701), true)
    server.offline = false
    await other.saveNow()
    expect(server.width('p1')).toBe(701)
    await stays(saver)
  })

  it('that tab was closed before the answer: it stays too', async () => {
    const saver = await dropped()
    const on = saver.version()
    elsewhere(701)
    writeMebelDraft({ ...draftOf(701, on, [701], 'tab-b'), editedAt: Date.now() })
    server.offline = false
    await stays(saver)
  })

  it.each([
    ['typed there before the drop', 701, 1],
    ['another size is typed there, not saved yet', 702, 0],
  ])('%s: the copy kept goes over the dropped one', async (_, w, editedAt) => {
    const saver = await dropped()
    writeMebelDraft({ ...draftOf(w, saver.version(), [w], 'tab-b'), editedAt: editedAt || Date.now() })
    elsewhere(701)
    server.offline = false
    await tick(60_000)
    expect([server.width('p1'), saver.state(), onTheirs.mock.calls]).toEqual([600, 'saved', []])
  })

  it('nothing can be kept on this device: the same', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    const saver = await dropped()
    full.mockRestore()
    expect(readKeptCopies('u1', 'p1')).toEqual([])
    elsewhere(701)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    server.offline = false
    await tick(60_000)
    vi.restoreAllMocks()
    expect([server.width('p1'), saver.state()]).toEqual([600, 'saved'])
  })
})

it('edits with nothing dropped, and no draft of them on the device any more: saved over their own first save at once', async () => {
  const saver = page(await read())
  server.offline = true
  saver.edit(wide(701), true)
  await tick(1100)
  elsewhere(701) // it had landed
  saver.edit(wide(702), true)
  localStorage.clear()
  server.offline = false
  expect(saver.noteCopy(await read())).toBe(false)
  await tick(60_000)
  expect([server.width('p1'), saver.state(), server.puts.map((p) => p.status)]).toEqual([702, 'saved', [200]])
})

it('the same with some dropped before them: the dropped save had landed, and the new edit goes over it at once', async () => {
  const saver = page(await read())
  server.offline = true
  saver.drop(draftOf(701, saver.version(), [701]))
  await tick(100)
  saver.edit(wide(702), true)
  elsewhere(701)
  server.offline = false
  expect(saver.noteCopy(await read())).toBe(false)
  await tick(60_000)
  expect([server.width('p1'), saver.state(), server.puts.map((p) => p.status)]).toEqual([702, 'saved', [200]])
})
