import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { go, open, server, setUp, setWidth, status, t, tearDown, tick, width } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

/*
 * The recheck of PR #700: the first save of a page left behind reaches the server, or is answered, long
 * after the project was opened again. The size typed last stays, whatever that save does.
 */
beforeEach(setUp)
afterEach(async () => { vi.restoreAllMocks(); await tearDown() })

const wait = (ms: number) => new Promise<undefined>((r) => { setTimeout(() => r(undefined), ms) })
const dialogs = () => screen.queryAllByRole('dialog')
const press = async (name: string) => { fireEvent.click(await screen.findByRole('button', { name })); await tick(100) }
const inDialog = async (name: string) => {
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }))
  await tick(100)
}
const kesildi = async () => { await press(t('mebel.offcuts.cut')); await inDialog(t('mebel.offcuts.cut')) }
const labels = async () => {
  await press(t('mebel.header.export'))
  fireEvent.click(screen.getByRole('menuitem', { name: t('mebel.labels.a4') }))
  await tick(100)
}
/** The page's first save reaches the server after this long; all the others at once. */
const firstSaveTakes = (ms: number) => {
  let first = true
  server.intercept = (method) => {
    if (method !== 'PUT' || !first) return undefined
    first = false
    return wait(ms)
  }
}
/** Looked at twice a second: nothing else may come on screen, not even for a moment. */
const staysAt = async (w: number, ms: number) => {
  for (let left = ms; left > 0; left -= 500) {
    expect(await width()).toHaveValue(w)
    await tick(500)
  }
}
const savedAs = async (w: number) => {
  expect(await width()).toHaveValue(w)
  expect(status()).toHaveTextContent(t('mebel.saved'))
  expect(server.width('p1')).toBe(w)
  expect(dialogs()).toHaveLength(0)
}
const reopen = async () => { await go('/mebel'); await go('/mebel/p1'); await tick(5100) }

describe('pressed during a slow save, and the size changed after it (saver-1)', () => {
  it.each([['"Kesildi"', kesildi], ['labels', labels]])('%s: the page left behind does not send its size over the one put back', async (_, button) => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    firstSaveTakes(12_000)
    open()
    await setWidth(701)
    await tick(1010)
    await button()
    await setWidth(600)
    await reopen()
    await staysAt(600, 15_000)
    await savedAs(600)
    expect(server.rows.get('p1')!.cut_at).toBeNull()
    expect(print).not.toHaveBeenCalled()
  })

  it('nor over one put back on the page opened again, and nothing is marked as cut', async () => {
    firstSaveTakes(12_000)
    open()
    await setWidth(701)
    await tick(1010)
    await kesildi()
    await reopen()
    await setWidth(600)
    await staysAt(600, 15_000)
    await savedAs(600)
    expect(server.rows.get('p1')!.cut_at).toBeNull()
  })

  it('"Kesildi" is still marked when its save lands, though the project was opened again meanwhile', async () => {
    firstSaveTakes(5800)
    open()
    await setWidth(701)
    await tick(1010)
    await kesildi()
    await reopen()
    await tick(20_000)
    await savedAs(701)
    expect(server.rows.get('p1')!.cut_at).not.toBeNull()
    expect(screen.getByTestId('cut-at')).toBeInTheDocument()
  })
})

describe('opened again twice while the first save is on its way (saver-2)', () => {
  /** The page in between could not save the size put back. */
  const twice = async (firstTakes: number, middle: () => Promise<void>) => {
    firstSaveTakes(firstTakes)
    open()
    await setWidth(701)
    await tick(1010)
    await setWidth(600)
    await reopen()
    server.offline = true
    await middle()
    server.offline = false
    await go('/mebel/p1')
    await tick(5100) // the first save is waited for again
  }
  const leaveAnyway = async () => {
    await tick(2000)
    expect(status()).not.toHaveTextContent(t('mebel.saved'))
    await go('/mebel')
    await inDialog(t('mebel.sync.leave_go'))
  }

  it.each([
    ['left before its save', 24_000, () => go('/mebel')],
    ['left with the failure on show', 24_000, leaveAnyway],
    ['the first save given up after 30 s, and landing all the same', 32_000, () => go('/mebel')],
  ])('%s: the size put back stays', async (_, takes, middle) => {
    await twice(takes, middle)
    await staysAt(600, 25_000)
    await savedAs(600)
  })
})

