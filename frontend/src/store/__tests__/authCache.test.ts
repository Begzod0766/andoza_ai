import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { newProject } from '@/features/mebel/engine'
import { readMebelDraft, writeMebelDraft } from '@/features/mebel/projectDraft'
import { queryClient } from '@/lib/queryClient'
import { followOtherTabs, onSignInElsewhere, useAuthStore, type AuthUser } from '../authStore'

const user = (id: string) => ({ id, name: id }) as AuthUser
const cached = () => queryClient.getQueryData(['mebel', 'projects'])
const settle = () => new Promise((r) => setTimeout(r, 5))
const keepDraft = (userId: string) =>
  writeMebelDraft({ userId, projectId: 'p1', name: 'x', data: newProject('x'), baseUpdatedAt: null, known: [], editedAt: 1, writer: 'w' })

beforeEach(() => {
  localStorage.clear()
  queryClient.clear()
  useAuthStore.setState({ user: user('u1'), isAuthenticated: true })
  queryClient.setQueryData(['mebel', 'projects'], [{ id: 'p1', name: "Birinchi foydalanuvchi loyihasi" }])
})
afterEach(() => queryClient.clear())

describe('what the last account read (react-query cache)', () => {
  it('is gone after signing out', async () => {
    useAuthStore.getState().logout()
    await settle()
    expect(cached()).toBeUndefined()
  })

  it('is gone after the session ran out, while the drafts wait for the same person', async () => {
    keepDraft('u1')
    useAuthStore.getState().logout({ keepDrafts: true })
    await settle()
    expect(cached()).toBeUndefined()
    expect(readMebelDraft('u1', 'p1')).not.toBeNull()
    useAuthStore.getState().setAuthenticated(user('u1'))
    expect(readMebelDraft('u1', 'p1')).not.toBeNull()
  })

  it('is gone as soon as someone else signs in, with their drafts', () => {
    keepDraft('u1')
    useAuthStore.getState().setAuthenticated(user('u2'))
    expect(cached()).toBeUndefined()
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })

  it('stays when the session check finds the same account', async () => {
    useAuthStore.getState().setAuthenticated({ ...user('u1'), name: 'Yangi ism' })
    await settle()
    expect(cached()).toBeDefined()
  })

  // Signing out from the shop's "Buyurtmalarim" (a public route) asked for the orders again with no
  // session, and the 401 loaded /login a second time (review 2026-12-31, accounts-3).
  it('is not read again at a sign-out for the page still on screen, and goes when that page does', async () => {
    let calls = 0
    const orders = new QueryObserver(queryClient, { queryKey: ['orders'], queryFn: async () => { calls += 1; return ['buyurtma'] } })
    const off = orders.subscribe(() => {})
    await vi.waitFor(() => expect(orders.getCurrentResult().data).toEqual(['buyurtma']))
    useAuthStore.getState().logout()
    await settle()
    expect(calls).toBe(1)
    off()
    await settle()
    expect(queryClient.getQueryData(['orders'])).toBeUndefined()
  })

  it('a query the next page shows too is not taken from under it', async () => {
    const shop = () => new QueryObserver(queryClient, { queryKey: ['furniture'], queryFn: async () => ['stol'], staleTime: Infinity })
    const offA = shop().subscribe(() => {})
    await vi.waitFor(() => expect(queryClient.getQueryData(['furniture'])).toEqual(['stol']))
    useAuthStore.getState().logout()
    offA()
    const offB = shop().subscribe(() => {})
    await settle()
    expect(queryClient.getQueryData(['furniture'])).toEqual(['stol'])
    offB()
    await settle()
    expect(queryClient.getQueryData(['furniture'])).toBeUndefined()
  })


  it('a sign-out removes the unsaved projects kept on this device', () => {
    keepDraft('u1')
    useAuthStore.getState().logout()
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })

  it('a public page that is loading when the session runs out still gets its data', async () => {
    let calls = 0
    const observer = new QueryObserver(queryClient, {
      queryKey: ['public', 'materials'],
      queryFn: async () => { calls += 1; await new Promise((r) => setTimeout(r, 20)); return `javob ${calls}` },
    })
    const off = observer.subscribe(() => {})
    useAuthStore.getState().logout({ keepDrafts: true })
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toMatch(/^javob/))
    expect(observer.getCurrentResult().isPending).toBe(false)
    off()
  })
})

