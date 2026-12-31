import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { app, client, open, server, setUp, setWidth, status, t, tearDown, tick, width } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

beforeEach(setUp)
afterEach(async () => { vi.restoreAllMocks(); await tearDown() })

/* The two questions of the editor ("changed somewhere else", "unsaved changes found") answered at an
   awkward moment. Found by the second review of 2026-12-31. */

const sleep = (ms: number) => new Promise<undefined>((r) => { setTimeout(() => r(undefined), ms) })
const height = () => screen.getByLabelText<HTMLInputElement>(t('mebel.height'))
const elsewhere = (w: number) => server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
const isRead = (method: string, path: string) => method === 'GET' && path === '/mebel/projects/p1'
const saves = () => server.puts.map((p) => [p.body.data.cabinets[0].width, p.status])
const press = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
/** Answers the question as soon as it is on the screen. */
async function answer(name: string) {
  for (let i = 0; i < 400 && !screen.queryByRole('dialog', { name: t('mebel.sync.conflict_title') }); i++) await tick(100)
  press(name)
}
const ends = async (w: number) => {
  await tick(60_000)
  expect({ page: Number((await width()).value), server: server.width('p1') }).toEqual({ page: w, server: w })
  expect(status()).toHaveTextContent(t('mebel.saved'))
  expect(screen.queryByRole('dialog')).toBeNull()
}

describe('the server is asked for its version, and a size is typed meanwhile', () => {
  const menu = async () => { fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.export') })) }
  const cut = async () => {
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.offcuts.cut') }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.offcuts.cut') }))
    await tick(10)
  }
  const theirs = t('mebel.sync.conflict_theirs')

  it.each([['the export menu', menu], ['"Kesildi"', cut]])('%s: the other copy is chosen, and the size typed is not saved over it', async (_, check) => {
    open()
    await width()
    elsewhere(900)
    server.readTakes = 1500
    server.saveTakes = 1000
    server.saveAnswers = 1000
    await check()
    await setWidth(710)
    await answer(theirs)
    await ends(900)
    expect(saves()).toEqual([[710, 409]])
    expect(server.rows.get('p1')!.cut_at).toBeNull()
  })

  // The recheck of 2026-12-31 (saving-1): it stayed disabled for as long as the browser kept that request.
  it.each([['PUT', 30_000], ['GET', 10_000]])('the session has run out (%s) and its refresh is never answered: "Kesildi" says so and is free again', async (method, ms) => {
    open()
    await setWidth(650)
    let well = false
    server.intercept = (m, path, _b, signal) => {
      if (path === '/auth/refresh') return new Promise((_, lost) => { signal?.addEventListener('abort', () => lost(signal.reason)) })
      return m === method && !well && (m === 'PUT' || isRead(m, path)) ? new Response('{}', { status: 401 }) : undefined
    }
    await cut()
    const button = screen.getByRole('button', { name: t('mebel.offcuts.cut') })
    await tick(5000)
    expect(button).toBeDisabled()
    await tick(ms)
    expect(button).toBeEnabled()
    expect(screen.getByRole('alert')).toHaveTextContent(t(method === 'PUT' ? 'mebel.sync.cut_save_first' : 'mebel.sync.check_failed'))
    expect(server.rows.get('p1')!.cut_at).toBeNull()
    well = true
    await ends(650)
  })

  it('the save hangs until it is given up: the same', async () => {
    open()
    await width()
    elsewhere(900)
    server.readTakes = 1500
    let hangs = true
    server.intercept = (m, _p, _b, signal) => (hangs && m === 'PUT'
      ? new Promise((_, lost) => { hangs = false; signal?.addEventListener('abort', () => lost(new TypeError('aborted'))) }) : undefined)
    await menu()
    await setWidth(710)
    await answer(theirs)
    await ends(900)
  })

  it('the save landed, another device saved after it: "mine" puts it back on the server', async () => {
    open()
    await width()
    server.saveTakes = 100
    server.saveAnswers = 4000
    server.intercept = (m, path) => (isRead(m, path) ? sleep(1500) : undefined)
    await menu()
    await setWidth(710)
    await tick(1200)
    expect(server.width('p1')).toBe(710)
    elsewhere(900)
    await answer(t('mebel.sync.conflict_mine'))
    await ends(710)
  })

  it('the read after a refusal fails: "theirs" still ends in the other copy, saved', async () => {
    open()
    await width()
    elsewhere(900)
    let reads = 0
    server.intercept = async (m, path) => {
      if (!isRead(m, path)) return undefined
      reads += 1
      if (reads !== 2) return sleep(reads === 1 ? 1500 : 0)
      await sleep(3000)
      return new Response('{}', { status: 500 })
    }
    await menu()
    await setWidth(710)
    await answer(theirs)
    await ends(900)
  })
})

describe('another device puts back the size this page had changed', () => {
  /** The tab is closed: what was sent still lands, and nothing after that reaches this device. */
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
  const leftWith700 = async () => {
    open()
    await setWidth(700)
    await tick(300)
    fireEvent.change(height(), { target: { value: '' } })
    await die()
    expect(server.width('p1')).toBe(700)
  }
  const conflict = () => screen.findByRole('dialog', { name: t('mebel.sync.conflict_title') })

  it('after "Tiklash": asked about, not saved over', async () => {
    await leftWith700()
    open()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_restore') }))
    expect(await width()).toHaveValue(700)
    elsewhere(600)
    await tick(60_000)
    fireEvent.change(height(), { target: { value: '720' } })
    await tick(3000)
    await conflict()
    expect(server.width('p1')).toBe(600)
  })

  it('before the project is opened again: the question says it was changed', async () => {
    await leftWith700()
    elsewhere(600)
    open()
    expect(await screen.findByRole('dialog')).toHaveAccessibleName(t('mebel.sync.draft_title_changed'))
  })

  it('after a save whose answer was lost: asked about too', async () => {
    open()
    await width()
    server.intercept = async (m, path, body) => {
      if (m !== 'PUT') return undefined
      server.intercept = () => undefined
      await server.fetch(`http://x/api/v1${path}`, { method: m, body: JSON.stringify(body) })
      elsewhere(600)
      throw new TypeError('Failed to fetch')
    }
    await setWidth(700)
    await tick(10_000)
    await conflict()
    expect(server.width('p1')).toBe(600)
  })
})

describe('a question left open while the other device goes on saving', () => {
  it('"changed somewhere else": the copy opened is the server\'s of now', async () => {
    open()
    await width()
    elsewhere(900)
    await setWidth(710)
    await tick(2000)
    await tick(3_600_000)
    elsewhere(950)
    press(t('mebel.sync.conflict_theirs'))
    await waitFor(async () => expect(await width()).toHaveValue(950))
    await ends(950)
  })

  it('"unsaved changes found": so is the one kept', async () => {
    open()
    await setWidth(10)
    app.unmount()
    client.clear()
    open()
    await screen.findByRole('dialog', { name: t('mebel.sync.draft_title') })
    await tick(1_800_000)
    elsewhere(900)
    press(t('mebel.sync.draft_discard'))
    await waitFor(async () => expect(await width()).toHaveValue(900))
    await ends(900)
  })
})
