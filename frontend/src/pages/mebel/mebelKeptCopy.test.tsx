import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { fingerprint } from '@/features/mebel/openProject'
import { readKeptCopies, unsavedMebelProjects, writeMebelDraft } from '@/features/mebel/projectDraft'
import { dialogs, go, inDialog, open, press, savedAs, server, setUp, setWidth, staysAt, t, tearDown, tick, wait, width } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

beforeEach(setUp)
afterEach(tearDown)

/*
 * The check of PR #705 (saver-705-1, saver-705-2, print-705-1). Edits are dropped, and the copy kept is saved
 * once more, so that no save of the dropped ones brings them back. The page may be left before that is done:
 * the next page takes it over, and the one left sends nothing over what it does not know. A job cut since is
 * never replaced.
 */
const lost = () => Promise.reject(new TypeError('Failed to fetch'))
const elsewhere = (w: number) => server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
const drop = () => inDialog(t('mebel.sync.draft_discard'))
const isCut = () => server.rows.get('p1')!.cut_at !== null
const cutHere = async () => {
  await press(t('mebel.offcuts.cut'))
  await inDialog(t('mebel.offcuts.cut'))
  await tick(1500)
  expect(isCut()).toBe(true)
}
/** The project cannot be read. */
let unread = false
/** These sizes reach the server, and the answer is lost. */
let unheard: number[] = []
beforeEach(() => {
  unread = false
  unheard = []
  server.intercept = (method, path, body) => {
    if (method === 'GET' && unread && path.startsWith('/mebel/projects/')) return lost()
    const w = method === 'PUT' ? body.data.cabinets[0].width : 0
    if (!unheard.includes(w) || body.expected_updated_at !== server.rows.get('p1')!.updated_at) return undefined
    elsewhere(w)
    return lost()
  }
})

/** 701 fails, or its answer is lost, and the project opened again asks about it. */
const asked = async () => {
  open()
  await setWidth(701)
  if (!unheard.length) server.offline = true
  await tick(1100)
  if (unheard.length) unread = true
  await go('/mebel')
  if (dialogs().length) await inDialog(t('mebel.sync.leave_go'))
  server.offline = false
  await go('/mebel/p1')
  await tick(5100)
  expect(await screen.findByRole('dialog')).toHaveAccessibleName(t('mebel.sync.draft_title'))
  expect(await width()).toHaveValue(600)
}
/** To the list and back, with the saves sent before still on their way. */
const leaveAndReturn = async () => {
  await tick(500)
  await go('/mebel')
  await tick(300)
  expect(dialogs()).toHaveLength(0)
  server.saveTakes = 0
  await go('/mebel/p1')
  await tick(5100)
}

describe('the project is left while the copy kept is still being saved, and opened again', () => {
  it.each([9000, 12_500, 18_000, 26_000])('the dropped size typed again stays, and so does the job cut at it (the save takes %i ms)', async (ms) => {
    await asked()
    server.saveTakes = ms
    await drop()
    await leaveAndReturn()
    await savedAs(600)
    await setWidth(701)
    await tick(2000)
    await savedAs(701)
    await cutHere()
    await staysAt(701, 30_000)
    await savedAs(701)
  })

  it.each([9000, 15_000, 21_000])('the dropped size had reached the server: the page shows, and cuts, the copy kept (%i ms)', async (ms) => {
    unheard = [701]
    await asked()
    unread = false
    server.saveTakes = ms
    await drop()
    await leaveAndReturn()
    expect(await width()).toHaveValue(600)
    await tick(2000)
    await savedAs(600)
    await cutHere()
    await staysAt(600, 30_000)
    await savedAs(600)
  })

  it('it is not opened again: nothing goes over the same size from another device', async () => {
    await asked()
    server.saveTakes = 3000
    await drop()
    await tick(500)
    await go('/mebel')
    elsewhere(701)
    await tick(60_000)
    expect([server.width('p1'), server.okPuts().length]).toEqual([701, 0])
  })
})

