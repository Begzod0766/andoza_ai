import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { ToastProvider } from '@/components/ui/Toast'
import { newProject } from '@/features/mebel/engine'
import { appUpdate, newVersionFound } from '@/lib/appUpdate'
import { reloadSafely } from '@/lib/safeReload'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import i18n from '@/i18n'
import MebelListPage from './MebelListPage'
import MebelProjectPage from './MebelProjectPage'
import { FakeMebelServer } from './fakeMebelServer'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)
let server: FakeMebelServer
let client: QueryClient
/** The last mounted page, as the app: list and editor under one data router and one query client. */
let app: { router: ReturnType<typeof createMemoryRouter>; unmount(): void }

function open(path = '/mebel/p1') {
  const router = createMemoryRouter([
    { path: '/mebel', element: <MebelListPage /> },
    { path: '/mebel/:id', element: <MebelProjectPage /> },
  ], { initialEntries: [path] })
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <ToastProvider><ConfirmProvider><RouterProvider router={router} /></ConfirmProvider></ToastProvider>
    </QueryClientProvider>,
  )
  app = { router, unmount }
}
const go = (to: string | number) => act(async () => { await app.router.navigate(to as string) })
const width = () => screen.findByLabelText<HTMLInputElement>(t('mebel.width'))
const setWidth = async (v: number) => fireEvent.change(await width(), { target: { value: String(v) } })
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const status = () => within(screen.getByRole('banner')).getByRole('status')
const save = async (v: number) => { await setWidth(v); await tick(1100); await waitFor(() => expect(server.width('p1')).toBe(v)) }

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  server = new FakeMebelServer()
  server.add('p1', newProject('Oshxona'))
  server.add('p2', newProject('Shkaf'))
  vi.stubGlobal('fetch', server.fetch)
  // the app's own cache time: 5 minutes (lib/queryClient)
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000, retry: false } } })
  useAuthStore.setState({ user: { id: 'u1', name: 'A' } as AuthUser, isAuthenticated: true })
})
afterEach(() => { appUpdate.reset(); app?.unmount(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('reopening a project', () => {
  it('shows the saved sizes, and the next edit keeps them', async () => {
    open()
    await save(700)
    await go('/mebel')
    await go('/mebel/p1')
    expect(await width()).toHaveValue(700)
    fireEvent.change(screen.getByLabelText(t('mebel.height')), { target: { value: '800' } })
    await tick(1100)
    await waitFor(() => expect(server.rows.get('p1')!.data.cabinets[0]).toMatchObject({ width: 700, height: 800 }))
  })

  it('shows what another device saved meanwhile', async () => {
    open()
    await width()
    await go('/mebel')
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = 900 })
    await go('/mebel/p1')
    expect(await width()).toHaveValue(900)
  })

  it('the list shows the new name and the Kesildi mark', async () => {
    open('/mebel')
    await screen.findByText('Oshxona')
    await go('/mebel/p1')
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.rename', { name: 'Oshxona' }) }))
    const title = screen.getByRole('textbox', { name: t('mebel.project_name') })
    fireEvent.change(title, { target: { value: 'Oshxona Chilonzor' } })
    fireEvent.keyDown(title, { key: 'Enter' })
    await tick(1100)
    fireEvent.click(screen.getByRole('button', { name: t('mebel.offcuts.cut') }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.offcuts.cut') }))
    await screen.findByTestId('cut-at')
    await go('/mebel')
    const card = (await screen.findByText('Oshxona Chilonzor')).closest('li')!
    expect(card).toHaveTextContent('Kesildi')
  })
})

describe('a save that fails', () => {
  it('is tried again by itself until it lands', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    await tick(1500)
    expect(status()).not.toHaveTextContent(t('mebel.saved'))
    server.offline = false
    await tick(60_000)
    expect(server.width('p1')).toBe(700)
    expect(status()).toHaveTextContent(t('mebel.saved'))
  })

  it('goes at once when the internet is back', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    await tick(1500)
    server.offline = false
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await tick(100)
    expect(server.width('p1')).toBe(700)
  })

  it('can be tried again with a button', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    await tick(1500)
    server.offline = false
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: t('mebel.retry') }))
    await tick(100)
    expect(server.width('p1')).toBe(700)
  })

  it('one the server refused is not sent again and again', async () => {
    server.intercept = (method) => method === 'PUT' ? new Response('{"detail":"x"}', { status: 422, headers: { 'Content-Type': 'application/json' } }) : undefined
    open()
    await setWidth(700)
    await tick(300_000)
    expect(server.calls.filter((c) => c.startsWith('PUT'))).toHaveLength(1)
    expect(status()).not.toHaveTextContent(t('mebel.saved'))
  })

  it('an answer that never comes does not hold back the next edits', async () => {
    let hang = true
    server.intercept = (method, _p, _b, signal) => method === 'PUT' && hang
      ? new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))) : undefined
    open()
    await setWidth(700)
    await tick(1500)
    hang = false
    await setWidth(710)
    await tick(60_000)
    expect(server.width('p1')).toBe(710)
  })
})

