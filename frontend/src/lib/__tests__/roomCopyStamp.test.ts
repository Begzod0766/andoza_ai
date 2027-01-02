import { describe, expect, it } from 'vitest'
import { noteOwnRoomWrite, roomCopy, roomCopyStamp } from '@/lib/roomCopyStamp'

describe('roomCopyStamp (#359): the copy the store holds outlives the studio page', () => {
  it('a new handle for the same room reads the stamp written before', () => {
    roomCopyStamp('A').current = '2026-11-21T10:00:00Z'
    expect(roomCopyStamp('A').current).toBe('2026-11-21T10:00:00Z')
  })
  it("another room reads none: a 404 there is not taken for this room's deletion", () => {
    roomCopyStamp('A').current = '2026-11-21T10:00:00Z'
    expect(roomCopyStamp('B').current).toBeNull()
    expect(roomCopyStamp(undefined).current).toBeNull()
  })
})

// The check of PR #705: a save of the page left says nothing about a copy the store took after it.
describe('roomCopyStamp tells one copy of a room from another', () => {
  const [T0, T1, T2] = ['2027-01-01T09:00:00Z', '2027-01-01T09:00:10Z', '2027-01-01T09:00:20Z']
  const opened = (id: string, at: string) => {
    const page = roomCopyStamp(id)
    page.current = at
    return page
  }

  it('the same copy goes on through the page opened again: either one saves it', () => {
    const left = opened('A', T0)
    const back = roomCopyStamp('A')
    left.saved(T1)
    expect([left.replaced, back.replaced, back.current, back.saves]).toEqual([false, false, T1, 1])
    back.saved(T2)
    expect([left.current, left.saves]).toEqual([T2, 2])
  })

  it('opened again after another room it is a new copy, and the saves of the old one leave it alone', () => {
    const left = opened('A', T0)
    const sentWith = roomCopy()
    opened('B', T0)
    expect(left.replaced).toBe(true)
    const back = opened('A', T0)
    noteOwnRoomWrite('A', T1, sentWith)
    left.saved(T1)
    expect([left.replaced, back.replaced, back.current, back.saves]).toEqual([true, false, T0, 0])
    noteOwnRoomWrite('A', T2, roomCopy())
    expect(back.current).toBe(T2)
  })

  it('with the edits left on the device back in it, it holds all the old saves did', () => {
    const left = opened('A', T0)
    const sentWith = roomCopy()
    opened('B', T0)
    const back = opened('A', T0)
    back.restore(T0)
    noteOwnRoomWrite('A', T1, sentWith)
    expect(back.current).toBe(T1)
    left.saved(T1)
    expect([left.replaced, back.saves]).toEqual([true, 1])
  })

  it('a save with nothing edited in it, sent over the version the new copy was taken of, is that copy\'s too', () => {
    const left = opened('A', T0)
    opened('B', T0)
    const back = opened('A', T0)
    left.saved(T1, T0)
    expect([back.current, back.saves]).toEqual([T1, 1])
    opened('B', T0)
    const later = opened('A', T2)
    left.saved(T1, T0)
    expect([later.current, later.saves]).toEqual([T2, 0])
  })

  it('the saves of it that had no answer are its own, until one of it is answered', () => {
    const sent = [{ mark: 'x', walls: { ceiling: 2700, walls: {} } }]
    const page = opened('A', T0)
    page.sent = sent
    expect([page.sent, roomCopyStamp('A').sent, roomCopyStamp('B').sent]).toEqual([sent, sent, []])
    page.saved(T1)
    expect(page.sent).toEqual([])
    page.sent = sent
    opened('B', T0).sent = []
    expect(opened('A', T0).sent).toEqual([])
  })

  it('an answer that comes after a later one does not take the copy back', () => {
    const page = opened('A', T0)
    page.saved(T2)
    page.saved(T1)
    expect(page.current).toBe(T2)
    noteOwnRoomWrite('A', T1)
    expect(page.current).toBe(T2)
  })
})
