import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { unsavedMebelProjects } from '@/features/mebel/projectDraft'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { app, client, go, open, server, setUp, setWidth, t, tearDown, tick, width } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

beforeEach(setUp)
afterEach(async () => { vi.restoreAllMocks(); await tearDown() })

const height = () => screen.getByLabelText<HTMLInputElement>(t('mebel.height'))
const person = (id: string, is_guest = false) => ({ id, name: id, is_guest }) as AuthUser

/** The page is loaded afresh, as `user`. The mobile app writes the account into localStorage itself and
 *  then opens the page (andoza_ai_mobile, studioAuthSeedJs), so the store never sees the change. */
async function load(user: AuthUser, path = '/mebel/p1') {
  app?.unmount()
  client.clear()
  localStorage.setItem('uy-tamir-auth', JSON.stringify({ state: { user, isAuthenticated: true }, version: 0 }))
  await act(async () => { await useAuthStore.persist.rehydrate() })
  open(path)
  act(() => useAuthStore.getState().setAuthenticated(user)) // RootLayout, once the server has answered
}

// The second review of 2026-12-31 (wholeapp-1).
describe('a guest of the mobile app with edits only this device has', () => {
  const restore = () => screen.findByRole('button', { name: t('mebel.sync.draft_restore') })
  beforeEach(async () => {
    await load(person('guest', true))
    fireEvent.change(await width(), { target: { value: '' } })
    fireEvent.change(height(), { target: { value: '930' } })
    await tick(3000)
    expect(server.rows.get('p1')!.data.cabinets[0]).toMatchObject({ width: 600, height: 720 })
  })

  it('signs in to an account they have: the edits are offered there', async () => {
    await load(person('u2'))
    fireEvent.click(await restore())
    await width()
    expect(height()).toHaveValue(930)
    await setWidth(610)
    await tick(3000)
    expect(server.rows.get('p1')!.data.cabinets[0]).toMatchObject({ width: 610, height: 930 })
  })

  it('also when the list is opened first, and a sign-out from there names the project', async () => {
    await load(person('u2'), '/mebel')
    await screen.findByText('Oshxona')
    expect(unsavedMebelProjects('u2')).toEqual(['Oshxona'])
    await go('/mebel/p1')
    expect(await restore()).toBeInTheDocument()
  })

  it('signs up (the same account, no longer a guest): the same', async () => {
    await load(person('guest'))
    fireEvent.click(await restore())
    await width()
    expect(height()).toHaveValue(930)
  })

  it('someone else signs in on the device: the project is not theirs, and nothing of it is shown', async () => {
    const row = server.rows.get('p1')!
    server.rows.delete('p1')
    await load(person('stranger'), '/mebel')
    await screen.findByText('Shkaf')
    expect(unsavedMebelProjects('stranger')).toEqual([])
    await go('/mebel/p1')
    expect(await screen.findByText(t('mebel.sync.not_found'))).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    // and the account it does belong to still gets it
    server.rows.set('p1', row)
    await load(person('u2'))
    expect(await restore()).toBeInTheDocument()
  })

  it('a sign-out leaves nothing of it on the device', async () => {
    await load(person('u2'), '/mebel/p2')
    await width()
    act(() => useAuthStore.getState().logout())
    expect(Object.keys(localStorage).filter((k) => /mebel/.test(k))).toEqual([])
  })
})

// wholeapp-4
it('a save given up after a sign-out names no project to the next person', async () => {
  open()
  await width()
  server.intercept = (m, _p, _b, signal) => (m === 'PUT'
    ? new Promise((_, lost) => { signal?.addEventListener('abort', () => lost(new TypeError('aborted'))) }) : undefined)
  await setWidth(700)
  await tick(1100)
  await go('/mebel')
  act(() => { useAuthStore.getState().logout(); useAuthStore.getState().setAuthenticated(person('u2')) })
  await tick(40_000)
  expect(screen.queryByText(t('mebel.sync.left_unsaved', { name: 'Oshxona' }))).toBeNull()
})