describe('the copy kept could not be saved before the project was left', () => {
  /** 701 is on the server with its answer lost, and is dropped on a page opened from memory. */
  const droppedUnheard = async () => {
    unheard = [701]
    await asked()
  }
  const back = async () => {
    await go('/mebel')
    expect(dialogs()).toHaveLength(0)
    // Not an edit of the person's: a sign-out has nothing to ask about.
    expect(unsavedMebelProjects('u1')).toEqual([])
    await tick(40_000)
    server.offline = unread = false
    await go('/mebel/p1')
    await tick(5100)
  }

  it.each([600, 1000, 2500])('one failed save (left %i ms after): it is the size kept that is shown and saved', async (ms) => {
    await droppedUnheard()
    unread = false
    const { intercept } = server
    let failed = false
    server.intercept = async (method, path, body, signal) => {
      if (method !== 'PUT' || failed || body.data.cabinets[0].width !== 600) return intercept(method, path, body, signal)
      failed = true
      await wait(3000)
      return new Response('{}', { status: 502 })
    }
    await drop()
    await tick(ms)
    await back()
    await staysAt(600, 5000)
    await savedAs(600)
  })

  it.each([
    ['the project still cannot be read', () => {}],
    ['there is no connection at all', () => { server.offline = true }],
  ])('%s: the same', async (_, before) => {
    await droppedUnheard()
    before()
    await drop()
    await tick(1000)
    await back()
    await staysAt(600, 5000)
    await savedAs(600)
  })

  it('another device saved since: its size is shown, and nothing is sent over it', async () => {
    await droppedUnheard()
    server.offline = true
    await drop()
    await tick(1000)
    await go('/mebel')
    elsewhere(650)
    await back()
    await staysAt(650, 10_000)
    await savedAs(650)
    expect(server.okPuts()).toHaveLength(0)
  })
})

describe('the job was cut at the dropped size since', () => {
  it.each([
    ['one answer lost', [701]],
    ['two answers lost', [701, 702]],
  ])('on another device, while this one had no connection (%s): it is shown as it was cut', async (_, sizes) => {
    unheard = sizes
    open()
    for (const w of sizes) { await setWidth(w); await tick(1100) }
    server.offline = true
    await go('/mebel')
    if (dialogs().length) await inDialog(t('mebel.sync.leave_go'))
    await tick(32_000)
    await go('/mebel/p1')
    await tick(5100)
    expect(await width()).toHaveValue(600)
    await drop()
    await tick(1000)
    const size = sizes[sizes.length - 1]
    expect(server.width('p1')).toBe(size)
    server.cut('p1', 1)
    server.offline = false
    window.dispatchEvent(new Event('online'))
    await tick(20_000)
    await savedAs(size)
    await staysAt(size, 30_000)
    await savedAs(size)
    expect([isCut(), server.okPuts().length]).toEqual([true, 0])
  })

  it('and the project was left before that: the same when it is opened again', async () => {
    unheard = [701]
    await asked()
    server.offline = true
    await drop()
    await tick(1000)
    await go('/mebel')
    server.cut('p1', 1)
    server.offline = unread = false
    await go('/mebel/p1')
    await tick(5100)
    await staysAt(701, 20_000)
    await savedAs(701)
    expect([isCut(), server.okPuts().length]).toEqual([true, 0])
  })
})

// saver-705b-2: the same project open in two tabs. What the other tab left on this device tells its edits apart.
describe('the dropped size was typed again in another tab, its save landed, and the answer was lost', () => {
  /** The draft that tab leaves, its edit made so long ago. */
  const typedInAnotherTab = (ago = 0) => {
    const { name, data, updated_at } = structuredClone(server.rows.get('p1')!)
    const mark = (w: number) => fingerprint({ name, data: { ...data, cabinets: [{ ...data.cabinets[0], width: w }] } })
    elsewhere(701)
    writeMebelDraft({
      userId: 'u1', projectId: 'p1', name, data: structuredClone(server.rows.get('p1')!.data), baseUpdatedAt: updated_at,
      known: [mark(600), mark(701)], editedAt: Date.now() - ago, writer: 'tab-b',
    })
  }
  const droppedAndLeft = async () => {
    await asked()
    server.offline = true
    await drop()
    await tick(1000)
    await go('/mebel')
    expect(readKeptCopies('u1', 'p1')).toHaveLength(1)
    await tick(5000)
  }

  it('the project opened after that shows it, and nothing goes over it', async () => {
    await droppedAndLeft()
    typedInAnotherTab()
    server.offline = false
    await go('/mebel/p1')
    await tick(5100)
    await staysAt(701, 20_000)
    await savedAs(701)
    expect([server.okPuts().length, readKeptCopies('u1', 'p1')]).toEqual([0, []])
  })

  it('also when it was opened in between, with no connection', async () => {
    await droppedAndLeft()
    typedInAnotherTab()
    await tick(5000)
    await go('/mebel/p1')
    await tick(5100)
    await go('/mebel')
    await tick(5000)
    server.offline = false
    await go('/mebel/p1')
    await tick(5100)
    await staysAt(701, 20_000)
    await savedAs(701)
  })

  it.each([false, true])('typed there before it was dropped here: the copy kept goes over it (opened in between: %s)', async (between) => {
    await droppedAndLeft()
    if (between) {
      await go('/mebel/p1')
      await tick(5100)
      await go('/mebel')
    }
    typedInAnotherTab(60_000)
    server.offline = false
    await go('/mebel/p1')
    await tick(5100)
    await staysAt(600, 20_000)
    await savedAs(600)
  })
})
