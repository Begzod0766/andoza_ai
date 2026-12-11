/**
 * The «Yangi xona» sheet: the name it gives («Yangi xona 1, 2, 3 …») and the drawing of the new
 * room beside the one it is added to.
 */
import { describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { nextNewRoomName } from '@/lib/defaultNames'
import { isometricPair } from '@/lib/newRoomFromWall'
import { isDefaultRoomName, isRoomTypeName } from '@/lib/roomList'

const title = () => i18n.t('studio.new_room.title')

describe('nextNewRoomName', () => {
  it('starts at 1 in a flat with no «Yangi xona N» yet', () => {
    expect(nextNewRoomName(['Xona', 'Oshxona'])).toBe(`${title()} 1`)
    expect(nextNewRoomName([])).toBe(`${title()} 1`)
  })

  it('goes one past the highest number used, whatever the gaps or the case', () => {
    expect(nextNewRoomName([`${title()} 1`, `${title()} 2`])).toBe(`${title()} 3`)
    expect(nextNewRoomName([`${title()} 1`, `${title().toUpperCase()} 4`, null])).toBe(`${title()} 5`)
  })

  it('counts rooms named in another interface language too', () => {
    const ru = i18n.t('studio.new_room.title', { lng: 'ru' })
    expect(nextNewRoomName([`${ru} 2`])).toBe(`${title()} 3`)
  })

  it('ignores names that only start the same way', () => {
    expect(nextNewRoomName([`${title()} katta`, `${title()}2b`])).toBe(`${title()} 1`)
  })
})

/** The points of an SVG polygon string. */
const pts = (s: string) => s.split(' ').map((p) => p.split(',').map(Number) as [number, number])
const xs = (s: string) => pts(s).map((p) => p[0])

describe('isometricPair', () => {
  const cur = { widthMm: 4000, depthMm: 3000, heightMm: 2700 }
  const add = { widthMm: 3500, depthMm: 3000, heightMm: 2700 }

  it('puts the new room on the side asked for: east is down-right of the room, west up-left', () => {
    const east = isometricPair(cur, add, 'east', 200)
    expect(Math.min(...xs(east.added.top))).toBeGreaterThan(Math.min(...xs(east.current.top)))
    const west = isometricPair(cur, add, 'west', 200)
    expect(Math.max(...xs(west.added.top))).toBeLessThan(Math.max(...xs(west.current.top)))
  })

  it('fits both rooms in the frame', () => {
    for (const side of ['north', 'south', 'east', 'west'] as const) {
      const pair = isometricPair(cur, { ...add, widthMm: 12000 }, side, 500)
      for (const box of [pair.current, pair.added]) {
        for (const [x, y] of [...pts(box.top), ...pts(box.left), ...pts(box.right)]) {
          expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(240)
          expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(150)
        }
      }
    }
  })

  it('redraws when a number changes, and keeps both to one scale', () => {
    const a = isometricPair(cur, add, 'south', 200)
    const b = isometricPair(cur, { ...add, depthMm: 6000 }, 'south', 200)
    expect(b.added.top).not.toBe(a.added.top)
    // A deeper new room takes more of the frame, so the room beside it is drawn smaller.
    const span = (s: string) => Math.max(...xs(s)) - Math.min(...xs(s))
    expect(span(b.current.top)).toBeLessThan(span(a.current.top))
  })

  it('draws the hidden edges too, so every side of a see-through room shows', () => {
    const pair = isometricPair(cur, add, 'north', 200)
    expect(pair.added.hiddenEdges.match(/M/g)).toHaveLength(2)
    expect(pair.added.edges.match(/M/g)).toHaveLength(3)
  })

  it('paints the nearer room last', () => {
    expect(isometricPair(cur, add, 'south', 200).addedInFront).toBe(true)
    expect(isometricPair(cur, add, 'north', 200).addedInFront).toBe(false)
  })
})

describe('the names the app gave, which follow the room kind', () => {
  it('knows «Xona» and «Yangi xona N» as its own, and a typed name as the person\'s', () => {
    expect(isDefaultRoomName(i18n.t('wizard.xona'))).toBe(true)
    expect(isDefaultRoomName(`${title()} 4`)).toBe(true)
    expect(isDefaultRoomName('Bobomning xonasi')).toBe(false)
  })

  it('knows a room kind\'s name in any interface language', () => {
    expect(isRoomTypeName(i18n.t('rooms.type.oshxona', { lng: 'uz' }))).toBe(true)
    expect(isRoomTypeName(i18n.t('rooms.type.oshxona', { lng: 'ru' }))).toBe(true)
    expect(isRoomTypeName('Bobomning xonasi')).toBe(false)
  })
})

describe('isometricPair labels', () => {
  it('places the new room\'s numbers inside the frame', () => {
    const pair = isometricPair({ widthMm: 4000, depthMm: 3000, heightMm: 2700 }, { widthMm: 3500, depthMm: 3000, heightMm: 2700 }, 'east', 200)
    for (const [x, y] of Object.values(pair.added.labels)) {
      expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(240)
      expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(150)
    }
  })
})
