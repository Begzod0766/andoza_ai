/**
 * Two tabs of one browser keep their work in one place. Here they are two copies of the store on one
 * localStorage. What a tab has not changed itself it must not write over: the other may have since.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserFurnitureEntry } from '@/store/types'

const KEY = 'andoza-ai-room-draft'
const model = (id: string, over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry =>
  ({ id, name: id, emoji: '', blobId: id, modelPath: `blob:${id}`, scale: 1, sizeM: { w: 1, d: 1, h: 1 }, hasTextures: false, ...over })
const placed = (id: string) => ({ id, furniture_id: 'couch_84', x: 0, y: 0, rotation: 0 })
const kept = () => JSON.parse(localStorage.getItem(KEY)!).state
const shelf = () => kept().userFurniture.map((e: UserFurnitureEntry) => e.id)

async function openTab() {
  vi.resetModules()
  const { useRoomStore } = await import('@/store/roomStore')
  const { keepShelf } = await import('@/store/keepShelf')
  const { withOtherTabs } = await import('@/store/keptDraft')
  return { now: () => useRoomStore.getState(), set: useRoomStore.setState, keepShelf, withOtherTabs }
}
type Tab = Awaited<ReturnType<typeof openTab>>
const own = ({ now }: Tab) => ({ userFurniture: now().userFurniture, emptyMade: now().emptyMade, shelfOwner: now().shelfOwner! })

let a: Tab, b: Tab
beforeEach(async () => {
  localStorage.clear()
  const first = await openTab()
  first.now().setShelf({ userFurniture: [model('old'), model('m', { version: 1 })], emptyMade: [], shelfOwner: 'u1' })
  a = await openTab()
  b = await openTab()
  b.now().setDraftId('d9')
  b.now().setWizardStep(3)
  b.now().addUserFurniture(model('part'))
})

describe('a shelf change in the one tab', () => {
  it('leaves the work of the other: its part, its half filled room', () => {
    a.now().setShelf({ ...own(a), userFurniture: [...a.now().userFurniture, model('new')] })
    expect(shelf()).toEqual(['old', 'm', 'part', 'new'])
    expect([kept().draftId, kept().wizardStep]).toEqual(['d9', 3])
  })

  it('is what it changed and no more: taken off, changed, emptied, filled again', () => {
    a.now().removeUserFurniture('old')
    expect(shelf()).toEqual(['m', 'part'])
    a.now().setShelf({ ...own(a), userFurniture: a.now().userFurniture.map((e) => ({ ...e, version: 2 })) })
    expect(kept().userFurniture.map((e: UserFurnitureEntry) => [e.id, e.version])).toEqual([['m', 2], ['part', undefined]])
    b.now().setShelf({ ...own(b), emptyMade: ['x'] })
    a.now().setShelf({ ...own(a), userFurniture: [], emptyMade: ['m'] })
    expect([shelf(), kept().emptyMade]).toEqual([['part'], ['x', 'm']])
    a.now().setShelf({ ...own(a), userFurniture: [model('m')], emptyMade: [] })
    expect([shelf(), kept().emptyMade]).toEqual([['part', 'm'], ['x']])
  })

  it('does not bring back what the other took off, nor its older copy of a thing', () => {
    b.now().removeUserFurniture('old')
    b.now().setShelf({ ...own(b), userFurniture: b.now().userFurniture.map((e) => (e.id === 'm' ? { ...e, version: 7 } : e)) })
    a.now().setShelf({ ...own(a), userFurniture: [...a.now().userFurniture, model('new')] })
    expect(shelf()).toEqual(['m', 'part', 'new'])
    expect(kept().userFurniture[0].version).toBe(7)
  })

  it('holds when neither tab had changed anything before', async () => {
    const c = await openTab() // has read, and written nothing yet
    b.now().setWizardStep(4)
    c.now().setSunHour(9)
    expect(kept().wizardStep).toBe(4)
  })
})

describe('an edit of the room in the one tab', () => {
  it('is kept, and the shelf of the other stays', () => {
    a.now().placeFurniture(placed('f1'))
    expect(kept().furniture).toHaveLength(1)
    expect(shelf()).toEqual(['old', 'm', 'part'])
  })

  it('another room opened there too: the shelf is not seen empty on the way', () => {
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    a.keepShelf(a.now().resetRoom)
    a.now().setName('Boshqa xona')
    for (const [, text] of writes.mock.calls) expect(JSON.parse(text).state.userFurniture).toHaveLength(3)
    writes.mockRestore()
    expect([shelf(), kept().shelfOwner, kept().name]).toEqual([['old', 'm', 'part'], 'u1', 'Boshqa xona'])
    expect(a.now().userFurniture.map((e) => e.modelPath)).toEqual(['', '']) // as they were here
  })
})

describe('a tab that was never told whose shelf it is', () => {
  // The wizard's, opened before the studio has written down the owner (a new account, or a shelf kept before there was one).
  beforeEach(async () => {
    localStorage.clear()
    const first = await openTab()
    first.now().setShelf({ userFurniture: [model('old')], emptyMade: [], shelfOwner: null })
    a = await openTab()
    b = await openTab()
    a.now().setShelf({ ...own(a), shelfOwner: 'u1' })
    a.now().addUserFurniture(model('part'))
    b.now().setWallLength('A', 4200)
  })

  it('leaves the shelf and its owner to the one that was', () => {
    expect([shelf(), kept().shelfOwner, kept().geometry.walls[0].length]).toEqual([['old', 'part'], 'u1', 4200])
  })

  it('and the other still has its part on the device when it goes on', () => {
    a.now().setSunHour(9)
    a.now().placeFurniture(placed('f1'))
    expect(shelf()).toEqual(['old', 'part'])
  })

  it('what it does to the shelf itself is kept too', () => {
    b.now().addUserFurniture(model('mine'))
    b.now().removeUserFurniture('old')
    expect([shelf(), kept().shelfOwner]).toEqual([['part', 'mine'], 'u1'])
  })
})

describe('one person after another', () => {
  it('a sign-out leaves nothing of the first, the other tab\'s part neither', () => {
    a.now().resetRoom()
    expect(kept()).toMatchObject({ userFurniture: [], emptyMade: [], shelfOwner: null, draftId: null, wizardStep: 0 })
  })

  it('the second person\'s shelf is theirs alone', () => {
    a.now().setShelf({ userFurniture: [model('hers')], emptyMade: [], shelfOwner: 'u2' })
    expect(kept()).toMatchObject({ shelfOwner: 'u2', draftId: null })
    expect(shelf()).toEqual(['hers'])
  })
})

describe('withOtherTabs', () => {
  const ids = (tab: Tab, owner = 'u1') => tab.withOtherTabs({ ...own(tab), shelfOwner: owner }).userFurniture.map((e) => e.id)

  it('adds what the other tab put on the shelf, and what is here stays the very same', () => {
    const both = a.withOtherTabs(own(a))
    expect(both.userFurniture.map((e) => e.id)).toEqual(['old', 'm', 'part'])
    expect(both.userFurniture[0]).toBe(a.now().userFurniture[0])
    expect(both.userFurniture[2].modelPath).toBe('') // a blob URL is of the tab that made it
  })

  it('gives the same shelf when there is nothing to add', () => {
    const mine = own(b)
    expect(b.withOtherTabs(mine)).toBe(mine)
  })

  it('does not bring back what was taken off here', () => {
    a.now().removeUserFurniture('m')
    b.now().setWizardStep(4)
    expect(ids(a)).toEqual(['old', 'part'])
  })

  it('takes nothing from another person\'s shelf', () => {
    expect(ids(a, 'u2')).toEqual(['old', 'm'])
  })
})
