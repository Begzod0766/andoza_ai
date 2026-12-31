import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { app, client, go, open, save, server, setUp, setWidth, status, t, tearDown, tick, width } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

beforeEach(setUp)
afterEach(async () => { vi.restoreAllMocks(); await tearDown() })

const height = () => screen.getByLabelText<HTMLInputElement>(t('mebel.height'))
const sheetLength = () => screen.getByLabelText<HTMLInputElement>(`${t('mebel.sheet_size')}, L`)
const clear = (field: HTMLInputElement) => fireEvent.change(field, { target: { value: '' } })
const dialogs = () => screen.queryAllByRole('dialog')

/** The tab is closed or the phone kills the app: the page gets its last event, and nothing after it
 *  reaches this device. What was sent by then still lands. */
async function die() {
  act(() => { window.dispatchEvent(new Event('pagehide')) })
  const device = { ...localStorage }
  await tick(5000)
  app.unmount()
  await tick(5000)
  localStorage.clear()
  for (const [k, v] of Object.entries(device)) localStorage.setItem(k, v)
  client.clear()
}

describe('reopening while the page\'s own save is still on its way', () => {
  it.each([[600, 300], [1000, 500], [2000, 1000]])('a save takes %i ms, reopened after %i: the newest size is shown', async (takes, reopened) => {
    server.saveTakes = takes
    open()
    await setWidth(700)
    await tick(1010)
    await setWidth(710)
    await go('/mebel')
    await tick(reopened)
    await go('/mebel/p1')
    await tick(2 * takes)
    expect(await width()).toHaveValue(710)
    await tick(5000)
    expect(await width()).toHaveValue(710)
    expect(dialogs()).toHaveLength(0)
    expect(status()).toHaveTextContent(t('mebel.saved'))
    expect(server.width('p1')).toBe(710)
  })

  it('also on a device that cannot keep drafts', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    server.saveTakes = 1000
    open()
    await setWidth(700)
    await tick(1010)
    await setWidth(710)
    await go('/mebel')
    await tick(500)
    await go('/mebel/p1')
    await tick(2000)
    expect(await width()).toHaveValue(710)
    await tick(5000)
    expect(status()).toHaveTextContent(t('mebel.saved'))
    expect(server.width('p1')).toBe(710)
  })

  // small-1 of the recheck of PR #700: the draft was the server's copy again and went, which was taken for
  // a sign-out. The waiting 600 was thrown away, and 701 came on screen by itself, as saved.
  it.each([3000, 6500, 8000, 12_000])('a size put back to the saved one stays, when the save before it takes %i ms', async (takes) => {
    server.saveTakes = takes
    open()
    await setWidth(701)
    await tick(1010)
    await setWidth(600)
    await go('/mebel')
    await go('/mebel/p1')
    await tick(5100)
    for (let ms = 0; ms < 40_000; ms += 500) {
      expect(await width()).toHaveValue(600)
      await tick(500)
    }
    expect(dialogs()).toHaveLength(0)
    expect(status()).toHaveTextContent(t('mebel.saved'))
    expect(server.width('p1')).toBe(600)
  })

  it('an edit dropped when it is offered is not sent by the page left behind either', async () => {
    server.saveTakes = 12_000
    open()
    await setWidth(701)
    await tick(1010)
    await setWidth(702)
    await go('/mebel')
    server.editElsewhere('p1', () => {}) // saved again as it was: a newer version
    await go('/mebel/p1')
    await tick(5100)
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_discard') }))
    await tick(60_000)
    expect(server.width('p1')).toBe(600)
    expect(await width()).toHaveValue(600)
    expect(status()).toHaveTextContent(t('mebel.saved'))
  })

  it('a save too slow to wait for: the page goes on from the edit, and asks nothing', async () => {
    server.saveTakes = 12_000
    open()
    await setWidth(700)
    await go('/mebel')
    await go('/mebel/p1')
    await tick(5100)
    expect(await width()).toHaveValue(700)
    expect(status()).not.toHaveTextContent(t('mebel.saved'))
    await setWidth(720)
    await tick(60_000)
    expect(dialogs()).toHaveLength(0)
    expect(screen.queryByText(t('mebel.sync.left_unsaved', { name: 'Oshxona' }))).toBeNull()
    expect(await width()).toHaveValue(720)
    expect(status()).toHaveTextContent(t('mebel.saved'))
    expect(server.width('p1')).toBe(720)
  })

  // The review of 2026-12-31: the read had left the server before the save landed, and its answer,
  // coming after the save's, put the old size back.
  it('a read answered with the project as it was before the save does not bring the old size back', async () => {
    server.saveTakes = 6000
    server.readTakes = 2000
    open()
    await tick(2100)
    await setWidth(700)
    await go('/mebel')
    await go('/mebel/p1')
    await tick(8000)
    expect(await width()).toHaveValue(700)
    fireEvent.change(height(), { target: { value: '900' } })
    await tick(20_000)
    expect(dialogs()).toHaveLength(0)
    expect(server.rows.get('p1')!.data.cabinets[0]).toMatchObject({ width: 700, height: 900 })
  })

  it('and with no draft to go on from, it shows what that save left on the server', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    server.saveTakes = 8000
    open()
    await setWidth(700)
    await go('/mebel')
    await go('/mebel/p1')
    await tick(5100)
    expect(await width()).toHaveValue(600)
    await tick(5000)
    expect(server.width('p1')).toBe(700)
    expect(await width()).toHaveValue(700)
    expect(status()).toHaveTextContent(t('mebel.saved'))
  })
})