describe('unsaved work', () => {
  it('an invalid field does not drop the valid edit made just before it', async () => {
    open()
    await setWidth(700)
    await tick(200)
    fireEvent.change(screen.getByLabelText(t('mebel.height')), { target: { value: '10' } })
    await tick(2000)
    expect(server.width('p1')).toBe(700)
    expect(status()).toHaveTextContent(t('mebel.not_saved_invalid'))
  })

  it('edits made after an invalid field are offered back on the next opening', async () => {
    open()
    fireEvent.change(await screen.findByLabelText(t('mebel.height')), { target: { value: '10' } })
    await setWidth(700)
    await tick(500)
    app.unmount()
    open()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_restore') }))
    expect(await width()).toHaveValue(700)
    expect(screen.getByLabelText(t('mebel.height'))).toHaveValue(10)
  })

  it('edits that never reached the server are offered back, and saved once restored', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    await tick(1500)
    app.unmount()
    server.offline = false
    client.clear()
    open()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_restore') }))
    expect(await width()).toHaveValue(700)
    await tick(1500)
    expect(server.width('p1')).toBe(700)
    app.unmount()
    open()
    expect(await width()).toHaveValue(700)
    expect(screen.queryByRole('button', { name: t('mebel.sync.draft_restore') })).toBeNull()
  })

  it('the server copy can be kept instead', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    await tick(1500)
    app.unmount()
    server.offline = false
    open()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_discard') }))
    expect(await width()).toHaveValue(600)
    await tick(5000)
    expect(server.width('p1')).toBe(600)
  })

  it('leaving with a save that failed asks first', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    await tick(1500)
    await go('/mebel')
    const ask = await screen.findByRole('dialog', { name: t('mebel.sync.leave_title') })
    expect(app.router.state.location.pathname).toBe('/mebel/p1')
    fireEvent.click(within(ask).getByRole('button', { name: t('mebel.sync.leave_go') }))
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/mebel'))
  })

  it('leaving with everything saved, or a save on its way, does not ask', async () => {
    open()
    await setWidth(700)
    await go('/mebel')
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/mebel'))
    await tick(100)
    expect(server.width('p1')).toBe(700)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('coming back offline shows the project, not an error page', async () => {
    open()
    await save(700)
    await go('/mebel')
    server.offline = true
    await go('/mebel/p1')
    expect(await width()).toHaveValue(700)
    expect(screen.queryByText(t('mebel.load_failed'), { exact: false })).toBeNull()
  })
})

