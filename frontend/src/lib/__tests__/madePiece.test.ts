import { describe, expect, it } from 'vitest'
import type { PlacedFurniture, UserFurnitureEntry } from '@/store/types'
import { holdsKitchenSink, isMadeId, LOW_MM, madeRole, namedPieces } from '../madePiece'

const entry = (over: Partial<UserFurnitureEntry> = {}) => ({ id: 'm', name: 'Moyka osti', sizeM: { w: 1, d: 0.5, h: 0.72 }, mebelPart: 'floor', ...over }) as UserFurnitureEntry
const placed = (id: string, furniture_id: string) => ({ id, furniture_id, x: 0, y: 0, rotation: 0 }) as PlacedFurniture

describe('what a made piece is', () => {
  it('low up to the window sill, tall above it, whatever its name', () => {
    const at = (h: number) => madeRole(entry({ sizeM: { w: 1, d: 0.5, h: h / 1000 } }))
    expect([at(400), at(LOW_MM), at(LOW_MM + 1), at(2600)]).toEqual(['desk', 'desk', 'wardrobe', 'wardrobe'])
  })
  it('holds the kitchen sink as a floor row with base cabinets only', () => {
    expect([holdsKitchenSink(entry({ hasBase: true })), holdsKitchenSink(entry({ hasBase: false })), holdsKitchenSink(entry({ mebelPart: 'wall', hasBase: true })),
      holdsKitchenSink(entry({ mebelPart: undefined, hasBase: true }))]).toEqual([true, false, false, false])
  })
})

describe('the pieces a name speaks for', () => {
  const pieces = [placed('a', 'sink'), placed('b', 'm'), placed('c', 'gone'), placed('d', 'import')]
  const shelf = { userFurniture: [entry(), entry({ id: 'import', mebelPart: undefined })], emptyMade: ['gone'] }
  it('are all but the made ones, an empty one too', () => {
    expect(namedPieces(shelf, pieces).map((f) => f.id)).toEqual(['a', 'd'])
    expect(['sink', 'm', 'gone', 'import'].map((id) => isMadeId(shelf, id))).toEqual([false, true, true, false])
  })
  it('the very same list with none made', () => {
    expect(namedPieces({ userFurniture: [], emptyMade: [] }, pieces)).toBe(pieces)
    expect(namedPieces(shelf, [pieces[0]])[0]).toBe(pieces[0])
    const plain = [pieces[0], pieces[3]]
    expect(namedPieces(shelf, plain)).toBe(plain)
  })
})
