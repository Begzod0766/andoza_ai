import { describe, expect, it } from 'vitest'
import type { SellerMaterial } from '@/lib/api'
import { MATERIAL_KINDS, initialValues, materialKind, plankFaceMm, readFields } from './materialKinds'

const tile = materialKind('plitka')!
const laminat = materialKind('laminat')!
const NEW = { editing: false, aspect: 4 / 3 }

describe('material kinds', () => {
  it('lists tile, parquet and laminate, each a server category', () => {
    expect(MATERIAL_KINDS.map((k) => k.category)).toEqual(['plitka', 'parket', 'laminat'])
  })

  it('a tile needs where, size and finish, with nothing picked for the seller', () => {
    expect(readFields(tile, {}, NEW)).toEqual({ ok: false })
    expect(readFields(tile, { surface: 'pol', tile_size: '300x600' }, NEW)).toEqual({ ok: false })
    expect(readFields(tile, { surface: 'both', tile_size: '300x600', finish: 'matte' }, NEW)).toEqual({
      ok: true, fields: { surface: 'both', tile_w_mm: 300, tile_h_mm: 600, finish: 'matte' },
    })
  })

  it('an «other» tile size is typed in cm, sent in mm short side first, within 5–200 cm', () => {
    const base = { surface: 'pol', finish: 'glossy', tile_size: 'other' }
    expect(readFields(tile, { ...base, tile_w_cm: '120', tile_h_cm: '45' }, NEW)).toEqual({
      ok: true, fields: { surface: 'pol', finish: 'glossy', tile_w_mm: 450, tile_h_mm: 1200 },
    })
    expect(readFields(tile, { ...base, tile_w_cm: '2', tile_h_cm: '45' }, NEW).ok).toBe(false)
    expect(readFields(tile, { ...base, tile_w_cm: '', tile_h_cm: '45' }, NEW).ok).toBe(false)
  })

  it('shows a saved tile in its fields: a preset chip, else «other» with its cm', () => {
    const m = { tile_w_mm: 600, tile_h_mm: 600, finish: 'glossy', surface: 'devor' } as SellerMaterial
    expect(initialValues(tile, m)).toEqual({ finish: 'glossy', surface: 'devor', tile_size: '600x600' })
    expect(initialValues(tile, { ...m, tile_w_mm: 250, tile_h_mm: 400 })).toMatchObject({ tile_size: 'other', tile_w_cm: '25', tile_h_cm: '40' })
  })

  it('a board photo covers its planks side by side across the short side, the long side by its shape', () => {
    // 3 planks of 190 mm in a 4:3 landscape photo: 570 mm down, 760 mm across.
    expect(plankFaceMm(190, 3, 4 / 3)).toEqual([760, 570])
    // Portrait: the planks run down the photo.
    expect(plankFaceMm(190, 3, 3 / 4)).toEqual([570, 760])
    expect(plankFaceMm(190, 3, null)).toBeNull()
    // Out of the Studio's 50–5000 mm patch.
    expect(plankFaceMm(400, 20, 1)).toBeNull()
  })

  it('a new board needs its plank width and count (no default), and waits for the photo shape', () => {
    expect(readFields(laminat, {}, NEW)).toEqual({ ok: false })
    expect(readFields(laminat, { plank_w: '190' }, NEW)).toEqual({ ok: false })
    expect(readFields(laminat, { plank_w: '190', planks: '3' }, { editing: false, aspect: null })).toEqual({ ok: false, pending: true })
    expect(readFields(laminat, { plank_w: '190', planks: '3' }, NEW)).toEqual({ ok: true, fields: { face_w_mm: 760, face_h_mm: 570 } })
    expect(readFields(laminat, { plank_w: 'other', plank_w_mm: '205', planks: 'other', planks_n: '2', thickness_mm: '8' }, NEW)).toEqual({
      ok: true, fields: { face_w_mm: 547, face_h_mm: 410, thickness_mm: 8 },
    })
    expect(readFields(laminat, { plank_w: '190', planks: '3', thickness_mm: '40' }, NEW).ok).toBe(false)
  })

  it('an edited board keeps its saved face when the plank inputs are left alone', () => {
    expect(readFields(laminat, {}, { editing: true, aspect: null })).toEqual({ ok: true, fields: {} })
  })
})
