import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { tryRefresh } from '@/lib/api/client'
import { followOtherTabs, useAuthStore, type AuthUser } from '@/store/authStore'
import { RootLayout } from './RootLayout'

/*
 * session-1 of the recheck of PR #700: the person signs out in another tab while this one still waits to
 * hear who is signed in. It loads again, but goes on running until the new page is here (0.1 to 4 s).
 */
const KEY = 'uy-tamir-auth'
const ali = { id: 'u1', name: 'Ali' } as AuthUser
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const remembered = () => (JSON.parse(localStorage.getItem(KEY)!) as { state: { user: AuthUser | null } }).state.user
let answers: Record<string, () => Response>
let givenUp: string[]
let stop = () => {}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  answers = { '/auth/me': () => json(200, ali), '/auth/refresh': () => json(200) }
  givenUp = []
  // Every answer takes three seconds, unless the request is given up.
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => new Promise((answer, no) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    init.signal?.addEventListener('abort', () => { givenUp.push(path); no(init.signal!.reason as Error) })
    setTimeout(() => answer(answers[path]()), 3000)
  })))
  useAuthStore.setState({ user: ali, isAuthenticated: true })
  stop = followOtherTabs(() => {}) // the new page is still loading
})
afterEach(() => { stop(); vi.unstubAllGlobals(); vi.useRealTimers() })

/** The other tab's write to localStorage, and this one hears of it. */
const elsewhere = (user: AuthUser | null) => {
  const newValue = JSON.stringify({ state: { user, isAuthenticated: !!user }, version: 0 })
  localStorage.setItem(KEY, newValue)
  window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue }))
}
const open = () => {
  const router = createMemoryRouter([{ element: <RootLayout />, children: [{ path: '/', element: <p>sahifa</p> }] }])
  render(<RouterProvider router={router} />)
  expect(screen.getByText('sahifa')).toBeInTheDocument()
}

it('an answer that comes meanwhile does not sign them in again, in either tab', async () => {
  open()
  await tick(1000)
  elsewhere(null)
  await tick(5000)
  expect(remembered()).toBeNull()
})

it('nor does a renewed session replace the one of whoever signed in there', async () => {
  answers['/auth/me'] = () => json(401)
  open()
  await tick(4000) // asked, refused, and on its way to renew the session
  elsewhere({ id: 'u2', name: 'Vali' } as AuthUser)
  await tick(5000)
  expect(givenUp).toContain('/auth/refresh') // its answer would bring Ali's cookies
  expect(remembered()?.id).toBe('u2')
})

it('the same person signed in again, or a new name, gives nothing up', async () => {
  const renewed = tryRefresh()
  await tick(1000)
  elsewhere({ ...ali, name: 'Ali Valiyev' })
  await tick(3000)
  expect(await renewed).toBe(true)
  expect(givenUp).toEqual([])
})