describe('reopening after the page died', () => {
  const offered = async () => {
    const ask = await screen.findByRole('dialog')
    expect(ask).toHaveAccessibleName(t('mebel.sync.draft_title'))
    const buttons = within(ask).getAllByRole('button')
    expect(buttons[0]).toHaveTextContent(t('mebel.sync.draft_restore'))
    return buttons[0]
  }

  it('its last save landed, an edit after it did not: nobody else is said to have saved', async () => {
    open()
    await setWidth(700)
    await tick(300)
    clear(height())
    await die()
    expect(server.width('p1')).toBe(700)
    open()
    fireEvent.click(await offered())
    expect(await width()).toHaveValue(700)
    expect(height()).toHaveValue(null)
    expect(height()).toHaveAttribute('aria-invalid', 'true')
  })

  it('the same with a save on its way and a newer edit behind it', async () => {
    server.saveTakes = 500
    open()
    await setWidth(700)
    await tick(1010)
    await setWidth(710)
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    const device = { ...localStorage }
    server.intercept = (m, _p, body, signal) => (m === 'PUT' && body.data.cabinets[0].width === 710
      ? new Promise((_, lost) => { signal?.addEventListener('abort', () => lost(new TypeError('aborted'))) }) : undefined)
    await tick(600)
    app.unmount()
    localStorage.clear()
    for (const [k, v] of Object.entries(device)) localStorage.setItem(k, v)
    client.clear()
    await tick(40_000)
    server.intercept = () => undefined
    expect(server.width('p1')).toBe(700)
    open()
    fireEvent.click(await offered())
    expect(await width()).toHaveValue(710)
    await tick(3000)
    expect(server.width('p1')).toBe(710)
    expect(dialogs()).toHaveLength(0)
  })

  it('another device did save after it: that is still said', async () => {
    open()
    await setWidth(700)
    await tick(300)
    clear(height())
    await die()
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = 900 })
    open()
    const ask = await screen.findByRole('dialog', { name: t('mebel.sync.draft_title_changed') })
    expect(within(ask).getAllByRole('button')[0]).toHaveTextContent(t('mebel.sync.draft_discard'))
  })
})

describe('restoring an edit with a setting left empty', () => {
  it('leaves it empty and marked, and saves no factory size over the project\'s own', async () => {
    server.editElsewhere('p1', (p) => { p.defaults.sheet = { length: 2750, width: 1830 }; p.defaults.facade.gap = 4 })
    open()
    await width()
    clear(sheetLength())
    clear(screen.getByLabelText(t('mebel.facade_gap')))
    await setWidth(900)
    expect(status()).toHaveTextContent(t('mebel.not_saved_invalid'))
    app.unmount()
    open()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_restore') }))
    expect(await width()).toHaveValue(900)
    expect(sheetLength()).toHaveValue(null)
    expect(screen.getByLabelText(t('mebel.facade_gap'))).toHaveValue(null)
    await tick(3000)
    expect(status()).toHaveTextContent(t('mebel.not_saved_invalid'))
    expect(server.rows.get('p1')!.data).toMatchObject({ cabinets: [{ width: 600 }], defaults: { sheet: { length: 2750 }, facade: { gap: 4 } } })
    fireEvent.change(sheetLength(), { target: { value: '2750' } })
    fireEvent.change(screen.getByLabelText(t('mebel.facade_gap')), { target: { value: '4' } })
    await tick(3000)
    expect(server.rows.get('p1')!.data).toMatchObject({ cabinets: [{ width: 900 }], defaults: { sheet: { length: 2750, width: 1830 }, facade: { gap: 4 } } })
  })

  it('a position too', async () => {
    server.editElsewhere('p1', (p) => { p.cabinets[0].position.x = 600 })
    open()
    await width()
    clear(screen.getByLabelText(t('mebel.position_x')))
    app.unmount()
    open()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_restore') }))
    await width()
    expect(screen.getByLabelText(t('mebel.position_x'))).toHaveValue(null)
    await tick(3000)
    expect(server.rows.get('p1')!.data.cabinets[0].position.x).toBe(600)
  })
})

