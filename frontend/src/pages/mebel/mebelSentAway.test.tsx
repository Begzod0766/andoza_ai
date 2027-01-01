import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from '@testing-library/react'
import { followOtherTabs } from '@/store/authStore'
import { dialogs, go, open, server, setUp, setWidth, t, tearDown, tick } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

/*
 * The recheck of PR #703 (session-safari-question): the account signs out in another tab while a save here
 * waits for the session to be renewed. This page starts over, and that save fails for it. Safari fires
 * beforeunload only after that: it asked "leave this page?", with the signed-out account's project on
 * screen until someone answered.
 */
let reloads = 0
let stop = () => {}
beforeEach(() => {
  setUp()
  reloads = 0
  stop = followOtherTabs(() => { reloads += 1 })
})
afterEach(async () => { stop(); await tearDown() })

const asksToClose = () => {
  const closing = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(closing)
  return closing.defaultPrevented
}
const signedOutElsewhere = () => act(async () => {
  const newValue = JSON.stringify({ state: { user: null, isAuthenticated: false }, version: 0 })
  window.dispatchEvent(new StorageEvent('storage', { key: 'uy-tamir-auth', newValue }))
})

it('a page sent away by a sign-out in another tab does not ask to stay', async () => {
  const saves = vi.fn((_: string, init: RequestInit = {}) => new Promise<Response>((_answer, no) => {
    init.signal?.addEventListener('abort', () => no(init.signal!.reason as Error))
  }))
  server.intercept = (method) => (method === 'PUT' ? new Response('{}', { status: 401 }) : undefined)
  open()
  await setWidth(701)
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (String(url).endsWith('/auth/refresh') ? saves(url, init) : server.fetch(url, init)))
  await tick(1100)
  expect(saves).toHaveBeenCalledTimes(1)
  expect(asksToClose()).toBe(false)
  await signedOutElsewhere()
  await tick(10)
  expect(reloads).toBe(1)
  expect(asksToClose()).toBe(false)
})

// studio-705-4 of the check of PR #705: the reload is a question of the studio's, answered "stay".
it('a page that was to start over and stayed asks about unsaved edits again', async () => {
  await signedOutElsewhere()
  expect(reloads).toBe(1)
  await tick(10_000)
  open()
  await setWidth(701)
  server.offline = true
  await tick(1100)
  expect(asksToClose()).toBe(true)
  await go('/mebel')
  expect(dialogs()[0]).toHaveTextContent(t('mebel.sync.leave_go'))
})
