import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { newProject } from '@/features/mebel/engine'
import { readMebelDraft, writeMebelDraft } from '@/features/mebel/projectDraft'
import { saveBegan } from '@/features/mebel/savesUnderWay'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import * as api from '@/lib/api'
import i18n from '@/i18n'
import { useSignOut } from '../useSignOut'

vi.mock('@/lib/api', async () => ({ ...(await vi.importActual<typeof api>('@/lib/api')), logoutApi: vi.fn() }))

// The app has two such buttons at once (the side rail and the profile page).
const Out = ({ name }: { name: string }) => {
  const { signOut, leaving } = useSignOut()
  return <button aria-busy={leaving} onClick={() => void signOut()}>{name}</button>
}
const Home = () => <><Out name="out" /><Out name="out too" /></>
let router: ReturnType<typeof createMemoryRouter>
const keep = (projectId: string, name: string) =>
  writeMebelDraft({ userId: 'u1', projectId, name, data: newProject(name), baseUpdatedAt: null, known: [], editedAt: 1, writer: 'w' })
const press = (name = 'out') => act(async () => { fireEvent.click(screen.getByText(name)) })
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const signedOut = () => useAuthStore.getState().user === null

beforeEach(() => {
  localStorage.clear()
  vi.mocked(api.logoutApi).mockReset().mockResolvedValue(undefined)
  useAuthStore.setState({ user: { id: 'u1', name: 'A' } as AuthUser, isAuthenticated: true })
  router = createMemoryRouter([{ path: '/', element: <Home /> }, { path: '/login', element: <p>kirish</p> }])
  render(<ConfirmProvider><RouterProvider router={router} /></ConfirmProvider>)
})
afterEach(() => vi.useRealTimers())