describe('a page older than the server', () => {
  const cut = async () => {
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.offcuts.cut') }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.offcuts.cut') }))
    await tick(100)
  }
  const conflict = () => screen.findByRole('dialog', { name: t('mebel.sync.conflict_title') })
  const wider = () => server.editElsewhere('p1', (p) => { p.cabinets[0].width = 900 })
  const labels = async () => {
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.export') }))
    await tick(50)
    const item = screen.queryByRole('menuitem', { name: t('mebel.labels.a4') })
    if (item) fireEvent.click(item)
    await tick(100)
  }

  it('"Kesildi" asks which copy stays, and marks nothing', async () => {
    open()
    await width()
    wider()
    await cut()
    const ask = await conflict()
    // nothing was edited here, so no edits are spoken of
    expect(ask).toHaveTextContent(t('mebel.sync.conflict_text_unedited'))
    expect(server.rows.get('p1')!.cut_at).toBeNull()
    fireEvent.click(within(ask).getByRole('button', { name: t('mebel.sync.conflict_theirs') }))
    await waitFor(async () => expect(await width()).toHaveValue(900))
    await cut()
    expect(await screen.findByTestId('cut-at')).toBeInTheDocument()
    expect(server.rows.get('p1')!.cut_at).not.toBeNull()
  })

  it('keeping the copy shown puts it on the server, then "Kesildi" is of it', async () => {
    open()
    await width()
    wider()
    await cut()
    fireEvent.click(within(await conflict()).getByRole('button', { name: t('mebel.sync.conflict_mine') }))
    await tick(1500)
    expect(server.width('p1')).toBe(600)
    expect(status()).toHaveTextContent(t('mebel.saved'))
    await cut()
    expect(server.rows.get('p1')!.cut_at).not.toBeNull()
  })

  it('a change that slips in just before "Kesildi" is refused by the server and asked about', async () => {
    open()
    await width()
    let slip = true
    server.intercept = (m, path) => { if (slip && m === 'POST' && path.endsWith('/cut')) { slip = false; wider() } return undefined }
    await cut()
    await conflict()
    expect(server.rows.get('p1')!.cut_at).toBeNull()
  })

  it('a version that moved with nothing changed does not ask', async () => {
    open()
    await width()
    server.editElsewhere('p1', () => {})
    await cut()
    expect(server.rows.get('p1')!.cut_at).not.toBeNull()
    expect(dialogs()).toHaveLength(0)
  })

  it('"Kesildi" that could not check says so, and marks nothing', async () => {
    open()
    await width()
    server.intercept = (m, path) => (m === 'GET' && path === '/mebel/projects/p1' ? new Response('{}', { status: 500 }) : undefined)
    await cut()
    expect(within(screen.getByRole('banner')).getByRole('alert')).toHaveTextContent(t('mebel.sync.check_failed'))
    expect(server.rows.get('p1')!.cut_at).toBeNull()
  })

  it('a size typed while "Kesildi" checks is not marked with the offcuts of the size before', async () => {
    open()
    await width()
    server.readTakes = 2000
    await cut()
    await setWidth(900)
    await tick(10_000)
    expect(server.calls.filter((c) => c.endsWith('/cut'))).toEqual([])
    expect(within(screen.getByRole('banner')).getByRole('alert')).toHaveTextContent(t('mebel.sync.changed_meanwhile'))
    await cut()
    await tick(3000)
    expect(server.rows.get('p1')).toMatchObject({ cut_at: expect.any(String), data: { cabinets: [{ width: 900 }] } })
  })

  it('a size typed while labels are made ready is not printed: the server does not have it yet', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    open()
    await width()
    let ready = () => {}
    server.intercept = (m, path) => (m === 'POST' && path.endsWith('/workshop-link')
      ? new Promise((r) => { ready = () => r(undefined) }) : undefined)
    await labels()
    await setWidth(900)
    await act(async () => ready())
    await tick(100)
    expect(print).not.toHaveBeenCalled()
    expect(screen.getByText(t('mebel.sync.changed_meanwhile'))).toBeInTheDocument()
  })

  it('cut on another device meanwhile: says so, and takes the mark', async () => {
    open()
    await width()
    await server.fetch('http://x/api/v1/mebel/projects/p1/cut', { method: 'POST' })
    await cut()
    expect(await screen.findByTestId('cut-at')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('mebel.offcuts.cut') })).toBeNull()
  })

  it('left with the question open and nothing edited: no edits are said to be lost', async () => {
    open('/mebel')
    await screen.findByText('Oshxona')
    await go('/mebel/p1')
    await width()
    wider()
    await cut()
    await conflict()
    await go('/mebel')
    expect(app.router.state.location.pathname).toBe('/mebel')
    expect(dialogs()).toHaveLength(0)
  })

  it('labels are not printed from it, the first time or later', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    open()
    await width()
    await labels()
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    await tick(60_000)
    wider()
    await labels()
    await conflict()
    expect(print).toHaveBeenCalledTimes(1)
  })
})