it('a page left behind that was not gone on from does not send its old size over a newer one (saver-4)', async () => {
  firstSaveTakes(20_000)
  open()
  await setWidth(701)
  await tick(1010)
  server.editElsewhere('p1', () => {}) // saved again as it was: a newer version
  await setWidth(600)
  await reopen()
  await savedAs(600)
  await setWidth(701)
  await staysAt(701, 25_000)
  await savedAs(701)
})

it('nor does one whose edits were asked about, until the server turned out to have them (saver-4)', async () => {
  let reads = true
  firstSaveTakes(24_000)
  const saves = server.intercept
  server.intercept = (method, path, ...rest) =>
    method === 'GET' && path === '/mebel/projects/p1' && !reads ? Promise.reject(new TypeError('Failed to fetch')) : saves(method, path, ...rest)
  open()
  await setWidth(701)
  await tick(1010)
  await go('/mebel')
  server.editElsewhere('p1', (p) => { p.cabinets[0].width = 650 })
  await go('/mebel/p1')
  await tick(5100)
  expect(dialogs()).toHaveLength(1)
  reads = false
  await reopen() // from memory, and it asks again
  expect(dialogs()).toHaveLength(1)
  server.editElsewhere('p1', (p) => { p.cabinets[0].width = 701 })
  reads = true
  window.dispatchEvent(new Event('offline'))
  window.dispatchEvent(new Event('online'))
  await tick(5100)
  await savedAs(701)
  await setWidth(600)
  await staysAt(600, 25_000)
  await savedAs(600)
})

it('a late answer to an older save does not take the question about unsaved edits away (saver-5)', async () => {
  open()
  await setWidth(701)
  server.saveAnswers = 24_000
  await tick(1100)
  server.saveAnswers = 0
  expect(server.width('p1')).toBe(701)
  await setWidth(702)
  await reopen()
  await tick(1500)
  await savedAs(702)
  server.intercept = (method) => (method === 'PUT' ? new Response('{}', { status: 500 }) : undefined)
  await setWidth(701)
  await tick(1500)
  await go('/mebel')
  await inDialog(t('mebel.sync.leave_go'))
  await go('/mebel/p1')
  await tick(5100)
  server.intercept = () => undefined
  for (let ms = 0; ms < 20_000; ms += 500) {
    expect(screen.getByRole('dialog')).toHaveAccessibleName(t('mebel.sync.draft_title'))
    await tick(500)
  }
  await inDialog(t('mebel.sync.draft_restore'))
  await tick(3000)
  await savedAs(701)
})

describe('edits offered while the page they were left on still sends them', () => {
  /** 701 is on its way and 702 behind it, another device saves the project as it was, and the project is
   *  opened again: it asks about 702, which the page left behind sends meanwhile. */
  const offered = async (the702: () => ReturnType<typeof server.intercept>) => {
    server.intercept = (method, _, body) => {
      if (method !== 'PUT') return undefined
      const w = body.data.cabinets[0].width
      return w === 701 ? wait(7000) : w === 702 ? the702() : undefined
    }
    open()
    await setWidth(701)
    await tick(1010)
    await setWidth(702)
    await go('/mebel')
    server.editElsewhere('p1', () => {})
    await go('/mebel/p1')
    await tick(5100)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await tick(3000)
  }
  /** It lands, but the answer does not come back. */
  const unheard = () => {
    server.intercept = () => undefined
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = 702 })
    return Promise.reject(new TypeError('Failed to fetch'))
  }

  it.each([['on its way', () => wait(4000)], ['landed, not answered', unheard]])('dropped with their save %s: they do not come back (saver-3)', async (_, the702) => {
    await offered(the702)
    await inDialog(t('mebel.sync.draft_discard'))
    await staysAt(600, 15_000)
    await savedAs(600)
  })

  it('restored: a size put back on another device after them is not replaced without a question', async () => {
    await offered(unheard)
    expect(server.width('p1')).toBe(702)
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = 600 })
    await inDialog(t('mebel.sync.draft_restore'))
    await tick(3000)
    expect(await screen.findByRole('dialog', { name: t('mebel.sync.conflict_title') })).toBeInTheDocument()
    expect(server.width('p1')).toBe(600)
  })
})
