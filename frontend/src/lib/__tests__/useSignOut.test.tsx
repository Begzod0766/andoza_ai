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

const Home = () => { const signOut = useSignOut(); return <button onClick={() => void signOut()}>out</button> }
let router: ReturnType<typeof createMemoryRouter>
const keep = (projectId: string, name: string) =>
  writeMebelDraft({ userId: 'u1', projectId, name, data: newProject(name), baseUpdatedAt: null, known: [], editedAt: 1, writer: 'w' })
const press = () => act(async () => { fireEvent.click(screen.getByText('out')) })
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
})
