import { describe, it, expect } from 'vitest'
import { ROOM_MENUS, splitForRoom, type RoomMenu } from './roomMenus'
import { ROOM_TYPES } from './roomType'

const ALL: Record<RoomMenu, string[]> = {
  wall: ['paint', 'oboy', 'wall-kafel', 'window', 'door', 'new-room', 'elektr', 'mebel', 'santexnika'],
  floor: ['parket', 'kafel', 'mebel', 'santexnika', 'skirting', 'floor:panel'],
  ceiling: ['light', 'karniz', 'ceiling'],
}
const items = (menu: RoomMenu) => ALL[menu].map((key) => ({ key }))
const keys = (xs: { key: string }[]) => xs.map((x) => x.key)
const MENUS: RoomMenu[] = ['wall', 'floor', 'ceiling']

describe('splitForRoom', () => {
  it('changes nothing in a room of no known type', () => {
    for (const room of [undefined, '', 'garaj']) {
      for (const menu of MENUS) {
        const { front, rest } = splitForRoom(items(menu), menu, room)
        expect(keys(front)).toEqual(ALL[menu])
        expect(rest).toEqual([])
      }
    }
  })

  it('puts the tiles first in a bathroom, the paper and the new room under More', () => {
    const { front, rest } = splitForRoom(items('wall'), 'wall', 'hammom')
    expect(keys(front)).toEqual(['wall-kafel', 'paint', 'santexnika', 'elektr', 'mebel', 'window', 'door'])
    expect(keys(rest)).toEqual(['oboy', 'new-room'])
  })

  it('loses no button, in any room, on any surface', () => {
    for (const room of ROOM_TYPES) {
      for (const menu of MENUS) {
        const { front, rest } = splitForRoom(items(menu), menu, room)
        expect([...keys(front), ...keys(rest)].sort()).toEqual([...ALL[menu]].sort())
      }
    }
  })

  it('keeps Elektr in front in every room (the Montaj stage opens the wall ring on it)', () => {
    for (const room of ROOM_TYPES) {
      expect(ROOM_MENUS[room].wall).toContain('elektr')
      expect(keys(splitForRoom(items('wall'), 'wall', room).front)).toContain('elektr')
    }
  })

  it('skips a key the ring does not have, and keeps the rest in their own order', () => {
    const noExtras = items('wall').filter((i) => i.key !== 'santexnika' && i.key !== 'new-room' && i.key !== 'mebel')
    const { front, rest } = splitForRoom(noExtras, 'wall', 'yotoqxona')
    expect(keys(front)).toEqual(['paint', 'oboy', 'elektr', 'window', 'door'])
    expect(keys(rest)).toEqual(['wall-kafel'])
  })

  it('has nothing left over for a kitchen floor', () => {
    expect(splitForRoom(items('floor'), 'floor', 'oshxona').rest).toEqual([])
  })

  it('puts Mebel in front in every room (spec 2026-12-02): after the floor material, after Elektr on the wall', () => {
    for (const room of ROOM_TYPES) {
      const floor = ROOM_MENUS[room].floor
      // Only a phone's Santexnika (a bathroom's, a kitchen's) may stand between Mebel and the skirting.
      expect(floor.filter((k) => k !== 'santexnika').indexOf('mebel'), room).toBe(floor.filter((k) => k !== 'santexnika').indexOf('skirting') - 1)
      expect(floor.indexOf('mebel'), room).toBeGreaterThan(Math.max(floor.indexOf('parket'), floor.indexOf('kafel')))
      const wall = ROOM_MENUS[room].wall
      expect(wall.indexOf('mebel'), room).toBe(wall.indexOf('elektr') + 1)
    }
  })

  it('puts «Isitish» right before Elektr on every room\'s wall (the Montaj ring opens facing Elektr)', () => {
    for (const room of ROOM_TYPES) {
      const wall = ROOM_MENUS[room].wall
      expect(wall.indexOf('radiator'), room).toBe(wall.indexOf('elektr') - 1)
    }
  })
})
