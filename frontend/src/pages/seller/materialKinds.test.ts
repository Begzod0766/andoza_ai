import { describe, expect, it } from 'vitest'
import type { SellerMaterial } from '@/lib/api'
import { MATERIAL_KINDS, initialValues, materialKind, materialSummary, plankFaceMm, pricePer, readFields } from './materialKinds'
import i18n from '@/i18n'

const tile = materialKind('plitka')!
const laminat = materialKind('laminat')!
const paint = materialKind('boyoq')!
const door = materialKind('eshik')!
const win = materialKind('deraza')!
const EDIT = { editing: true, aspect: null }
const film = materialKind('natyajnoy')!
const board = materialKind('gipsokarton')!
const profile = materialKind('profil')!
const strip = materialKind('led_lenta')!
const cornice = materialKind('galtel')!
const NEW = { editing: false, aspect: 4 / 3 }

describe('material kinds', () => {
  it('lists every server kind with the unit its price is for (the app\'s saleUnit)', () => {
    const per = Object.fromEntries(MATERIAL_KINDS.map((k) => [k.category, k.per]))
    expect(per).toEqual({
      plitka: 'm2', parket: 'm2', laminat: 'm2', boyoq: 'can', eshik: 'piece', deraza: 'piece',
      natyajnoy: 'm2', gipsokarton: 'sheet', profil: 'piece', led_lenta: 'piece', galtel: 'piece', plintus: 'piece',
      rozetka: 'piece', vyklyuchatel: 'piece', kabel: 'm', shchit: 'piece', chiroq: 'piece',
      smesitel: 'piece', sifon: 'piece', sochiq_quritgich: 'piece', boyler: 'piece', installyatsiya: 'piece', santex_qism: 'piece', radiator: 'piece',
      suvoq: 'bag', shpatlyovka: 'bag', grunt: 'pack', plitka_yelimi: 'bag', zatirka: 'pack', gidro_mastika: 'pack',
      gidro_lenta: 'roll', skinali: 'm2', styajka: 'pack', silikon: 'tube',
    })
    expect(MATERIAL_KINDS.filter((k) => k.photoRequired).map((k) => k.category)).toEqual(['plitka', 'parket', 'laminat', 'eshik', 'deraza'])
    expect(MATERIAL_KINDS.filter((k) => k.group === 'elektr').map((k) => k.category)).toEqual(['rozetka', 'vyklyuchatel', 'kabel', 'shchit', 'chiroq'])
    expect(MATERIAL_KINDS.filter((k) => k.group === 'santex').map((k) => k.category)).toEqual([
      'smesitel', 'sifon', 'sochiq_quritgich', 'boyler', 'installyatsiya', 'santex_qism',
    ])
  })

  it('a row of a kind this build does not know is priced by its own unit', () => {
    expect(pricePer({ category: 'yangi', unit: 'm' } as SellerMaterial)).toBe('m')
    expect(pricePer({ category: 'yangi', unit: 'dona' } as SellerMaterial)).toBe('piece')
    expect(pricePer({ category: 'yangi', unit: 'm2' } as SellerMaterial)).toBe('m2')
    expect(pricePer({ category: 'kabel', unit: 'm' } as SellerMaterial)).toBe('m')
    expect(pricePer({ category: 'yangi', unit: 'qop' } as SellerMaterial)).toBe('bag')
    expect(pricePer({ category: 'yangi', unit: 'rulon' } as SellerMaterial)).toBe('roll')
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

  it('a stretch film needs its finish and colour, nothing picked for the seller', () => {
    expect(readFields(film, {}, NEW)).toEqual({ ok: false })
    expect(readFields(film, { finish: 'glossy' }, NEW)).toEqual({ ok: false })
    expect(readFields(film, { finish: 'glossy', color_hex: 'f4f1ea', brand: 'MSD' }, NEW)).toEqual({
      ok: true, fields: { brand: 'MSD', finish: 'glossy', color_hex: '#F4F1EA' },
    })
  })

  it('a gypsum board needs its sheet size in whole mm; thickness is optional, 6–25 mm', () => {
    expect(readFields(board, { width_mm: '1200' }, NEW)).toEqual({ ok: false })
    expect(readFields(board, { width_mm: '1200', height_mm: '2500' }, NEW)).toEqual({ ok: true, fields: { width_mm: 1200, height_mm: 2500 } })
    expect(readFields(board, { width_mm: '1200', height_mm: '2500', thickness_mm: '12,5' }, NEW)).toMatchObject({ ok: true, fields: { thickness_mm: 12.5 } })
    expect(readFields(board, { width_mm: '1200', height_mm: '1000' }, NEW).ok).toBe(false)
    expect(readFields(board, { width_mm: '1200', height_mm: '2500', thickness_mm: '40' }, NEW).ok).toBe(false)
  })

  it('a profile, LED strip and cornice need one piece\'s length in m, each within its own bounds', () => {
    expect(readFields(profile, {}, NEW)).toEqual({ ok: false })
    expect(readFields(profile, { pack_qty: '3' }, NEW)).toEqual({ ok: true, fields: { pack_qty: 3 } })
    expect(readFields(profile, { pack_qty: '10' }, NEW).ok).toBe(false)
    expect(readFields(strip, { pack_qty: '50' }, NEW)).toEqual({ ok: true, fields: { pack_qty: 50 } })
    expect(readFields(cornice, { pack_qty: '5' }, NEW).ok).toBe(false)
    expect(readFields(cornice, { pack_qty: '2', color_hex: '#ffffff' }, NEW)).toEqual({ ok: true, fields: { pack_qty: 2, color_hex: '#FFFFFF' } })
    // An emptied cornice colour on an edit is sent empty, to clear it.
    expect(readFields(cornice, { pack_qty: '2', color_hex: '', brand: '' }, EDIT)).toEqual({ ok: true, fields: { brand: '', pack_qty: 2, color_hex: '' } })
  })

  it('sums the ceiling materials up under the row', () => {
    const t = i18n.getFixedT('uz')
    expect(materialSummary({ category: 'natyajnoy', finish: 'glossy', color_hex: '#FFFFFF' } as SellerMaterial, t)).toBe('Yaltiroq · #FFFFFF')
    expect(materialSummary({ category: 'gipsokarton', width_mm: 1200, height_mm: 2500, thickness_mm: 12.5, pack_qty: 3, pack_unit: 'm2' } as SellerMaterial, t))
      .toBe('1200×2500 mm · 12.5 mm')
    expect(materialSummary({ category: 'galtel', pack_qty: 2, pack_unit: 'm', color_hex: '#F4F1EA', brand: 'Decor' } as SellerMaterial, t))
      .toBe('#F4F1EA · 2 m · Decor')
  })

  it('a socket, switch and light need their variant (none picked); colour and brand are optional', () => {
    const socket = materialKind('rozetka')!
    const sw = materialKind('vyklyuchatel')!
    const light = materialKind('chiroq')!
    expect(readFields(socket, {}, NEW)).toEqual({ ok: false })
    expect(readFields(socket, { smeta_key: 'vyklyuchatel' }, NEW)).toEqual({ ok: false })
    expect(readFields(socket, { smeta_key: 'rozetka_ip44' }, NEW)).toEqual({ ok: true, fields: { smeta_key: 'rozetka_ip44' } })
    expect(readFields(socket, { smeta_key: 'rozetka_2', brand: 'Legrand', color_hex: 'f3eee3' }, NEW)).toEqual({
      ok: true, fields: { smeta_key: 'rozetka_2', brand: 'Legrand', color_hex: '#F3EEE3' },
    })
    expect(readFields(sw, { smeta_key: 'vyklyuchatel_2' }, NEW)).toEqual({ ok: true, fields: { smeta_key: 'vyklyuchatel_2' } })
    expect(light.fields[0].type === 'chips' && light.fields[0].options.length).toBe(13)
    expect(readFields(light, { smeta_key: 'light:led_panel' }, NEW)).toEqual({ ok: true, fields: { smeta_key: 'light:led_panel' } })
    expect(initialValues(light, { smeta_key: 'light:bra', color_hex: null, brand: null } as SellerMaterial)).toEqual({ smeta_key: 'light:bra' })
  })

  it('a cable needs its section (no smeta_key: the server picks it); a panel 2–72 whole modules', () => {
    const cable = materialKind('kabel')!
    const panel = materialKind('shchit')!
    expect(readFields(cable, {}, NEW)).toEqual({ ok: false })
    expect(readFields(cable, { cable_mm2: '2.5' }, NEW)).toEqual({ ok: true, fields: { cable_mm2: 2.5 } })
    expect(readFields(cable, { cable_mm2: '10' }, NEW)).toEqual({ ok: false })
    expect(initialValues(cable, { cable_mm2: 6, brand: null } as SellerMaterial)).toEqual({ cable_mm2: '6' })
    expect(readFields(panel, {}, NEW)).toEqual({ ok: false })
    expect(readFields(panel, { panel_modules: '24' }, NEW)).toEqual({ ok: true, fields: { panel_modules: 24 } })
    expect(readFields(panel, { panel_modules: '1' }, NEW).ok).toBe(false)
    expect(readFields(panel, { panel_modules: '12.5' }, NEW).ok).toBe(false)
  })

  it('plumbing: a mixer, trap and part need their variant; a rail its kind and a Studio size; a heater 10–300 L', () => {
    const mixer = materialKind('smesitel')!
    const trap = materialKind('sifon')!
    const rail = materialKind('sochiq_quritgich')!
    const heater = materialKind('boyler')!
    const frame = materialKind('installyatsiya')!
    const part = materialKind('santex_qism')!
    expect(readFields(mixer, {}, NEW)).toEqual({ ok: false })
    expect(readFields(mixer, { smeta_key: 'smesitel_bide', color_hex: '#c8a24a' }, NEW)).toEqual({ ok: true, fields: { smeta_key: 'smesitel_bide', color_hex: '#C8A24A' } })
    expect(trap.fields.some((f) => f.type === 'color')).toBe(false)
    expect(readFields(trap, { smeta_key: 'trap_pol' }, NEW)).toEqual({ ok: true, fields: { smeta_key: 'trap_pol' } })
    expect(readFields(rail, { smeta_key: 'sochiq_quritgich_el' }, NEW)).toEqual({ ok: false })
    expect(readFields(rail, { smeta_key: 'sochiq_quritgich_el', rail_size: '500x800' }, NEW)).toEqual({
      ok: true, fields: { smeta_key: 'sochiq_quritgich_el', width_mm: 500, height_mm: 800 },
    })
    expect(initialValues(rail, { smeta_key: 'sochiq_quritgich', width_mm: 600, height_mm: 1000, color_hex: null, brand: null } as SellerMaterial))
      .toEqual({ smeta_key: 'sochiq_quritgich', rail_size: '600x1000' })
    expect(readFields(heater, {}, NEW)).toEqual({ ok: false })
    expect(readFields(heater, { volume_l: '80' }, NEW)).toEqual({ ok: true, fields: { volume_l: 80 } })
    expect(readFields(heater, { volume_l: '5' }, NEW).ok).toBe(false)
    expect(readFields(frame, {}, NEW)).toEqual({ ok: true, fields: {} })
    expect(readFields(part, { smeta_key: 'kollektor', brand: 'Valtec' }, NEW)).toEqual({ ok: true, fields: { smeta_key: 'kollektor', brand: 'Valtec' } })
  })

  it('sums electrical and plumbing rows up under the row', () => {
    const t = i18n.getFixedT('uz')
    expect(materialSummary({ category: 'rozetka', smeta_key: 'rozetka_kuch', color_hex: '#FFFFFF', brand: 'Legrand' } as SellerMaterial, t))
      .toBe('Plita uchun (32 A) · #FFFFFF · Legrand')
    expect(materialSummary({ category: 'kabel', smeta_key: 'kabel_kuch', cable_mm2: 6 } as SellerMaterial, t)).toBe('3×6 mm²')
    expect(materialSummary({ category: 'shchit', smeta_key: 'shchit', panel_modules: 24 } as SellerMaterial, t)).toBe('24 modul')
    expect(materialSummary({ category: 'chiroq', smeta_key: 'light:floor_lamp' } as SellerMaterial, t)).toBe('Torsher')
    expect(materialSummary({ category: 'sochiq_quritgich', smeta_key: 'sochiq_quritgich', width_mm: 500, height_mm: 800, color_hex: '#C9CDD2' } as SellerMaterial, t))
      .toBe('Suvli · 500×800 mm · #C9CDD2')
    expect(materialSummary({ category: 'boyler', smeta_key: 'boyler', volume_l: 80, brand: 'Ariston' } as SellerMaterial, t)).toBe('80 L · Ariston')
    expect(materialSummary({ category: 'santex_qism', smeta_key: 'filtr_suv' } as SellerMaterial, t)).toBe("Dag'al filtr")
  })

  it('a skirting board needs its material, height 30–200, thickness 10–40 and a piece of 0.5–4 m', () => {
    const plinth = materialKind('plintus')!
    const full = { body_material: 'mdf', height_mm: '80', width_mm: '16', pack_qty: '2.5' }
    expect(readFields(plinth, {}, NEW)).toEqual({ ok: false })
    expect(readFields(plinth, full, NEW)).toEqual({ ok: true, fields: { body_material: 'mdf', height_mm: 80, width_mm: 16, pack_qty: 2.5 } })
    expect(readFields(plinth, { ...full, height_mm: '20' }, NEW).ok).toBe(false)
    expect(readFields(plinth, { ...full, width_mm: '50' }, NEW).ok).toBe(false)
    expect(readFields(plinth, { ...full, pack_qty: '5' }, NEW).ok).toBe(false)
    expect(readFields(plinth, { ...full, body_material: 'steel' }, NEW).ok).toBe(false)
    expect(readFields(plinth, { ...full, color_hex: '#8b5a2b' }, NEW)).toMatchObject({ ok: true, fields: { color_hex: '#8B5A2B' } })
  })

  it('a sectional radiator needs its sections, a steel panel its size; heat output optional', () => {
    const rad = materialKind('radiator')!
    expect(readFields(rad, {}, NEW)).toEqual({ ok: false })
    expect(readFields(rad, { body_material: 'bimetal' }, NEW)).toEqual({ ok: false })
    expect(readFields(rad, { body_material: 'bimetal', sections: '10' }, NEW)).toEqual({ ok: true, fields: { body_material: 'bimetal', sections: 10 } })
    // A panel ignores sections typed before the switch, and asks its size instead.
    expect(readFields(rad, { body_material: 'steel', sections: '10' }, NEW)).toEqual({ ok: false })
    expect(readFields(rad, { body_material: 'steel', sections: '10', width_mm: '800', height_mm: '500', heat_w: '1200' }, NEW)).toEqual({
      ok: true, fields: { body_material: 'steel', width_mm: 800, height_mm: 500, heat_w: 1200 },
    })
    expect(readFields(rad, { body_material: 'steel', width_mm: '800', height_mm: '1500' }, NEW).ok).toBe(false)
    expect(readFields(rad, { body_material: 'aluminum', sections: '41' }, NEW).ok).toBe(false)
  })

  it('a radiator edited from sectional to panel sends its sections empty, to clear them', () => {
    const rad = materialKind('radiator')!
    expect(readFields(rad, { body_material: 'steel', sections: '10', width_mm: '800', height_mm: '500', heat_w: '' }, EDIT)).toEqual({
      ok: true, fields: { body_material: 'steel', sections: '', width_mm: 800, height_mm: 500, heat_w: '', brand: '', color_hex: '' },
    })
    expect(initialValues(rad, { body_material: 'aluminum', sections: 8, heat_w: 1400, width_mm: null, height_mm: null, color_hex: null, brand: null } as SellerMaterial))
      .toEqual({ body_material: 'aluminum', sections: '8', heat_w: '1400' })
  })

  it('sums a skirting board and radiators up under the row', () => {
    const t = i18n.getFixedT('uz')
    expect(materialSummary({ category: 'plintus', body_material: 'mdf', height_mm: 80, width_mm: 16, pack_qty: 2.5, pack_unit: 'm', color_hex: '#FFFFFF' } as SellerMaterial, t))
      .toBe('MDF · 80×16 mm · #FFFFFF · 2.5 m')
    expect(materialSummary({ category: 'radiator', body_material: 'bimetal', sections: 10, heat_w: 1800 } as SellerMaterial, t))
      .toBe('Bimetall · 10 seksiya · 1800 Vt')
    expect(materialSummary({ category: 'radiator', body_material: 'steel', width_mm: 800, height_mm: 500 } as SellerMaterial, t))
      .toBe("Po'lat panel · 800×500 mm")
  })

  it('building materials: a mix sends its kg pack (pack_unit fixed), use per m² optional and in bounds', () => {
    const plaster = materialKind('suvoq')!
    expect(MATERIAL_KINDS.filter((k) => k.group === 'qurilish').map((k) => k.category)).toEqual([
      'suvoq', 'shpatlyovka', 'grunt', 'plitka_yelimi', 'zatirka', 'gidro_mastika', 'gidro_lenta', 'skinali', 'styajka', 'silikon',
    ])
    expect(readFields(plaster, {}, NEW)).toEqual({ ok: false })
    expect(readFields(plaster, { pack_qty: '30' }, NEW)).toEqual({ ok: true, fields: { pack_unit: 'kg', pack_qty: 30 } })
    expect(readFields(plaster, { pack_qty: '30', consumption_m2: '8.5', brand: 'Knauf' }, NEW))
      .toEqual({ ok: true, fields: { pack_unit: 'kg', pack_qty: 30, consumption_m2: 8.5, brand: 'Knauf' } })
    expect(readFields(plaster, { pack_qty: '61' }, NEW)).toEqual({ ok: false })
    expect(readFields(plaster, { pack_qty: '30', consumption_m2: '2' }, NEW)).toEqual({ ok: false })
    // Grout from 0.5 kg, screed from 5 kg and no use per m²; tape a roll of 1–100 m.
    expect(readFields(materialKind('zatirka')!, { pack_qty: '0.5', color_hex: 'ffffff' }, NEW))
      .toEqual({ ok: true, fields: { pack_unit: 'kg', pack_qty: 0.5, color_hex: '#FFFFFF' } })
    expect(readFields(materialKind('styajka')!, { pack_qty: '4' }, NEW)).toEqual({ ok: false })
    expect(materialKind('styajka')!.fields.some((f) => f.key === 'consumption_m2')).toBe(false)
    expect(readFields(materialKind('gidro_lenta')!, { pack_qty: '10' }, NEW)).toEqual({ ok: true, fields: { pack_unit: 'm', pack_qty: 10 } })
    expect(readFields(materialKind('gidro_lenta')!, { pack_qty: '101' }, NEW)).toEqual({ ok: false })
    // Skinali and silicone: a colour and a brand, both optional, no pack.
    expect(readFields(materialKind('skinali')!, {}, NEW)).toEqual({ ok: true, fields: {} })
    expect(readFields(materialKind('silikon')!, { color_hex: '#1f1f1f' }, NEW)).toEqual({ ok: true, fields: { color_hex: '#1F1F1F' } })
  })

  it('a primer picks kg or litres (none picked); in litres its use per m² is required, 1–30 l', () => {
    const primer = materialKind('grunt')!
    expect(readFields(primer, { pack_qty: '10' }, NEW)).toEqual({ ok: false })
    expect(readFields(primer, { pack_unit: 'kg', pack_qty: '10' }, NEW)).toEqual({ ok: true, fields: { pack_unit: 'kg', pack_qty: 10 } })
    expect(readFields(primer, { pack_unit: 'litr', pack_qty: '10' }, NEW)).toEqual({ ok: false })
    expect(readFields(primer, { pack_unit: 'litr', pack_qty: '40', consumption_m2: '0.1' }, NEW)).toEqual({ ok: false })
    expect(readFields(primer, { pack_unit: 'kg', pack_qty: '40' }, NEW)).toEqual({ ok: true, fields: { pack_unit: 'kg', pack_qty: 40 } })
    expect(readFields(primer, { pack_unit: 'litr', pack_qty: '10', consumption_m2: '0.1' }, NEW))
      .toEqual({ ok: true, fields: { pack_unit: 'litr', pack_qty: 10, consumption_m2: 0.1 } })
  })

  it('an edit sends an emptied use per m², colour and brand empty, to clear them', () => {
    const grout = materialKind('zatirka')!
    const saved = { category: 'zatirka', pack_qty: 2, pack_unit: 'kg', consumption_m2: 0.3, color_hex: '#FFFFFF', brand: 'Ceresit' } as SellerMaterial
    const v = initialValues(grout, saved)
    expect(v).toEqual({ brand: 'Ceresit', pack_qty: '2', consumption_m2: '0.3', color_hex: '#FFFFFF' })
    expect(readFields(grout, { ...v, consumption_m2: '', color_hex: '', brand: '' }, EDIT))
      .toEqual({ ok: true, fields: { pack_unit: 'kg', pack_qty: 2, consumption_m2: '', color_hex: '', brand: '' } })
  })

  it('sums building materials up under the row', () => {
    const t = i18n.getFixedT('uz')
    expect(materialSummary({ category: 'suvoq', pack_qty: 30, pack_unit: 'kg', consumption_m2: 8.5, brand: 'Knauf' } as SellerMaterial, t))
      .toBe('30 kg · 8.5 kg/m² · Knauf')
    expect(materialSummary({ category: 'grunt', pack_qty: 10, pack_unit: 'litr', consumption_m2: 0.1 } as SellerMaterial, t))
      .toBe('10 litr · 0.1 litr/m²')
    expect(materialSummary({ category: 'zatirka', pack_qty: 2, pack_unit: 'kg', color_hex: '#FFFFFF' } as SellerMaterial, t))
      .toBe('#FFFFFF · 2 kg')
    expect(materialSummary({ category: 'gidro_lenta', pack_qty: 10, pack_unit: 'm' } as SellerMaterial, t)).toBe('10 m')
  })
})
