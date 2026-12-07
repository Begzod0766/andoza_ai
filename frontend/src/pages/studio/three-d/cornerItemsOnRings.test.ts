/**
 * The corner menu is gone from the phone (owner, 2026-12-02: «Butunlay olib tashla»). Everything it
 * offered has to be on the floor, wall or ceiling ring instead, so nothing is lost with it. This walks
 * the corner menu's own items (as useArcCategories built them; it went with the tablet layout on
 * 2026-12-06) and finds each one on a phone's ring.
 *
 *   corner item                        → ring (phone)
 *   Mebel → room → model               → floor/wall «Mebel» (own room, «Boshqa xonalar»)
 *   Mebel → Yuklangan                  → floor/wall «Mebel» → «Yuklanganlar»
 *   Mebel, nothing to place → Panel    → floor «Mebel» → «Mebel paneli»
 *   Jihozlar → catalog plumbing        → floor «Mebel» (all, 2026-12-03), wall «Santexnika» (wall-hung)
 *   Jihozlar → rail/washer/heater/…    → wall «Santexnika»
 *   Jihozlar → Jihozlar paneli         → floor «Mebel» and wall «Santexnika» → «Jihozlar paneli»
 *   Jihozlar → Nuqta qo'shish (panel)  → wall «Santexnika» → «Quvurlar paneli»
 *   Rang → paper / Bo'yoq paneli       → wall «Oboy» / «Rang» → «Bo'yoq paneli»
 *   Chiroq → fixture                   → ceiling «Chiroq»
 *   Pol → Parket / Kafel / Pol paneli  → floor «Parket» / «Kafel» / «Pol paneli»
 *   Montaj → Montaj paneli             → wall «Elektr» → «Montaj paneli»
 *   Montaj → Isitish (radiator)        → wall «Isitish» (Montaj panel, at the radiators)
 *   Plintus / Karniz                   → floor «Plintus» / ceiling «Karniz»
 */
import { ROOM_TYPES } from '@/lib/roomType'
import { describe, it, expect } from 'vitest'
import i18n from '@/i18n'
import { buildRadialItems } from './radialMenuItems'
import type { RadialItem } from '@/components/studio/SurfaceRadialMenu'
import type { RadialState } from './useSurfaceRadialMenu'
import { LIGHT_TYPES } from '@/lib/lightCatalog'
import { FLOOR_PATTERN_DEFS } from '@/lib/floorGeometry'
import { TILE_SIZES } from '@/lib/tileCatalog'
import { trimProfilesOf } from '@/lib/trimProfiles'
import { takePanelFocus } from '@/lib/panelFocus'

type Call = [string, ...unknown[]]

const WALL: RadialState = { surface: 'wall', wallId: 'A', point: { x: 0.4, y: 1.2, z: -1.5 } }
const FLOOR: RadialState = { surface: 'floor', point: { x: 0.4, y: 0, z: -0.8 } }
const CEILING: RadialState = { surface: 'ceiling', point: { x: 0.4, y: 2.6, z: -0.8 } }

const row = (id: string, name: string, category: string, room_type: string | null, placement: 'pol' | 'devor' | 'shift') =>
  ({ id, name_uz: name, category, room_type, placement, store_id: null, store_name: null, price_uzs: null, glb_url: `/m/${id}.glb`, thumbnail_url: null, footprint_w: 60, footprint_d: 40, height_cm: 80 })
const CATALOG = [
  row('bed', 'Karavot 1', 'karavot', 'yotoqxona', 'pol'),
  row('sofa', 'Divan 1', 'divan', 'mehmonxona', 'pol'),
  row('mirror', 'Oyna 1', 'boshqa', 'hammom', 'devor'),
  row('bath', 'Vanna 1', 'boshqa', 'hammom', 'pol'),
  row('shower', 'Dush kabina', 'boshqa', 'hammom', 'pol'),
  row('wc', 'Unitaz 1', 'boshqa', 'hammom', 'pol'),
  row('basin', 'Rakovina osma', 'boshqa', 'hammom', 'devor'),
  row('ksink', 'Moyka 2', 'boshqa', 'oshxona', 'pol'),
]
const upload = (id: string, placement?: 'pol' | 'devor') =>
  ({ id, name: `Mine ${id}`, emoji: '🪑', blobId: id, modelPath: '', scale: 1, sizeM: { w: 0.5, d: 0.5, h: 0.9 }, hasTextures: false, placement })

