import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, vi } from 'vitest'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { ToastProvider } from '@/components/ui/Toast'
import { newProject } from '@/features/mebel/engine'
import { appUpdate } from '@/lib/appUpdate'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import i18n, { type TKey } from '@/i18n'
import MebelListPage from './MebelListPage'
import MebelProjectPage from './MebelProjectPage'
import { FakeMebelServer } from './fakeMebelServer'

/** The /mebel list and editor as in the app: one data router, one query client, one fake server.
 *  For tests of saving; each test file mocks the 3D view itself (vi.mock works per file). */
export const t = (k: string, o?: Record<string, unknown>) => String(i18n.t(k as TKey, o))
export let server: FakeMebelServer
export let client: QueryClient
/** The last mounted page. */
export let app: { router: ReturnType<typeof createMemoryRouter>; unmount(): void }

export function open(path = '/mebel/p1') {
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
export const go = (to: string | number) => act(async () => { await app.router.navigate(to as string) })
export const width = () => screen.findByLabelText<HTMLInputElement>(t('mebel.width'))
export const setWidth = async (v: number) => fireEvent.change(await width(), { target: { value: String(v) } })
export const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
export const status = () => within(screen.getByRole('banner')).getByRole('status')
export const save = async (v: number) => { await setWidth(v); await tick(1100); await waitFor(() => expect(server.width('p1')).toBe(v)) }
/** For an answer of the server's that takes this long. */
export const wait = (ms: number) => new Promise<undefined>((r) => { setTimeout(() => r(undefined), ms) })
export const dialogs = () => screen.queryAllByRole('dialog')
export const press = async (name: string) => { fireEvent.click(await screen.findByRole('button', { name })); await tick(100) }
export const inDialog = async (name: string) => {
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }))
  await tick(100)
}
/** Looked at twice a second: nothing else may come on screen, not even for a moment. */
export const staysAt = async (w: number, ms: number) => {
  for (let left = ms; left > 0; left -= 500) {
    expect(await width()).toHaveValue(w)
    await tick(500)
  }
}
export const savedAs = async (w: number) => {
  expect(await width()).toHaveValue(w)
  expect(status()).toHaveTextContent(t('mebel.saved'))
  expect(server.width('p1')).toBe(w)
  expect(dialogs()).toHaveLength(0)
}
/** To the list and back: a save still on its way is waited for, up to five seconds. */
export const reopen = async () => { await go('/mebel'); await go('/mebel/p1'); await tick(5100) }

export function setUp() {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  server = new FakeMebelServer()
  server.add('p1', newProject('Oshxona'))
  server.add('p2', newProject('Shkaf'))
  vi.stubGlobal('fetch', server.fetch)
  // the app's own cache time: 5 minutes (lib/queryClient)
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000, retry: false } } })
  useAuthStore.setState({ user: { id: 'u1', name: 'A' } as AuthUser, isAuthenticated: true })
}
export async function tearDown() {
  appUpdate.reset()
  app?.unmount()
  // A save still on its way is remembered by the module, and would hold up the next test's page.
  await vi.advanceTimersByTimeAsync(60_000)
  vi.useRealTimers()
  vi.unstubAllGlobals()
}