// Another tab of this browser: its write to localStorage reaches this one as a storage event.
describe('another tab', () => {
  const reload = vi.fn()
  let stop = () => {}
  const stored = (u: AuthUser | null, key = 'uy-tamir-auth') => window.dispatchEvent(new StorageEvent('storage', {
    key, newValue: JSON.stringify({ state: { user: u, isAuthenticated: !!u }, version: 0 }),
  }))
  beforeEach(() => { reload.mockClear(); stop = followOtherTabs(reload) })
  afterEach(() => stop())

  it('signed in as someone else: this one starts over, as theirs', () => {
    stored(user('u2'))
    expect(reload).toHaveBeenCalledTimes(1)
  })
  it('signed out: this one does not stay on the account\'s pages', () => {
    stored(null)
    expect(reload).toHaveBeenCalledTimes(1)
  })
  it('the same account, another key or a value that cannot be read changes nothing', () => {
    stored({ ...user('u1'), name: 'Yangi ism' })
    stored(user('u2'), 'boshqa')
    window.dispatchEvent(new StorageEvent('storage', { key: 'uy-tamir-auth', newValue: '{buzuq' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'uy-tamir-auth', newValue: null }))
    expect(reload).not.toHaveBeenCalled()
  })
  it('a tab with nobody signed in is left alone', () => {
    useAuthStore.setState({ user: null, isAuthenticated: false })
    stored(user('u2'))
    expect(reload).not.toHaveBeenCalled()
  })
  // wholeapp-3 of the second review: the reload had left it on an empty form for good.
  it('but one on the sign-in form goes on, once someone is signed in', () => {
    const go = vi.fn()
    const off = onSignInElsewhere(go)
    stored(user('u1'))
    expect(go).not.toHaveBeenCalled() // signed in here
    useAuthStore.setState({ user: null, isAuthenticated: false })
    stored(null)
    expect(go).not.toHaveBeenCalled()
    stored(user('u1'))
    expect(go).toHaveBeenCalledTimes(1)
    off()
    stored(user('u1'))
    expect(go).toHaveBeenCalledTimes(1)
  })

  // The recheck of 2026-12-31 (accounts-2): the tab was put away, or its form still loading, when the
  // person signed in in the other one.
  describe('a sign-in form that was not listening', () => {
    const go = vi.fn()
    let off = () => {}
    let session: () => Promise<Response>
    let asked: string[]
    const json = (status: number, body: unknown = {}) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    /** What the other tab left in localStorage. This one, signed out, does not know of it. */
    const remember = (u: AuthUser | null) =>
      localStorage.setItem('uy-tamir-auth', JSON.stringify({ state: { user: u, isAuthenticated: !!u }, version: 0 }))
    beforeEach(() => {
      go.mockClear()
      asked = []
      session = async () => json(200, user('u1'))
      vi.stubGlobal('fetch', vi.fn((url: string) => {
        asked.push(String(url).replace(/^.*\/api\/v1/, ''))
        return String(url).endsWith('/auth/me') ? session() : Promise.resolve(json(401))
      }))
      useAuthStore.setState({ user: null, isAuthenticated: false })
    })
    afterEach(() => { off(); vi.unstubAllGlobals() })

    it('goes on as it opens, once the server confirms the session', async () => {
      remember(user('u1'))
      let answer = (_: Response) => {}
      session = () => new Promise((r) => { answer = r })
      off = onSignInElsewhere(go)
      await settle()
      expect(go).not.toHaveBeenCalled()
      answer(json(200, user('u1')))
      await settle()
      expect(go).toHaveBeenCalledTimes(1)
    })
    it('stays when the session has run out: the page would only send it back', async () => {
      remember(user('u1'))
      session = async () => json(401)
      off = onSignInElsewhere(go)
      await settle()
      expect(asked).toEqual(['/auth/me', '/auth/refresh'])
      expect(go).not.toHaveBeenCalled()
    })
    it('stays when the server cannot be reached', async () => {
      remember(user('u1'))
      session = async () => { throw new TypeError('Failed to fetch') }
      off = onSignInElsewhere(go)
      await settle()
      expect(go).not.toHaveBeenCalled()
    })
    it('after a sign-out does not ask: made offline, it leaves a session that still works', async () => {
      remember(null)
      off = onSignInElsewhere(go)
      await settle()
      expect(asked).toEqual([])
      expect(go).not.toHaveBeenCalled()
    })
    it('looks again when the browser brings the page back as it was', async () => {
      remember(null)
      off = onSignInElsewhere(go)
      remember(user('u1'))
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }))
      await settle()
      expect(go).not.toHaveBeenCalled() // an ordinary load: looked already
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      await settle()
      expect(go).toHaveBeenCalledTimes(1)
    })
    it('does nothing once the form is gone', async () => {
      remember(user('u1'))
      off = onSignInElsewhere(go)
      off()
      await settle()
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      await settle()
      expect(go).not.toHaveBeenCalled()
    })
  })
})
