import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { unsavedMebelProjects } from '@/features/mebel/projectDraft'
import { dialogs, go, inDialog, open, press, savedAs, server, setUp, setWidth, status, staysAt, t, tearDown, tick, wait, width } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

beforeEach(setUp)
afterEach(tearDown)

/*
 * The recheck of PR #703 (saver-7): the person drops the edits found on this device ("keep the server's
 * copy"), and that copy is saved once more, so that a save of the dropped ones cannot land any more. It is
 * no edit of the person's: nothing is asked about it. (Left before that is done: mebelKeptCopy.test.tsx.)
 */
const elsewhere = (w: number) => server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
/** 701 could not be saved; the project is opened again, and asks about it. */
const asked = async () => {
  open()
  await setWidth(701)
  server.offline = true
  await tick(1100)
  await go('/mebel')
  await inDialog(t('mebel.sync.leave_go'))
  server.offline = false
  await go('/mebel/p1')
  await tick(5100)
  expect(await screen.findByRole('dialog')).toHaveAccessibleName(t('mebel.sync.draft_title'))
}
const drop = () => inDialog(t('mebel.sync.draft_discard'))
/** The browser would ask before this tab is closed. */
const asksToClose = () => {
  const closing = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(closing)
  return closing.defaultPrevented
}
/** Nothing is asked for so long, not even for a moment. */
const quiet = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) {
    expect(dialogs()).toHaveLength(0)
    await tick(100)
  }
}

describe('the edits found on this device are dropped', () => {
  it.each([['at once', 0], ['slowly', 3000], ['longer than the page waits to read', 8000]])(
    'another device saved while the question was open: its size is shown, with nothing asked (the save refused %s)', async (_, ms) => {
      await asked()
      elsewhere(650)
      server.saveTakes = ms
      await drop()
      await quiet(ms + 3000)
      await savedAs(650)
      await staysAt(650, 10_000)
      expect(server.okPuts()).toHaveLength(0)
    })

  it('and one typed at that moment is asked about, as ever', async () => {
    await asked()
    elsewhere(650)
    server.saveTakes = 2000
    await drop()
    await setWidth(720)
    await tick(5000)
    expect(await screen.findByRole('dialog')).toHaveAccessibleName(t('mebel.sync.conflict_title'))
    expect(server.width('p1')).toBe(650)
  })

  it('with no connection: nothing is said to be unsaved, nor asked on leaving, nor offered later', async () => {
    await asked()
    server.offline = true
    await drop()
    await tick(1000)
    expect(status()).not.toHaveTextContent(t('mebel.sync.error'))
    expect(asksToClose()).toBe(false)
    await go('/mebel')
    expect(dialogs()).toHaveLength(0)
    expect(unsavedMebelProjects('u1')).toEqual([])
    elsewhere(650)
    server.offline = false
    await go('/mebel/p1')
    await quiet(6000)
    await savedAs(650)
    expect(Object.keys(localStorage).filter((k) => k.includes('mebel-draft'))).toEqual([])
  })

  it('"Kesildi" pressed meanwhile does not go on with a project that changed under it', async () => {
    await asked()
    elsewhere(650)
    server.saveTakes = 3000
    server.readTakes = 200 // a read is never answered before the page has drawn what came before it
    await drop()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.offcuts.cut') }))
    await inDialog(t('mebel.offcuts.cut'))
    await quiet(6000)
    expect(await width()).toHaveValue(650)
    expect(server.rows.get('p1')!.cut_at).toBeNull()
    expect(screen.getByText(t('mebel.sync.changed_meanwhile'))).toBeInTheDocument()
    await press(t('mebel.offcuts.cut'))
    await inDialog(t('mebel.offcuts.cut'))
    await tick(4000)
    expect(server.rows.get('p1')!.cut_at).not.toBeNull()
  })

  it('their save lands all the same, and the connection goes: the page does not say "saved"', async () => {
    await asked()
    server.offline = true
    await drop()
    await tick(1000)
    elsewhere(701) // the save given up before
    let tries = 0
    server.intercept = (method) => (method === 'PUT' && ++tries > 1 ? Promise.reject(new TypeError('Failed to fetch')) : undefined)
    server.offline = false
    await tick(3000)
    expect(await width()).toHaveValue(600)
    expect(status()).toHaveTextContent(t('mebel.sync.error'))
    expect(asksToClose()).toBe(false)
    server.intercept = () => undefined
    await tick(20_000)
    await savedAs(600)
  })
})

// saver-8: the page opened from memory, on an older copy than the one the dropped edits were made on, so it
// cannot tell yet whether a save of them landed.
describe('dropped on a page opened from memory', () => {
  const lost = () => Promise.reject(new TypeError('Failed to fetch'))
  let unread = false
  /** 701 landed with its answer lost, 702 is sent over it, and the project, opened again, cannot be read. */
  const openedUnread = async (the702: () => Promise<undefined>, left: number) => {
    let refused = false
    server.intercept = (method, _, body) => {
      if (method === 'GET' && unread) return lost()
      if (method !== 'PUT') return undefined
      const w = body.data.cabinets[0].width
      if (w === 701) { elsewhere(701); return lost() }
      if (w !== 702) return undefined
      if (refused) return the702()
      refused = true
      return undefined
    }
    open()
    await setWidth(701)
    await tick(1010)
    await setWidth(702)
    await tick(1010)
    unread = true
    await go('/mebel')
    await tick(left)
    await go('/mebel/p1')
    await tick(5100)
  }
  /** So long after that 702 was given up: its fate is not known. The page shows 600, and 702 is dropped. */
  const droppedUnread = async (the702: () => Promise<undefined>) => {
    await openedUnread(the702, 31_000)
    expect(await width()).toHaveValue(600)
    await drop()
    await staysAt(600, 2000)
    unread = false
  }
  afterEach(() => { unread = false })

  it('while their save is still on its way there is nothing to ask: the page goes on from them', async () => {
    await openedUnread(() => wait(11_000), 1000)
    expect(await width()).toHaveValue(702)
    expect(dialogs()).toHaveLength(0)
    unread = false
    await staysAt(702, 20_000)
    await savedAs(702)
  })

  it('their save had landed: the copy kept goes over them', async () => {
    await droppedUnread(() => wait(500).then(() => { elsewhere(702); return lost() }))
    await staysAt(600, 20_000)
    await savedAs(600)
  })

  it('their save lands after the project was read: the server\'s copy, on the screen by then, stays', async () => {
    await droppedUnread(() => wait(70_000))
    await tick(16_000)
    await savedAs(701)
    await staysAt(701, 30_000)
    await savedAs(701)
  })

  it('another device saved since: its size is shown, and nothing is sent over it', async () => {
    await droppedUnread(() => wait(500).then(lost))
    elsewhere(650)
    await quiet(16_000)
    await savedAs(650)
    expect(server.okPuts()).toHaveLength(0)
  })
})