function phoneRing(roomType: string | undefined, opts: { catalog?: typeof CATALOG; uploads?: ReturnType<typeof upload>[]; heater?: boolean } = {}) {
  const calls: Call[] = []
  const deps = {
    phone: true,
    roomType,
    waterHeater: opts.heater ?? false,
    setSelectedWall: (id: string | null) => calls.push(['selectWall', id]),
    setActivePhase: (p: string) => calls.push(['phase', p]),
    setShowPanel: (v: boolean) => calls.push(['panel', v]),
    createOpening: () => {}, placeElectrical: () => {}, createWindowStyled: () => {}, createDoorStyled: () => {}, restyleOpening: () => {},
    placeLight: (_p: unknown, t: string) => calls.push(['light', t]),
    setCornice: (t: { id: string } | null) => calls.push(['cornice', t?.id ?? null]),
    setSkirting: (t: { id: string } | null) => calls.push(['skirting', t?.id ?? null]),
    setCeilingDesign: () => {}, setFloorPattern: () => {},
    wallpapers: [{ id: 7, name: 'Oq gul', url: '/media/oq-gul.jpg' }],
    applyWallpaper: () => {}, applyWallColor: () => {}, applyWallTile: () => {},
    addRoomThroughWall: () => {},
    placeFixture: (_w: string, _p: unknown, what: string) => calls.push(['fixture', what]),
    mebel: {
      catalog: opts.catalog ?? CATALOG,
      uploads: opts.uploads ?? [],
      onFloor: (pick: { furnitureId: string }) => calls.push(['floor', pick.furnitureId]),
      onWall: (pick: { furnitureId: string }, wallId: string) => calls.push(['wall', pick.furnitureId, wallId]),
    },
  }
  return { calls, deps: deps as never }
}

/** Every item of a ring, at every depth (a «Boshqalar» included). */
function flat(items: RadialItem[]): RadialItem[] {
  return items.flatMap((i) => [i, ...flat(i.children ?? [])])
}
const keysOf = (items: RadialItem[]) => flat(items).map((i) => i.key)
const find = (items: RadialItem[], key: string) => flat(items).find((i) => i.key === key)

const ROOMS = ['hammom', 'oshxona', 'yotoqxona', 'mehmonxona', undefined] as const

