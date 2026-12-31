import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newProject } from '@/features/mebel/engine'
import { clearMebelDraft, claimGuestDrafts, clearMebelDrafts, mebelDraftKey, noteGuest, readMebelDraft, readMebelDrafts, unsavedMebelProjects, writeMebelDraft } from '../projectDraft'

const data = newProject('Oshxona')
const draft = (userId: string, projectId: string, writer = 'w1') =>
  ({ userId, projectId, name: 'Oshxona', data, baseUpdatedAt: 't1', known: ['k1'], editedAt: 5, writer })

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
  it('a field left empty comes back empty, not as nothing at all', () => {
    const sheet = { length: Number.NaN, width: 1830 }
    writeMebelDraft({ ...draft('u1', 'p1'), data: { ...data, defaults: { ...data.defaults, sheet } } })
    const back = readMebelDraft('u1', 'p1')!.data.defaults
    expect(back.sheet).toEqual({ length: Number.NaN, width: 1830 })
    expect(back.board.materialId).toBeNull()
  })
  it('name each unsaved project of the account once', () => {
    writeMebelDraft(draft('u1', 'p1', 'tab-a')); writeMebelDraft(draft('u1', 'p1', 'tab-b'))
    writeMebelDraft({ ...draft('u1', 'p2'), name: 'Shkaf' }); writeMebelDraft({ ...draft('u10', 'p3'), name: 'Begona' })
    expect(unsavedMebelProjects('u1').sort()).toEqual(['Oshxona', 'Shkaf'])
    expect(unsavedMebelProjects(null)).toEqual([])
  })
  describe('of the last guest on this device', () => {
    beforeEach(() => {
      noteGuest({ id: 'guest', is_guest: true })
      writeMebelDraft(draft('guest', 'p1')); writeMebelDraft(draft('guest', 'p2')); writeMebelDraft(draft('other', 'p1'))
    })

    it('wait when someone signs in, and follow the projects the server gives that account', () => {
      clearMebelDrafts({ except: 'u1' })
      expect(readMebelDraft('other', 'p1')).toBeNull()
      claimGuestDrafts('u1', ['p1', 'p3'])
      expect(readMebelDraft('u1', 'p1')).toMatchObject({ userId: 'u1', name: 'Oshxona' })
      expect(readMebelDraft('guest', 'p1')).toBeNull()
      expect(readMebelDraft('u1', 'p2')).toBeNull()
      expect(readMebelDraft('guest', 'p2')).not.toBeNull()
    })
    it('stay the guest\'s own while they are one', () => {
      claimGuestDrafts('guest', ['p1'])
      claimGuestDrafts(null, ['p1'])
      expect(readMebelDraft('guest', 'p1')).not.toBeNull()
    })
    it('are an account\'s once the guest has signed up: they go when someone else signs in', () => {
      noteGuest({ id: 'guest' }) // an old build of the app does not say
      clearMebelDrafts({ except: 'u1' })
      expect(readMebelDraft('guest', 'p1')).not.toBeNull()
      noteGuest({ id: 'guest', is_guest: false })
      clearMebelDrafts({ except: 'u1' })
      expect(readMebelDraft('guest', 'p1')).toBeNull()
    })
    it('go at a sign-out', () => {
      clearMebelDrafts()
      expect(localStorage).toHaveLength(0)
    })
  })
  it('a full or closed storage is not an error', () => {
    vi.stubGlobal('localStorage', { setItem() { throw new DOMException('full', 'QuotaExceededError') } })
    expect(writeMebelDraft(draft('u1', 'p1'))).toBe(false)
    vi.unstubAllGlobals()
    localStorage.setItem(mebelDraftKey('u1', 'p1', 'w1'), '{broken')
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })
})
