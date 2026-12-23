/**
 * The ⋮ menu's room list — the one way into another room of the flat now
 * that tapping a neighbour in the 3D view no longer switches rooms ("no switch
 * needed"; the user picked the menu list over the projects page).
 */
import { describe, expect, it } from 'vitest'
import { roomListEntries, roomShownName } from '@/lib/roomList'

const room = (id: string, name: string) => ({ id, name })

describe('roomListEntries', () => {
  it('lists every room of the flat, marking the one that is open', () => {
    expect(roomListEntries([room('a', 'Oshxona'), room('b', 'Yotoqxona')], 'b')).toEqual([
      { id: 'a', label: 'Oshxona', current: false },
      { id: 'b', label: 'Yotoqxona', current: true },
    ])
  })

  it('numbers rooms that share a name, so each can be told apart', () => {
    // Every room made through a wall is called "Xona".
    expect(roomListEntries([room('a', 'Xona'), room('b', 'Mehmonxona'), room('c', 'Xona')], 'a')
      .map((e) => e.label)).toEqual(['Xona 1', 'Mehmonxona', 'Xona 2'])
  })

  it('names a room with no name', () => {
    expect(roomListEntries([room('a', ''), room('b', 'Oshxona')], 'a')[0].label).toBe('Xona')
  })

  it('offers nothing for a one-room project', () => {
    expect(roomListEntries([room('a', 'Xona')], 'a')).toEqual([])
    expect(roomListEntries(undefined, 'a')).toEqual([])
  })
})

describe('roomShownName (prod QA #453: a kitchen made through a wall read «Xona» in the flat view)', () => {
  it('a room still on the default name shows its kind', () => {
    expect(roomShownName('Xona', 'oshxona')).toBe('Oshxona')
    expect(roomShownName('', 'hammom')).toBe('Hammom')
    expect(roomShownName('Комната', 'oshxona')).toBe('Oshxona')
    expect(roomShownName('Room', 'oshxona')).toBe('Oshxona')
    expect(roomShownName(' xona 2 ', 'yotoqxona')).toBe('Yotoqxona')
  })
  it("a name the person gave is kept, kind or not", () => {
    expect(roomShownName('Asosiy zal', 'mehmonxona')).toBe('Asosiy zal')
    expect(roomShownName('Hammom', 'hammom')).toBe('Hammom')
  })
  it('no kind: the name, or the unnamed-room word', () => {
    expect(roomShownName('Xona', null)).toBe('Xona')
    expect(roomShownName('', undefined)).toBe('Xona')
    expect(roomShownName('Xona', 'nonsense')).toBe('Xona')
  })
  it('the room list uses it: a kitchen on «Xona» is listed as Oshxona', () => {
    expect(roomListEntries([{ id: 'a', name: 'Hammom', room_type: 'hammom' }, { id: 'b', name: 'Xona', room_type: 'oshxona' }], 'a')
      .map((r) => r.label)).toEqual(['Hammom', 'Oshxona'])
  })
})

it('numbers rooms in creation order without moving the source array', () => {
  const list = ['03','01','02'].map(id => ({id, name:'A', created_at:'2026-12-'+id}))
  expect(roomListEntries(list,'02').map(r => r.id)).toEqual(['01','02','03'])
  expect(list[0].id).toBe('03')
})