describe('a project that cannot be read', () => {
  it('opens on the copy kept here, says so, and shows the server\'s once it can', async () => {
    open()
    await width()
    await go('/mebel')
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = 900 })
    let down = true
    server.intercept = (m, path) => (down && m === 'GET' && path === '/mebel/projects/p1' ? new Response('{}', { status: 500 }) : undefined)
    await go('/mebel/p1')
    expect(await width()).toHaveValue(600)
    expect(status()).not.toHaveTextContent(t('mebel.saved'))
    expect(status()).toHaveTextContent(t('mebel.sync.old_copy', { time: '' }).split(':')[0])
    down = false
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: t('mebel.retry') }))
    await waitFor(async () => expect(await width()).toHaveValue(900))
    expect(status()).toHaveTextContent(t('mebel.saved'))
  })

  it('deleted meanwhile: the copy kept here does not say it is saved', async () => {
    open()
    await width()
    await go('/mebel')
    server.offline = true
    await go('/mebel/p1')
    await width()
    server.offline = false
    server.rows.delete('p1')
    await tick(16_000)
    expect(status()).toHaveTextContent(t('mebel.sync.gone'))
  })

  it('a new read after a failed one is loading, not failed again', async () => {
    open()
    await width()
    await go('/mebel')
    server.offline = true
    await go('/mebel/p1')
    await width()
    await go('/mebel')
    server.offline = false
    server.readTakes = 3000
    await go('/mebel/p1')
    await tick(500)
    expect(screen.queryByText(t('mebel.sync.open_failed'))).toBeNull()
    await tick(3000)
    expect(await width()).toHaveValue(600)
  })

  it('reads it again by itself when the connection returns', async () => {
    open()
    await save(700)
    await go('/mebel')
    server.offline = true
    await go('/mebel/p1')
    expect(await width()).toHaveValue(700)
    server.offline = false
    await act(async () => { window.dispatchEvent(new Event('offline')); window.dispatchEvent(new Event('online')) })
    await tick(200)
    expect(status()).toHaveTextContent(t('mebel.saved'))
  })
})

it('a copy made right after leaving the editor has the last edit', async () => {
  server.saveTakes = 1500
  open('/mebel')
  await screen.findByText('Oshxona')
  await go('/mebel/p1')
  await setWidth(710)
  const made: number[] = []
  server.intercept = (m, path, body) => {
    if (m !== 'POST' || path !== '/mebel/projects') return undefined
    made.push(body.data.cabinets[0].width)
    return new Response(JSON.stringify({ id: 'p2', name: body.name, data: body.data }), { status: 201, headers: { 'Content-Type': 'application/json' } })
  }
  await go('/mebel')
  const card = (await screen.findByText('Oshxona')).closest('li')!
  fireEvent.click(within(card).getAllByRole('button').find((b) => b.getAttribute('aria-haspopup') === 'menu')!)
  fireEvent.click(await screen.findByRole('menuitem', { name: t('mebel.list.copy') }))
  await tick(5000)
  expect(made).toEqual([710])
})
