import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newProject } from '@/features/mebel/engine'
import { clearMebelDraft, clearMebelDrafts, mebelDraftKey, readMebelDraft, readMebelDrafts, writeMebelDraft } from '../projectDraft'

const data = newProject('Oshxona')
const draft = (userId: string, projectId: string, writer = 'w1') =>
  ({ userId, projectId, name: 'Oshxona', data, baseUpdatedAt: 't1', editedAt: 5, writer })

beforeEach(() => localStorage.clear())

describe('mebel drafts', () => {
  it('are kept per account and project', () => {
    expect(writeMebelDraft(draft('u1', 'p1'))).toBe(true)
    expect(readMebelDraft('u1', 'p1')).toMatchObject({ name: 'Oshxona', baseUpdatedAt: 't1', editedAt: 5 })
    expect(readMebelDraft('u2', 'p1')).toBeNull()
    expect(readMebelDraft('u1', 'p2')).toBeNull()
    expect(readMebelDraft(null, 'p1')).toBeNull()
  })
  it('a value copied to another account\'s key is not read', () => {
    writeMebelDraft(draft('u1', 'p1'))
    localStorage.setItem(mebelDraftKey('u2', 'p1', 'w1'), localStorage.getItem(mebelDraftKey('u1', 'p1', 'w1'))!)
    expect(readMebelDraft('u2', 'p1')).toBeNull()
  })
  it('go only for the page that wrote them, when one is named', () => {
    writeMebelDraft(draft('u1', 'p1', 'this-tab'))
    clearMebelDraft('u1', 'p1', 'other-tab')
    expect(readMebelDraft('u1', 'p1')).not.toBeNull()
    clearMebelDraft('u1', 'p1', 'this-tab')
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })
  it('of two pages with the project open are both kept, the newest first', () => {
    writeMebelDraft({ ...draft('u1', 'p1', 'tab-a'), editedAt: 1 })
    writeMebelDraft({ ...draft('u1', 'p1', 'tab-b'), editedAt: 2 })
    writeMebelDraft({ ...draft('u1', 'p10', 'tab-c'), editedAt: 3 })
    expect(readMebelDrafts('u1', 'p1').map((d) => d.writer)).toEqual(['tab-b', 'tab-a'])
    clearMebelDraft('u1', 'p1', 'tab-b')
    expect(readMebelDraft('u1', 'p1')?.writer).toBe('tab-a')
    clearMebelDraft('u1', 'p1')
    expect(readMebelDrafts('u1', 'p1')).toEqual([])
    expect(readMebelDrafts('u1', 'p10')).toHaveLength(1)
  })
  it('all go on a sign-out; another account\'s go when someone else signs in', () => {
    writeMebelDraft(draft('u1', 'p1')); writeMebelDraft(draft('u2', 'p1'))
    localStorage.setItem('mebel.view3dHeight', '300')
    clearMebelDrafts({ except: 'u2' })
    expect([readMebelDraft('u1', 'p1'), readMebelDraft('u2', 'p1')?.userId]).toEqual([null, 'u2'])
    clearMebelDrafts()
    expect(readMebelDraft('u2', 'p1')).toBeNull()
    expect(localStorage.getItem('mebel.view3dHeight')).toBe('300')
  })
  it('a full or closed storage is not an error', () => {
    vi.stubGlobal('localStorage', { setItem() { throw new DOMException('full', 'QuotaExceededError') } })
    expect(writeMebelDraft(draft('u1', 'p1'))).toBe(false)
    vi.unstubAllGlobals()
    localStorage.setItem(mebelDraftKey('u1', 'p1', 'w1'), '{broken')
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })
})
