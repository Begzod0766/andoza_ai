/**
 * A placed copy of a piece made on /mebel is its project's: as big as it was made, named and priced as on the
 * shelf now, whatever the room has saved of it. What stands on one follows its top.
 */
import { describe, expect, it } from 'vitest'
import type { CatalogFurniture } from '@/lib/api'
import type { PlacedFurniture, UserFurnitureEntry } from '@/store/types'
import { shownFurniture } from '../shownFurniture'

const entry = (id: string, over: Partial<UserFurnitureEntry> = {}) =>
  ({ id, name: id, emoji: '', blobId: id, modelPath: 'blob:x', scale: 1, sizeM: { w: 1.8, d: 0.56, h: 0.72 }, ...over }) as UserFurnitureEntry
const made = (over: Partial<UserFurnitureEntry> = {}) => entry('row', { mebelPart: 'floor', version: 1, name: 'Oshxona', priceUzs: 5_000_000, ...over })
const LAMP = entry('lamp', { sizeM: { w: 0.2, d: 0.2, h: 0.4 } })
const placed = (id: string, furniture_id: string, over: Partial<PlacedFurniture> = {}): PlacedFurniture => ({ id, furniture_id, x: 0, y: 0, rotation: 0, ...over })
const copy = (over: Partial<PlacedFurniture> = {}) => placed('r', 'row', { name: 'Oshxona', unitPriceUzs: 5_000_000, ...over })
/** On the row, half a metre along it; before that it stood at 1200, 800. */
const onRow = (over: Partial<PlacedFurniture> = {}, link: Partial<NonNullable<PlacedFurniture['tabletop']>> = {}) =>
  placed('l', 'lamp', { x: 500, y: 0, elevationMm: 720, tabletop: { id: 'r', x: 1200, y: 800, rotation: 1, dx: 500, dy: 0, ...link }, ...over })
const shown = (furniture: PlacedFurniture[], userFurniture: UserFurnitureEntry[], catalogFurniture: CatalogFurniture[] = []) =>
  shownFurniture({ furniture, emptyMade: [], userFurniture, catalogFurniture })

describe('a placed copy of a made piece', () => {
  it('has no size of its own: a saved one is not read', () => {
    const [piece] = shown([copy({ scaleOverride: 1.4, lengthCm: 90 })], [made()])
    expect(piece).toEqual(copy())
  })
  it('is called and priced as on the shelf now', () => {
    expect(shown([copy()], [made({ name: 'Zal javoni', priceUzs: 7_000_000 })])[0]).toMatchObject({ name: 'Zal javoni', unitPriceUzs: 7_000_000 })
    expect(shown([copy()], [made({ priceUzs: undefined })])[0].unitPriceUzs).toBeUndefined()
  })
  it('the saved room is not touched, and an import keeps what was saved of it', () => {
    const saved = copy({ scaleOverride: 1.4 })
    shown([saved], [made()])
    expect(saved.scaleOverride).toBe(1.4)
    const own = placed('s', 'lamp', { name: 'Chiroq', unitPriceUzs: 1, scaleOverride: 1.4, lengthCm: 90 })
    expect(shown([own, copy()], [made(), LAMP])[0]).toBe(own)
  })
  it('the very same list when there is nothing to say of it', () => {
    const list = [copy(), onRow()]
    expect(shown(list, [made(), LAMP])).toBe(list)
    const other = [placed('s', 'lamp', { scaleOverride: 2 })]
    expect(shown(other, [LAMP])).toBe(other)
    expect(shown(other, [made(), LAMP])).toBe(other)
  })
  it('the same answer for the same lists: a selector sees no change where there is none', () => {
    const list = [copy({ scaleOverride: 2 })], shelf = [made()], catalog: CatalogFurniture[] = []
    const first = shown(list, shelf, catalog)
    expect(shown(list, [made()], catalog)).not.toBe(first)
    expect(shown(list, shelf, catalog)).toBe(first)
  })
})

describe('what stands on a made piece whose project changed', () => {
  const now = (sizeM: { w: number; d: number; h: number }, piece = onRow()) => shown([copy(), piece], [made({ sizeM }), LAMP])[1]

  it('is on its top, lower or higher', () => {
    expect(now({ w: 1.8, d: 0.56, h: 0.6 }).elevationMm).toBe(600)
    expect(now({ w: 1.8, d: 0.56, h: 0.85 })).toMatchObject({ elevationMm: 850, x: 500, y: 0 })
  })
  it('comes in from the edge of a shorter one', () => {
    // 1 m wide, less 2 cm at the edge and half the lamp.
    expect(now({ w: 1, d: 0.56, h: 0.72 })).toMatchObject({ x: 380, y: 0, elevationMm: 720, tabletop: { dx: 380, dy: 0 } })
    const turned = shown([copy({ rotation: Math.PI / 2, x: 100, y: 200 }), onRow()], [made({ sizeM: { w: 1, d: 0.56, h: 0.72 } }), LAMP])[1]
    expect([Math.round(turned.x), Math.round(turned.y)]).toEqual([100, 200 - 380])
  })
  it('is on the floor where it stood before, when the top is too small or too high for it', () => {
    const back = placed('l', 'lamp', { x: 1200, y: 800, rotation: 1 })
    expect(now({ w: 0.22, d: 0.56, h: 0.72 })).toEqual(back)
    expect(now({ w: 1.8, d: 0.56, h: 2.1 })).toEqual(back)
  })
  it('a shop piece by its size in the catalogue, as it was scaled', () => {
    const vase = { id: 'vase', footprint_w: 20, footprint_d: 20, height_cm: 30 } as CatalogFurniture
    const on = onRow({ furniture_id: 'vase', scaleOverride: 2 })
    expect(shown([copy(), on], [made({ sizeM: { w: 1, d: 0.56, h: 0.72 } })], [vase])[1].x).toBe(280)
  })
  it('on a table of the shop, nothing changes', () => {
    const list = [copy(), placed('t', 'table'), onRow({}, { id: 't' })]
    expect(shown(list, [made({ sizeM: { w: 1, d: 0.5, h: 0.5 } }), LAMP])).toBe(list)
  })
})