describe('every corner-menu item is on a phone ring', () => {
  it('Jihozlar: the catalog plumbing (bath, shower, toilet, basin) is on the floor ring of a bathroom (its «Mebel», 2026-12-03), and placed where it was tapped', () => {
    const { calls, deps } = phoneRing('hammom')
    const floor = buildRadialItems(FLOOR!, deps)
    const sx = find(floor, 'mebel')!
    expect(sx).toBeDefined()
    for (const id of ['bath', 'shower', 'wc', 'basin']) expect(keysOf(sx.children!), id).toContain(`sx:shop:${id}`)
    // Not the kitchen's sink, not a bed.
    expect(keysOf(sx.children!)).not.toContain('sx:shop:ksink')
    expect(keysOf(sx.children!)).not.toContain('sx:shop:bed')
    find(floor, 'sx:shop:bath')!.onSelect()
    expect(calls).toContainEqual(['floor', 'bath'])
  })

  it('Jihozlar: a wall-hung basin is on the wall ring\'s Santexnika too, hung where the wall was tapped', () => {
    const { calls, deps } = phoneRing('hammom')
    const wall = buildRadialItems(WALL!, deps)
    const sx = find(wall, 'santexnika')!
    expect(keysOf(sx.children!)).toContain('sx:shop:basin')
    expect(keysOf(sx.children!)).not.toContain('sx:shop:bath')
    find(wall, 'sx:shop:basin')!.onSelect()
    expect(calls).toContainEqual(['wall', 'basin', 'A'])
  })

  it('Jihozlar: the kitchen sink of the catalog is on a kitchen floor', () => {
    const { deps } = phoneRing('oshxona')
    expect(keysOf(buildRadialItems(FLOOR!, deps))).toContain('sx:shop:ksink')
  })

  it('Jihozlar: same-named kitchen sinks are told apart by size (prod QA #453)', () => {
    const sink = (id: string, w: number, d: number) => ({ ...row(id, 'Oshxona rakovinasi', 'boshqa', 'oshxona', 'pol'), footprint_w: w, footprint_d: d })
    const { deps } = phoneRing('oshxona', { catalog: [sink('s1', 90, 64), sink('s2', 60, 50), sink('s3', 90, 64)] })
    const sx = find(buildRadialItems(FLOOR!, deps), 'mebel')!
    const item = (id: string) => find(sx.children!, `sx:shop:${id}`)!
    expect(['s1', 's2', 's3'].map((id) => item(id).label)).toEqual(Array(3).fill('Oshxona rakovinasi'))
    expect(['s1', 's2', 's3'].map((id) => item(id).tag)).toEqual(['90×64·1', '60×50', '90×64·2'])
    // A piece whose name is its own carries no tag.
    expect(find(buildRadialItems(FLOOR!, phoneRing('hammom').deps), 'sx:shop:wc')!.tag).toBeUndefined()
  })

  it('Jihozlar: the rail, washer, sink, dishwasher and boiler are on the wall ring', () => {
    expect(keysOf(buildRadialItems(WALL!, phoneRing('hammom').deps))).toEqual(expect.arrayContaining(['sx:rail', 'sx:washer', 'sx:heater']))
    expect(keysOf(buildRadialItems(WALL!, phoneRing('oshxona').deps))).toEqual(expect.arrayContaining(['sx:sink', 'sx:dish', 'sx:washer', 'sx:heater']))
  })

  it('K5: the wall Santexnika ends with the Jihozlar panel, so it peeks on the unturned ring (phone QA 2026-12-03)', () => {
    // The ring opens with its last item peeking on the left (lib/lastChoice): the bath, toilet and basin
    // are added from that panel, and it was off the arc until the ring was turned twice.
    for (const room of ['hammom', 'oshxona']) {
      const sx = find(buildRadialItems(WALL!, phoneRing(room).deps), 'santexnika')!
      expect(sx.children!.at(-1)!.key, room).toBe('sx:panel')
    }
  })

  it('Jihozlar: the Jihozlar panel is on the floor and wall rings, the Quvurlar panel on the wall', () => {
    for (const room of ['hammom', 'oshxona']) {
      for (const [surface, key, phase] of [[FLOOR, 'sx:panel', 'jihozlar'], [WALL, 'sx:panel', 'jihozlar'], [WALL, 'sx:pipes', 'quvurlar']] as const) {
        const { calls, deps } = phoneRing(room)
        const item = find(buildRadialItems(surface!, deps), key)
        expect(item, `${room} ${key}`).toBeDefined()
        expect(item!.closesMenu).toBe(true)
        item!.onSelect()
        expect(calls).toEqual(expect.arrayContaining([['phase', phase], ['panel', true]]))
      }
    }
  })

  it('no Santexnika in a room with no Jihozlar stage, as the corner had none', () => {
    for (const room of ['yotoqxona', 'mehmonxona']) {
      expect(keysOf(buildRadialItems(FLOOR!, phoneRing(room).deps))).not.toContain('santexnika')
    }
  })

  it('Mebel: the room\'s models and the uploads (Yuklanganlar) are on the floor ring', () => {
    const { deps } = phoneRing('yotoqxona', { uploads: [upload('u1')] })
    const keys = keysOf(buildRadialItems(FLOOR!, deps))
    expect(keys).toEqual(expect.arrayContaining(['mebel:yotoqxona:bed', 'mebel:mehmonxona:sofa', 'mebel:uploads', 'mebel:user:u1']))
  })

  it('Mebel: nothing to place still leaves the panel (where a model is uploaded), as the corner\'s Panel did', () => {
    const { calls, deps } = phoneRing('yotoqxona', { catalog: [], uploads: [] })
    const floor = buildRadialItems(FLOOR!, deps)
    const mebel = find(floor, 'mebel')!
    expect(keysOf(mebel.children!)).toEqual(['mebel:panel'])
    expect(mebel.children![0].label).toBe(i18n.t('studio.radial.panel_mebel'))
    mebel.children![0].onSelect()
    expect(calls).toEqual(expect.arrayContaining([['phase', 'mebel'], ['panel', true]]))
  })

  it('Mebel: the panel ends the floor\'s Mebel when there are models too', () => {
    const mebel = find(buildRadialItems(FLOOR!, phoneRing('yotoqxona').deps), 'mebel')!
    expect(mebel.children!.at(-1)!.key).toBe('mebel:panel')
  })

  it('Rang, Chiroq, Pol, Montaj, Plintus and Karniz are on the rings in every room (behind «Boshqalar» at worst)', () => {
    for (const room of ROOMS) {
      const { deps } = phoneRing(room)
      const wall = keysOf(buildRadialItems(WALL!, deps))
      const floor = keysOf(buildRadialItems(FLOOR!, deps))
      const ceiling = keysOf(buildRadialItems(CEILING!, deps))
      const r = String(room)
      expect(wall, r).toEqual(expect.arrayContaining(['wp:7', 'paint:panel', 'wp:panel', 'montaj:panel']))
      expect(ceiling, r).toEqual(expect.arrayContaining(LIGHT_TYPES.map((t) => `light:${t.id}`)))
      expect(floor, r).toEqual(expect.arrayContaining([
        ...FLOOR_PATTERN_DEFS.map((d) => `parket:${d.id}`),
        ...TILE_SIZES.map((t) => `kafel:${t.label}`),
        'floor:panel', 'skirting:none', ...trimProfilesOf('skirting').map((d) => `skirting:${d.id}`),
      ]))
      expect(ceiling, r).toEqual(expect.arrayContaining(['cornice:none', ...trimProfilesOf('cornice').map((d) => `cornice:${d.id}`)]))
    }
  })
})

