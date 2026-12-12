import { describe, it, expect } from 'vitest'
import { ROOM_TYPES, catalogRoomType, effectiveRoomType, guessRoomType, isRoomType } from '../roomType'
import { ROOM_MENUS, splitForRoom } from '../roomMenus'
import { ROOM_TYPE_SIZE_MM } from '../roomTypeSize'
import { ROOM_TYPE_ICONS } from '@/components/studio/PhoneMenuRows'

/** Kinds RoomPlan cannot name (2026-12-12): a scanned computer classroom came back `unidentified`. */
const NEW = ['dahliz', 'ofis', 'sinf'] as const

describe('room kinds RoomPlan cannot name', () => {
  it('come after the old seven, as in the backend', () => {
    expect(ROOM_TYPES).toEqual(['mehmonxona', 'yotoqxona', 'bolalar', 'oshxona', 'kabinet', 'hammom', 'balkon', ...NEW])
  })

  it.each([
    ['Ofis', 'ofis'], ['Офис', 'ofis'], ['Kompyuter sinfi', 'sinf'], ['Компьютерный класс', 'sinf'],
    ["O'quv xonasi", 'sinf'], ['Koridor', 'dahliz'], ['Прихожая', 'dahliz'], ['Кабинет информатики', 'kabinet'],
  ])('guesses %s as %s', (name, type) => expect(guessRoomType(name)).toBe(type))

  it('is a room type the store keeps; an unknown value is not', () => {
    for (const t of NEW) expect(isRoomType(t)).toBe(true)
    expect(isRoomType('garaj')).toBe(false)
    expect(effectiveRoomType('garaj', 'Xona')).toBeUndefined()
  })

  it('furnishes an office and a classroom from the living room, like a study', () => {
    expect(catalogRoomType('ofis')).toBe('mehmonxona')
    expect(catalogRoomType('sinf')).toBe('mehmonxona')
    expect(catalogRoomType('dahliz')).toBe('dahliz')
  })

  it('has a menu, a size and an icon for each', () => {
    for (const t of NEW) {
      expect(ROOM_MENUS[t].wall.length).toBeGreaterThan(0)
      expect(ROOM_TYPE_SIZE_MM[t]).toHaveLength(2)
      expect(ROOM_TYPE_ICONS[t]).toBeTruthy()
    }
  })

  it('puts no plumbing in front in any of them', () => {
    const items = ['santexnika', 'paint', 'kafel', 'parket'].map((key) => ({ key }))
    for (const t of NEW) {
      for (const menu of ['wall', 'floor'] as const) {
        expect(splitForRoom(items, menu, t).front.map((i) => i.key)).not.toContain('santexnika')
      }
    }
  })
})
