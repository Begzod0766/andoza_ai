import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { dialogs, go, inDialog, open, reopen, savedAs, server, setUp, setWidth, staysAt, t, tearDown, tick, wait } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

/*
 * The recheck of PR #703 (saver-6): the project is opened again while it cannot be read, so it shows the
 * copy in memory, which is older than the one its last page went by. An older save is still on its way
 * from that page: the size typed last stays, whatever that save does.
 */
/** The project cannot be read; its saves go through. */
let unread = false
/** What the server does with a save of that width, in place of taking it at once. */
let put: Record<number, () => Promise<Response | undefined>>
beforeEach(() => {
  setUp()
  unread = false
  put = {}
  server.intercept = (method, path, body) => {
    if (method === 'GET' && path === '/mebel/projects/p1' && unread) return Promise.reject(new TypeError('Failed to fetch'))
    return method === 'PUT' ? put[body.data.cabinets[0].width]?.() : undefined
  }
})
afterEach(tearDown)

const elsewhere = (w: number) => server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
/** It lands, and the answer is lost. */
const unheard = (w: number) => () => { elsewhere(w); return Promise.reject(new TypeError('Failed to fetch')) }
/** The next save of that width takes so long; one refused before that is answered at once. */
const slowAfterRefusal = (w: number, ms: number) => {
  let refused = false
  put[w] = () => { if (refused) return wait(ms); refused = true; return Promise.resolve(undefined) }
}
const openedUnread = async () => {
  unread = true
  const before = server.calls.length
  await reopen()
  expect(server.calls.slice(before)).toContain('GET /mebel/projects/p1')
}
const connected = async () => {
  unread = false
  window.dispatchEvent(new Event('offline'))
  window.dispatchEvent(new Event('online'))
  await tick(100)
}

describe('a size put back, and the project opened again from memory while an older save is on its way', () => {
  it.each([7000, 11_000, 13_000])('it was made on this device\'s own save, whose answer was lost (%i ms)', async (ms) => {
    put[701] = unheard(701)
    slowAfterRefusal(702, ms)
    open()
    await setWidth(701)
    await tick(1010)
    await setWidth(702)
    await tick(1010)
    await setWidth(600)
    await openedUnread()
    await staysAt(600, 14_000)
    await connected()
    await staysAt(600, 20_000)
    await savedAs(600)
  })

  it('it was made on a copy another device saved again as it was', async () => {
    slowAfterRefusal(701, 10_000)
    open()
    await setWidth(701)
    server.editElsewhere('p1', () => {})
    await tick(1010)
    await setWidth(600)
    await openedUnread()
    await staysAt(600, 14_000)
    await connected()
    await staysAt(600, 20_000)
    await savedAs(600)
  })

  /** Another device saved 650, and the person keeps their own 701, whose save is slow. */
  const kept701 = async (ms: number) => {
    slowAfterRefusal(701, ms)
    open()
    await setWidth(701)
    elsewhere(650)
    await tick(1010)
    await inDialog(t('mebel.sync.conflict_mine'))
  }

  it.each([600, 650])('it was made on another device\'s size, not kept by the person: %i put back', async (back) => {
    await kept701(10_000)
    await setWidth(back)
    await openedUnread()
    await staysAt(back, 14_000)
    await connected()
    await staysAt(back, 20_000)
    await savedAs(back)
  })

  it('asked about, until the server turns out to have it: it is saved once more, before the older one lands', async () => {
    await kept701(45_000)
    await setWidth(650)
    await go('/mebel')
    server.offline = true
    await tick(31_000) // given up, and the size put back could not go either
    await go('/mebel/p1')
    await tick(100)
    expect(await screen.findByRole('dialog')).toHaveTextContent(t('mebel.sync.draft_restore'))
    server.offline = false
    await connected()
    expect(dialogs()).toHaveLength(0)
    await staysAt(650, 25_000)
    await savedAs(650)
  })
})