describe('the desktop ring is as it was', () => {
  it('without `phone`, no floor Santexnika, no Mebel panel, no Jihozlar or Quvurlar panel on the wall', () => {
    const { deps } = phoneRing('hammom')
    const desk = { ...(deps as object), phone: false } as never
    const floor = keysOf(buildRadialItems(FLOOR!, desk))
    const wall = keysOf(buildRadialItems(WALL!, desk))
    expect(floor).not.toContain('santexnika')
    expect(floor).not.toContain('mebel:panel')
    expect(wall).not.toContain('sx:panel')
    expect(wall).not.toContain('sx:pipes')
    expect(wall).not.toContain('sx:shop:basin')
  })
})

describe('Demontaj on a phone (phone QA 2026-12-06 #1)', () => {
  it.each(ROOMS)('the wall and the floor ring of %s open the Demontaj panel', (room) => {
    for (const ring of [WALL, FLOOR]) {
      const { calls, deps } = phoneRing(room)
      const item = find(buildRadialItems(ring!, deps), 'demontaj')
      expect(item, `${ring!.surface} ${room}`).toBeDefined()
      expect(item!.closesMenu).toBe(true)
      item!.onSelect()
      expect(calls).toEqual([['phase', 'demontaj'], ['panel', true]])
    }
  })

  it('it waits under «Boshqalar» in a room of known type, so the room\'s own buttons keep the front', () => {
    const wall = buildRadialItems(WALL!, phoneRing('mehmonxona').deps)
    expect(wall.map((i) => i.key)).not.toContain('demontaj')
    expect(keysOf(find(wall, 'more')!.children!)).toContain('demontaj')
  })
})

describe('the radiators on a phone (phone QA 2026-12-07)', () => {
  it.each(ROOMS)('the wall ring of %s has «Isitish», which opens the Montaj panel at the radiators', (room) => {
    const { calls, deps } = phoneRing(room)
    const item = find(buildRadialItems(WALL!, deps), 'radiator')
    expect(item, String(room)).toBeDefined()
    expect(item!.label).toBe(i18n.t('studio.radial.isitish'))
    expect(item!.closesMenu).toBe(true)
    item!.onSelect()
    expect(calls).toEqual([['phase', 'montaj'], ['panel', true]])
    expect(takePanelFocus('radiator')).toBe(true)
  })

  // Phone QA on prod b95b677b: in a kitchen «Isitish» sat under «Boshqalar», the ring's ninth button. In Montaj
  // the wall ring opens facing Elektr and shows three buttons, so nobody found it. Now it stands right before
  // Elektr in every room, in view as the ring opens.
  it.each([...ROOM_TYPES])('in %s it is in front, right before Elektr, in view as the Montaj ring opens', (room) => {
    const wall = buildRadialItems(WALL!, phoneRing(room).deps).map((i) => i.key)
    expect(wall, String(room)).toContain('radiator')
    expect(wall.indexOf('radiator'), String(room)).toBe(wall.indexOf('elektr') - 1)
    const more = find(buildRadialItems(WALL!, phoneRing(room).deps), 'more')
    if (more) expect(keysOf(more.children!), String(room)).not.toContain('radiator')
  })

  it('not on the floor or the ceiling ring', () => {
    for (const ring of [FLOOR, CEILING]) expect(keysOf(buildRadialItems(ring!, phoneRing('mehmonxona').deps))).not.toContain('radiator')
  })
})

describe('Shpaklovka on a phone (phone QA 2026-12-07)', () => {
  it.each(ROOMS)('the wall ring of %s opens the Shpaklovka panel, next to «Suvoq»', (room) => {
    const { calls, deps } = phoneRing(room)
    const wall = buildRadialItems(WALL!, { ...(deps as object), setPlasterLayer: () => {} } as never)
    const item = find(wall, 'shpaklovka')
    expect(item, String(room)).toBeDefined()
    expect(item!.label).toBe(i18n.t('studio.lib.stage.shpaklovka'))
    expect(item!.closesMenu).toBe(true)
    const keys = keysOf(wall)
    expect(keys.indexOf('shpaklovka')).toBeGreaterThan(keys.indexOf('suvoq'))
    item!.onSelect()
    expect(calls).toEqual([['phase', 'shpaklovka'], ['panel', true]])
  })
})