describe('signing out', () => {
  it('with nothing unsaved just signs out', async () => {
    await press()
    expect(await screen.findByText('kirish')).toBeInTheDocument()
    expect(api.logoutApi).toHaveBeenCalled()
    expect(signedOut()).toBe(true)
  })

  // The editor said the edits stay on this device; the sign-out then took them without a word
  // (review 2026-12-31, accounts-2).
  it('with unsaved furniture work asks first, naming the projects', async () => {
    keep('p1', 'Oshxona'); keep('p2', 'Shkaf')
    await press()
    const ask = await screen.findByRole('dialog', { name: i18n.t('mebel.sync.signout_title') })
    expect(ask).toHaveTextContent('Oshxona')
    expect(ask).toHaveTextContent('Shkaf')
    expect(api.logoutApi).not.toHaveBeenCalled()
    fireEvent.click(within(ask).getByRole('button', { name: i18n.t('common.bekor') }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(signedOut()).toBe(false)
    expect(readMebelDraft('u1', 'p1')).not.toBeNull()
  })

  it('and goes on when that is the answer', async () => {
    keep('p1', 'Oshxona')
    await press()
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: i18n.t('auth.chiqish') }))
    expect(await screen.findByText('kirish')).toBeInTheDocument()
    expect(signedOut()).toBe(true)
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })

  it('waits for a save still on its way, and does not ask about work it saved', async () => {
    keep('p1', 'Oshxona')
    let land = () => {}
    saveBegan({ projectId: 'p1', writer: 'w', handOver() {}, done: new Promise<void>((r) => { land = () => { localStorage.clear(); r() } }) })
    await press()
    expect(api.logoutApi).not.toHaveBeenCalled()
    await act(async () => land())
    expect(await screen.findByText('kirish')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  // session-2 of the recheck of PR #700: the access token had run out, and the save of a room left a moment
  // ago was waiting for a slow refresh. The sign-out gave that up, and the edit was gone without a word.
  it('waits for a room\'s save too, one waiting for a slow refresh of the session', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let renewed = false
    const saved: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      if (String(url).endsWith('/auth/refresh')) {
        await new Promise((r, no) => { setTimeout(r, 3000); init.signal?.addEventListener('abort', () => no(init.signal!.reason as Error)) })
        renewed = true
      } else if (init.method === 'PATCH' && renewed) saved.push(JSON.parse(String(init.body)))
      return new Response('{}', { status: renewed ? 200 : 401, headers: { 'Content-Type': 'application/json' } })
    }))
    const save = api.updateRoom('r1', { name: 'Yotoqxona' }).catch(() => {})
    await later(500)
    await press()
    await later(1000)
    expect(signedOut()).toBe(false)
    await later(3000)
    await save
    expect(saved).toEqual([{ name: 'Yotoqxona' }])
    expect(signedOut()).toBe(true)
    vi.unstubAllGlobals()
  })

  // The recheck of 2026-12-31 (accounts-1): the button stayed busy for as long as the browser kept the
  // request open, and the person signed in.
  it('goes on without the server when it never answers, and gives the request up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(api.logoutApi).mockReturnValue(new Promise(() => {}))
    await press()
    await later(2000)
    expect(screen.getByText('out')).toHaveAttribute('aria-busy', 'true')
    await later(6000)
    expect(screen.getByText('kirish')).toBeInTheDocument()
    expect(signedOut()).toBe(true)
    // Answered late, it would take the next person's session with it.
    expect(vi.mocked(api.logoutApi).mock.calls[0][0]?.aborted).toBe(true)
    act(() => useAuthStore.getState().setAuthenticated({ id: 'u2', name: 'B' } as AuthUser))
    await act(() => router.navigate('/'))
    expect(screen.getByText('out')).toHaveAttribute('aria-busy', 'false')
  })

  // The second review of 2026-12-31 (wholeapp-2): each press waited for the save on its own.
  describe('pressed again during that wait', () => {
    let land: () => void
    beforeEach(async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      keep('p1', 'Oshxona')
      saveBegan({ projectId: 'p1', writer: 'w', handOver() {}, done: new Promise<void>((r) => { land = r }) })
      await press()
      await later(2500)
      await press()
      await press('out too')
    })
    afterEach(async () => { land(); await later(6000) })
    const asked = () => screen.findByRole('dialog', { name: i18n.t('mebel.sync.signout_title') })

    it('"Bekor" is the end of it, whenever the save lands', async () => {
      expect(screen.getByText('out')).toHaveAttribute('aria-busy', 'true')
      expect(screen.getByText('out too')).toHaveAttribute('aria-busy', 'true')
      await later(2600)
      fireEvent.click(within(await asked()).getByRole('button', { name: i18n.t('common.bekor') }))
      await later(300)
      land()
      await later(10_000)
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(signedOut()).toBe(false)
      expect(api.logoutApi).not.toHaveBeenCalled()
      expect(screen.getByText('out')).toHaveAttribute('aria-busy', 'false')
      await press() // and a new press asks anew
      expect(await asked()).toBeInTheDocument()
      fireEvent.click(within(await asked()).getByRole('button', { name: i18n.t('common.bekor') }))
    })

    it('signs out once: the next person to sign in stays signed in', async () => {
      await later(2600)
      fireEvent.click(within(await asked()).getByRole('button', { name: i18n.t('auth.chiqish') }))
      expect(await screen.findByText('kirish')).toBeInTheDocument()
      act(() => useAuthStore.getState().setAuthenticated({ id: 'u2', name: 'B' } as AuthUser))
      await later(10_000)
      expect(useAuthStore.getState().user?.id).toBe('u2')
      expect(api.logoutApi).toHaveBeenCalledTimes(1)
    })

    it('someone else signed in during the wait: they are not signed out', async () => {
      act(() => useAuthStore.getState().setAuthenticated({ id: 'u2', name: 'B' } as AuthUser))
      await later(10_000)
      expect(useAuthStore.getState().user?.id).toBe('u2')
      expect(api.logoutApi).not.toHaveBeenCalled()
    })
  })
})
