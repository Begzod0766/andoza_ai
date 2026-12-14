import { describe, expect, it } from 'vitest'
import type { SellerMaterial } from '@/lib/api'
import { MATERIAL_KINDS, initialValues, materialKind, materialSummary, plankFaceMm, readFields } from './materialKinds'
import i18n from '@/i18n'

const tile = materialKind('plitka')!
const laminat = materialKind('laminat')!
const paint = materialKind('boyoq')!
const door = materialKind('eshik')!
const win = materialKind('deraza')!
const EDIT = { editing: true, aspect: null }
const NEW = { editing: false, aspect: 4 / 3 }

describe('material kinds', () => {
  it('lists every server kind, each priced per m², can or piece', () => {
    expect(MATERIAL_KINDS.map((k) => k.category)).toEqual(['plitka', 'parket', 'laminat', 'boyoq', 'eshik', 'deraza'])
    expect(MATERIAL_KINDS.map((k) => k.per)).toEqual(['m2', 'm2', 'm2', 'can', 'piece', 'piece'])
    expect(MATERIAL_KINDS.filter((k) => !k.photoRequired).map((k) => k.category)).toEqual(['boyoq'])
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

  it('a paint needs colour, finish, can unit and size; nothing picked for the seller', () => {
    const full = { color_hex: 'f5f0e8', finish: 'satin', pack_unit: 'litr', pack_qty: '10' }
    expect(readFields(paint, {}, NEW)).toEqual({ ok: false })
    expect(readFields(paint, { ...full, pack_unit: '' }, NEW)).toEqual({ ok: false })
    expect(readFields(paint, full, NEW)).toEqual({
      ok: true, fields: { color_hex: '#F5F0E8', finish: 'satin', pack_unit: 'litr', pack_qty: 10 },
    })
    expect(readFields(paint, { ...full, color_hex: '#F5F0E' }, NEW).ok).toBe(false)
    expect(readFields(paint, { ...full, pack_qty: '0.05' }, NEW).ok).toBe(false)
    expect(readFields(paint, { ...full, brand: ' Dufa ', coverage_m2: '8,5' }, NEW)).toMatchObject({ ok: true, fields: { brand: 'Dufa', coverage_m2: 8.5 } })
  })

  it('a kg can must say what one kg covers (the estimate norm is per litre)', () => {
    const kg = { color_hex: '#FFFFFF', finish: 'matte', pack_unit: 'kg', pack_qty: '25' }
    expect(readFields(paint, kg, NEW)).toEqual({ ok: false })
    expect(readFields(paint, { ...kg, coverage_m2: '40' }, NEW)).toEqual({ ok: false })
    expect(readFields(paint, { ...kg, coverage_m2: '6' }, NEW)).toMatchObject({ ok: true })
  })

  it('an emptied brand, coverage or colour on an edit is sent empty, to clear it', () => {
    const v = { color_hex: '#FFFFFF', finish: 'matte', pack_unit: 'litr', pack_qty: '10', brand: '', coverage_m2: '' }
    expect(readFields(paint, v, EDIT)).toEqual({
      ok: true, fields: { color_hex: '#FFFFFF', finish: 'matte', pack_unit: 'litr', pack_qty: 10, brand: '', coverage_m2: '' },
    })
    expect(readFields(paint, v, NEW)).toEqual({ ok: true, fields: { color_hex: '#FFFFFF', finish: 'matte', pack_unit: 'litr', pack_qty: 10 } })
  })

  it('a door needs its size in whole mm, opening and use; colour and brand are optional', () => {
    const full = { width_mm: '800', height_mm: '2000', door_kind: 'hinged', door_use: 'ichki' }
    expect(readFields(door, {}, NEW)).toEqual({ ok: false })
    expect(readFields(door, full, NEW)).toEqual({
      ok: true, fields: { width_mm: 800, height_mm: 2000, door_kind: 'hinged', door_use: 'ichki' },
    })
    expect(readFields(door, { ...full, height_mm: '1400' }, NEW).ok).toBe(false)
    expect(readFields(door, { ...full, width_mm: '800.5' }, NEW).ok).toBe(false)
    expect(readFields(door, { ...full, color_hex: '#8b5a2b' }, NEW)).toMatchObject({ ok: true, fields: { color_hex: '#8B5A2B' } })
    expect(readFields(door, { ...full, color_hex: '#8b5' }, NEW).ok).toBe(false)
  })

  it('a window needs size, scheme, frame and panes (sent as a number)', () => {
    const full = { width_mm: '1200', height_mm: '1400', window_opening: 'tilt_turn', frame_material: 'pvc', glazing: '2' }
    expect(readFields(win, { ...full, glazing: '' }, NEW)).toEqual({ ok: false })
    expect(readFields(win, full, NEW)).toEqual({
      ok: true, fields: { width_mm: 1200, height_mm: 1400, window_opening: 'tilt_turn', frame_material: 'pvc', glazing: 2 },
    })
    expect(readFields(win, { ...full, height_mm: '250' }, NEW).ok).toBe(false)
  })

  it('shows a saved paint, door and window in their fields', () => {
    const p = { color_hex: '#F5F0E8', finish: 'satin', pack_qty: 2.5, pack_unit: 'kg', coverage_m2: 6, brand: 'Dufa' } as SellerMaterial
    expect(initialValues(paint, p)).toEqual({ color_hex: '#F5F0E8', finish: 'satin', pack_qty: '2.5', pack_unit: 'kg', coverage_m2: '6', brand: 'Dufa' })
    const w = { width_mm: 1200, height_mm: 1400, window_opening: 'fixed', frame_material: 'wood', glazing: 3, color_hex: null, brand: null } as SellerMaterial
    expect(initialValues(win, w)).toEqual({ width_mm: '1200', height_mm: '1400', window_opening: 'fixed', frame_material: 'wood', glazing: '3' })
  })

  it('sums a paint, a door and a window up under the row', async () => {
    const t = i18n.getFixedT('uz')
    expect(materialSummary({ category: 'boyoq', color_hex: '#F5F0E8', finish: 'satin', pack_qty: 10, pack_unit: 'litr', coverage_m2: 8, brand: 'Dufa' } as SellerMaterial, t))
      .toBe("#F5F0E8 · Yarim mat · 10 litr · 8 m²/litr · Dufa")
    expect(materialSummary({ category: 'eshik', width_mm: 800, height_mm: 2000, door_kind: 'double_hinged', door_use: 'kirish', color_hex: '#8B5A2B' } as SellerMaterial, t))
      .toBe('800×2000 mm · Ikki tabaqali · Kirish')
    expect(materialSummary({ category: 'deraza', width_mm: 1200, height_mm: 1400, window_opening: 'tilt_turn', frame_material: 'pvc', glazing: 2 } as SellerMaterial, t))
      .toBe('1200×1400 mm · Burilib-qayriladigan · PVX · 2 qavat')
  })
})
