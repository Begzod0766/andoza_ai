import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { newProject } from '@/features/mebel/engine'
import { readMebelDraft, writeMebelDraft } from '@/features/mebel/projectDraft'
import { queryClient } from '@/lib/queryClient'
import { useAuthStore, type AuthUser } from '../authStore'

const user = (id: string) => ({ id, name: id }) as AuthUser
const cached = () => queryClient.getQueryData(['mebel', 'projects'])
const settle = () => new Promise((r) => setTimeout(r, 5))
const keepDraft = (userId: string) =>
  writeMebelDraft({ userId, projectId: 'p1', name: 'x', data: newProject('x'), baseUpdatedAt: null, editedAt: 1, writer: 'w' })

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