describe('two devices', () => {
  // The question opens by itself, maybe under someone still typing: Enter must not drop their edits.
  it('the question does not put the focus on an answer', async () => {
    open()
    await width()
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    await setWidth(700)
    await tick(1500)
    const ask = await screen.findByRole('dialog', { name: t('mebel.sync.conflict_title') })
    await waitFor(() => expect(ask).toHaveFocus())
  })

  it('a draft older than the server copy offers the server copy first', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    await tick(1500)
    app.unmount()
    server.offline = false
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    client.clear()
    open()
    const ask = await screen.findByRole('dialog', { name: t('mebel.sync.draft_title_changed') })
    expect(within(ask).getAllByRole('button').map((b) => b.textContent)).toEqual([t('mebel.sync.draft_discard'), t('mebel.sync.draft_restore')])
    await waitFor(() => expect(ask).toHaveFocus())
  })

  it('a save over someone else\'s newer copy is stopped, and the person chooses theirs', async () => {
    open()
    await width()
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    await setWidth(700)
    await tick(1500)
    expect(server.rows.get('p1')!.data.cabinets[0]).toMatchObject({ width: 600, height: 900 })
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.conflict_theirs') }))
    await waitFor(() => expect(screen.getByLabelText(t('mebel.height'))).toHaveValue(900))
    expect(await width()).toHaveValue(600)
    await tick(5000)
    expect(server.okPuts()).toHaveLength(0)
  })

  it('or keeps their own, which replaces it', async () => {
    open()
    await width()
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    await setWidth(700)
    await tick(1500)
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.conflict_mine') }))
    await tick(1500)
    expect(server.rows.get('p1')!.data.cabinets[0]).toMatchObject({ width: 700, height: 720 })
    expect(status()).toHaveTextContent(t('mebel.saved'))
    await setWidth(710)
    await tick(1500)
    expect(server.width('p1')).toBe(710)
  })

  it('a save whose answer was lost is not taken for someone else\'s', async () => {
    open()
    await width()
    let lose = true
    server.intercept = async (method, path, body) => {
      if (method !== 'PUT' || !lose) return undefined
      lose = false
      await server.fetch(`http://x/api/v1${path}`, { method, body: JSON.stringify(body) })
      throw new TypeError('Failed to fetch')
    }
    await setWidth(700)
    await tick(1500)
    await setWidth(710)
    await tick(60_000)
    expect(server.width('p1')).toBe(710)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(status()).toHaveTextContent(t('mebel.saved'))
  })

  it('a slow save never lands over a newer one', async () => {
    let release = () => {}
    let first = true
    server.intercept = (method) => {
      if (method !== 'PUT' || !first) return undefined
      first = false
      return new Promise((resolve) => { release = () => resolve(undefined) })
    }
    open()
    await setWidth(700)
    await tick(1100)
    await setWidth(710)
    await tick(1100)
    await act(async () => release())
    await tick(1500)
    expect(server.puts.map((p) => p.body.data.cabinets[0].width)).toEqual([700, 710])
    expect(server.width('p1')).toBe(710)
  })
})

describe('an update of the site', () => {
  it('saves the open project before the page reloads', async () => {
    open()
    await setWidth(700)
    const reload = vi.fn(() => expect(server.width('p1')).toBe(700))
    let ok: boolean | undefined
    await act(async () => { ok = await reloadSafely({ reload }) })
    expect(ok).toBe(true)
    expect(reload).toHaveBeenCalled()
    expect(server.okPuts()).toHaveLength(1)
  })

  it('does not reload over work that could not be saved', async () => {
    open()
    await width()
    server.offline = true
    await setWidth(700)
    const reload = vi.fn()
    await act(async () => { expect(await reloadSafely({ reload })).toBe(false) })
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('an update found by the page itself', () => {
  it('is offered while a project is open, and taken at once after it closed', async () => {
    const apply = vi.fn()
    open()
    await width()
    await newVersionFound(apply, { pathname: '/mebel/p1', build: async () => 'old' })
    expect(apply).not.toHaveBeenCalled()
    await go('/mebel')
    await tick(10)
    await newVersionFound(apply, { pathname: '/mebel', build: async () => 'old' })
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('waits for the save still on its way after the project was left', async () => {
    let release = () => {}
    server.intercept = (method) => method === 'PUT' ? new Promise((resolve) => { release = () => resolve(undefined) }) : undefined
    open()
    await setWidth(700)
    await go('/mebel')
    const reload = vi.fn(() => expect(server.width('p1')).toBe(700))
    let done: Promise<boolean>
    await act(async () => { done = reloadSafely({ reload }) })
    expect(reload).not.toHaveBeenCalled()
    await act(async () => { release(); await done })
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('history from one project to another', () => {
  it('shows the project of the address, and saves only into it', async () => {
    open()
    await width()
    await go('/mebel/p2')
    await screen.findByRole('heading', { name: 'Shkaf' })
    await setWidth(800)
    await tick(1500)
    expect(server.width('p2')).toBe(800)
    await go(-1)
    await screen.findByRole('heading', { name: 'Oshxona' })
    expect(await width()).toHaveValue(600)
    await setWidth(650)
    await tick(1500)
    expect(server.rows.get('p1')!.data).toMatchObject({ name: 'Oshxona' })
    expect([server.width('p1'), server.width('p2')]).toEqual([650, 800])
  })
})
