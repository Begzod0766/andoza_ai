// «Mebel» on the floor and wall rings (spec 2026-12-02). QA #456 6e: in a bathroom (no bathroom
// furniture in the catalog) Pol → Mebel held «Boshqa xonalar» alone, and a piece was two more taps
// away (→ Mehmonxona → the piece). A level that would hold one thing to open is left out.
import { describe, it, expect } from 'vitest'
import i18n from '@/i18n'
import type { CatalogFurniture } from '@/lib/api'
import { ceilingLampItems, ceilingMebelButton, ceilingMebelPieces, mebelRingHasPieces, mebelRingItems } from './mebelRing'
import type { MebelPick } from '@/features/studio/placeAt'
import type { UserFurnitureEntry } from '@/store/types'

const row = (id: string, room_type: string, category = 'divan', name_uz = 'Divan') =>
  ({ id, name_uz, category, room_type, store_id: null, store_name: null, placement: 'pol', price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: 100, footprint_d: 50 }) as CatalogFurniture
const labels = (items: { label: string }[]) => items.map((i) => i.label)
const ctx = (catalog: CatalogFurniture[], roomType?: string, panel?: () => void) => ({ catalog, uploads: [], roomType, onPick: () => {}, panel })

describe('mebelRingItems', () => {
  it('keeps estimated samples but omits QA uploads', () => {
    const items = mebelRingItems('pol', ctx([
      { ...row('a', 'mehmonxona'), price_estimated: true },
      { ...row('b', 'mehmonxona', 'divan', 'QA Mobile'), studio_fixture: true },
    ], 'mehmonxona'))
    expect(labels(items)).toEqual(['Divan'])
  })

  it('a room with its own pieces: those first, then «Boshqa xonalar»', () => {
    const items = mebelRingItems('pol', ctx([row('a', 'mehmonxona'), row('b', 'yotoqxona', 'krovat', 'Krovat')], 'mehmonxona'))
    expect(labels(items)).toEqual(['Divan', i18n.t('studio.radial.other_rooms')])
  })

  it('no_own_pieces: a bathroom with no pieces of its own shows the other rooms straight away', () => {
    const items = mebelRingItems('pol', ctx([row('a', 'mehmonxona'), row('b', 'yotoqxona', 'krovat', 'Krovat')], 'hammom', () => {}))
    expect(labels(items)).toEqual([i18n.t('studio.add.room_mehmonxona'), i18n.t('studio.add.room_yotoqxona'), i18n.t('studio.radial.panel_mebel')])
    expect(labels(items)).not.toContain(i18n.t('studio.radial.other_rooms'))
  })

  it('one_group: a single room of pieces and nothing else opens on the pieces', () => {
    const items = mebelRingItems('pol', ctx([row('a', 'mehmonxona')], 'hammom'))
    expect(labels(items)).toEqual(['Divan'])
  })

  it('one group beside the panel stays a group: the panel is a choice too', () => {
    const items = mebelRingItems('pol', ctx([row('a', 'mehmonxona')], 'hammom', () => {}))
    expect(labels(items)).toEqual([i18n.t('studio.add.room_mehmonxona'), i18n.t('studio.radial.panel_mebel')])
  })
})

describe('mebelRingItems: the room\'s own pieces, what it is furnished with first (phone QA 2026-12, K1)', () => {
  const own = (items: { key: string; label: string }[]) => items.filter((i) => /^mebel:[a-z]+:/.test(i.key)).map((i) => i.label)

  it('a bedroom opens on its beds, not on the shop\'s desks and shelves (the bed was ~5 turns of the ring away)', () => {
    const catalog = [
      row('s', 'yotoqxona', 'shkaf', 'Стеллаж Aurora'), row('t', 'yotoqxona', 'stol', 'Ish stoli'),
      row('w', 'yotoqxona', 'shkaf', 'Shkaf 1'), row('b', 'yotoqxona', 'karavot', 'Karavot 1'),
    ]
    expect(own(mebelRingItems('pol', ctx(catalog, 'yotoqxona'))).slice(0, 2)).toEqual(['Karavot 1', 'Shkaf 1'])
  })

  it('a living room opens on its sofas and armchairs', () => {
    const catalog = [
      row('s', 'mehmonxona', 'shkaf', 'Стеллаж Aurora'), row('t', 'mehmonxona', 'stol', 'Стол Double'),
      row('k', 'mehmonxona', 'divan', 'Kreslo 1'), row('d', 'mehmonxona', 'divan', 'Divan 1'),
    ]
    expect(own(mebelRingItems('pol', ctx(catalog, 'mehmonxona'))).slice(0, 2)).toEqual(['Divan 1', 'Kreslo 1'])
  })

  it('a study keeps its desks first (the QA found it right): it is not sorted as a living room', () => {
    const catalog = [row('d', 'mehmonxona', 'divan', 'Divan 1'), row('t', 'mehmonxona', 'stol', 'Ish stoli')]
    expect(own(mebelRingItems('pol', ctx(catalog, 'kabinet')))[0]).toBe('Ish stoli')
  })

  it('a children\'s room: the children\'s pieces first, a kids\' chair with no room of its own included', () => {
    const catalog = [
      row('b', 'yotoqxona', 'karavot', 'Karavot 1'),
      { ...row('k', 'x', 'stul', 'FITZ KIDS bolalar stuli'), room_type: null } as CatalogFurniture,
    ]
    expect(own(mebelRingItems('pol', ctx(catalog, 'bolalar')))).toEqual(['FITZ KIDS bolalar stuli', 'Karavot 1'])
  })
})

describe('the catalog\'s lamps on the rings', () => {
  const lamp = (id: string, placement: 'shift' | 'devor' | 'pol', name_uz: string) =>
    ({ ...row(id, null as unknown as string, 'lampa', name_uz), room_type: null, placement }) as CatalogFurniture

  it('a bra is on the wall\'s «Mebel», after the room\'s own wall pieces; a chandelier is not', () => {
    const shelf = { ...row('s', 'mehmonxona', 'shkaf', 'Osma javon'), placement: 'devor' } as CatalogFurniture
    const items = mebelRingItems('devor', ctx([shelf, lamp('b', 'devor', 'Bra chiroq'), lamp('c', 'shift', 'Qandil')], 'mehmonxona'))
    expect(labels(items).slice(0, 2)).toEqual(['Osma javon', 'Bra chiroq'])
    expect(labels(items)).not.toContain('Qandil')
  })

  it('no wall or ceiling lamp on the floor\'s «Mebel»', () => {
    const items = mebelRingItems('pol', ctx([row('a', 'mehmonxona'), lamp('b', 'devor', 'Bra chiroq'), lamp('c', 'shift', 'Qandil')], 'mehmonxona'))
    expect(labels(items)).not.toContain('Bra chiroq')
    expect(labels(items)).not.toContain('Qandil')
  })

  it('a torshir is on the floor\'s «Mebel», after the room\'s own pieces, in any room (audit 2026-12-12)', () => {
    for (const kind of ['mehmonxona', 'yotoqxona', 'hammom', undefined]) {
      const items = mebelRingItems('pol', ctx([row('a', 'mehmonxona'), lamp('t', 'pol', 'Torshir Arco')], kind))
      expect(labels(items), String(kind)).toContain('Torshir Arco')
    }
    const items = mebelRingItems('pol', ctx([row('a', 'mehmonxona'), lamp('t', 'pol', 'Torshir Arco')], 'mehmonxona'))
    expect(labels(items).indexOf('Torshir Arco')).toBeGreaterThan(labels(items).indexOf(row('a', 'mehmonxona').name_uz))
    expect(labels(mebelRingItems('devor', ctx([lamp('t', 'pol', 'Torshir Arco')], 'mehmonxona')))).not.toContain('Torshir Arco')
  })

  it('ceilingLampItems: the ceiling lamps, and picking one hands over a shift pick', () => {
    const picks: MebelPick[] = []
    const items = ceilingLampItems({ catalog: [lamp('b', 'devor', 'Bra chiroq'), lamp('c', 'shift', 'Qandil')], uploads: [], onPick: (p) => picks.push(p) })
    expect(labels(items)).toEqual(['Qandil'])
    items[0].onSelect()
    expect(picks[0]).toMatchObject({ furnitureId: 'c', placement: 'shift' })
  })
})

describe('mebelRingItems: the hallway pieces (phone QA 2026-12-06 #7)', () => {
  const loose = (id: string, name: string, category = 'shkaf') => ({ ...row(id, 'x', category, name), room_type: null }) as CatalogFurniture
  const CAT = [row('a', 'mehmonxona'), row('k', 'yotoqxona', 'karavot', 'Karavot'), loose('shoe', "Oyoq kiyim javoni, yog'och"), loose('hall', 'Dahliz shkafi, oynali va ilgichli'), loose('book', 'Kitob javoni')]
  /** Every catalog piece in a group: group label → piece labels. */
  const groups = (items: ReturnType<typeof mebelRingItems>) => {
    const others = items.find((i) => i.key === 'mebel:others')
    return Object.fromEntries((others?.children ?? items).filter((i) => i.key.startsWith('room:')).map((g) => [g.key, labels(g.children!)]))
  }

  it('«Boshqa xonalar» has a «Dahliz» group, and the shoe rack and the hallway wardrobe are only there', () => {
    const items = mebelRingItems('pol', ctx(CAT, 'mehmonxona'))
    const g = groups(items)
    expect(g['room:dahliz']).toEqual(["Oyoq kiyim javoni, yog'och", 'Dahliz shkafi, oynali va ilgichli'])
    for (const [key, pieces] of Object.entries(g)) {
      if (key !== 'room:dahliz') expect(pieces, key).not.toContain("Oyoq kiyim javoni, yog'och")
    }
    // Not among the living room's own pieces either; a bookcase still is.
    expect(labels(items)).not.toContain("Oyoq kiyim javoni, yog'och")
    expect(labels(items)).toContain('Kitob javoni')
    expect(find(items, 'room:dahliz')!.label).toBe(i18n.t('studio.add.room_dahliz'))
  })
})

function find(items: ReturnType<typeof mebelRingItems>, key: string): ReturnType<typeof mebelRingItems>[number] | undefined {
  for (const i of items) {
    if (i.key === key) return i
    const hit = i.children ? find(i.children, key) : undefined
    if (hit) return hit
  }
  return undefined
}

describe('the ceiling ring\'s «Mebel» (island hood, 2026-12-06)', () => {
  const hood = { ...row('h', 'oshxona', 'boshqa', "Orol vityajkasi, shiftga osiladigan, po'lat"), placement: 'shift' } as CatalogFurniture
  const lamp = { ...row('l', null as unknown as string, 'lampa', 'Lyustra'), placement: 'shift' } as CatalogFurniture
  const sofa = row('s', 'oshxona')

  it('offers the ceiling pieces that are not lamps: the lamps are «Chiroq»\'s', () => {
    expect(ceilingMebelPieces([hood, lamp, sofa], 'oshxona').map((f) => f.id)).toEqual(['h'])
    expect(ceilingLampItems(ctx([hood, lamp, sofa])).map((i) => i.label)).toEqual(['Lyustra'])
  })

  it('a kitchen\'s hood in a kitchen, not in a bedroom; any room when its kind is not known', () => {
    expect(ceilingMebelPieces([hood], 'oshxona')).toHaveLength(1)
    expect(ceilingMebelPieces([hood], 'yotoqxona')).toHaveLength(0)
    expect(ceilingMebelPieces([hood], undefined)).toHaveLength(1)
  })

  it('the hood hangs from the ceiling when picked; no button when there is nothing to hang', () => {
    const picks: MebelPick[] = []
    const [button] = ceilingMebelButton({ catalog: [hood, lamp], roomType: 'oshxona', onPick: (p) => picks.push(p) })
    expect(button.label).toBe(i18n.t('studio.shared.mebel'))
    expect(button.children!.map((c) => c.label)).toEqual(["Orol vityajkasi, shiftga osiladigan, po'lat"])
    button.children![0].onSelect()
    expect(picks).toHaveLength(1)
    expect(picks[0].placement).toBe('shift')
    expect(ceilingMebelButton({ catalog: [lamp, sofa], roomType: 'oshxona', onPick: () => {} })).toEqual([])
  })
})

describe('the pieces made on /mebel: «Yasaganlarim»', () => {
  const own = (id: string, name: string, over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry =>
    ({ id, name, emoji: '📦', blobId: id, modelPath: '', scale: 1, sizeM: { w: 1.8, d: 0.56, h: 0.72 }, hasTextures: false, ...over })
  const floor = (id: string, name: string, over: Partial<UserFurnitureEntry> = {}) => own(id, name, { mebelPart: 'floor', placement: 'pol', category: 'shkaf', ...over })
  const wall = (id: string, name: string, over: Partial<UserFurnitureEntry> = {}) => own(id, name, { mebelPart: 'wall', placement: 'devor', category: 'shkaf', ...over })
  const upload = own('u', 'Yuklangan model')
  const ring = (placement: 'pol' | 'devor', uploads: UserFurnitureEntry[], picks: MebelPick[] = []) =>
    mebelRingItems(placement, { catalog: [row('a', 'yotoqxona')], uploads, roomType: 'mehmonxona', onPick: (p) => picks.push(p) })
  const group = (items: ReturnType<typeof ring>, key: string) => items.find((i) => i.key === key)

  it('the floor ring has those that stand, the wall ring those that hang', () => {
    const all = [floor('f', 'Oshxona · pastki qator'), wall('w', 'Oshxona · tepa qator'), upload]
    const onFloor = group(ring('pol', all), 'mebel:made')
    expect([onFloor?.label, onFloor?.children!.map((c) => c.label)]).toEqual(['Yasaganlarim', ['Oshxona · pastki qator']])
    expect(group(ring('devor', all), 'mebel:made')?.children!.map((c) => c.label)).toEqual(['Oshxona · tepa qator'])
    expect(group(ring('pol', all), 'mebel:uploads')?.children!.map((c) => c.label)).toEqual(['Yuklangan model'])
    expect(group(ring('devor', all), 'mebel:uploads')).toBeUndefined()
  })

  it('picking one places it', () => {
    const picks: MebelPick[] = []
    group(ring('devor', [wall('w', 'Tepa qator', { modelPath: 'blob:w' })], picks), 'mebel:made')!.children![0].onSelect()
    expect(picks).toMatchObject([{ furnitureId: 'w', placement: 'devor', sizeM: { w: 1.8, d: 0.56 } }])
  })

  it.each(['pol', 'devor'] as const)('a missing file on %s only offers to retry', (where) => {
    const picks: MebelPick[] = []
    const piece = (where === 'pol' ? floor : wall)('missing', 'Shkaf')
    const item = group(ring(where, [piece], picks), 'mebel:made')!.children![0]
    expect(item.hint).toBe('Qayta yuklash')
    expect(item.closesMenu).toBe(false)
    item.onSelect()
    expect(picks).toEqual([])
  })

  it('with none there is no such group, and the ring is as it was', () => {
    expect(group(ring('pol', [upload]), 'mebel:made')).toBeUndefined()
    expect(ring('pol', [upload]).map((i) => i.key)).toEqual(['room:yotoqxona', 'mebel:uploads'])
  })

  it('one alone is enough for the ring to have something to place', () => {
    const has = (uploads: UserFurnitureEntry[]) => mebelRingHasPieces('pol', { catalog: [], uploads })
    expect([has([floor('f', 'Shkaf')]), has([wall('w', 'Shkaf')]), has([])]).toEqual([true, false, false])
  })

  it('two of one name are told apart by their size', () => {
    const two = [floor('1', 'Oshxona'), floor('2', 'Oshxona', { sizeM: { w: 2.4, d: 0.56, h: 0.72 } }), floor('3', 'Shkaf')]
    expect(group(ring('pol', two), 'mebel:made')!.children!.map((c) => c.tag)).toEqual(['180×56', '240×56', undefined])
    // Uploads are as they were.
    const uploads = two.map(({ mebelPart: _made, ...e }) => e)
    expect(group(ring('pol', uploads), 'mebel:uploads')!.children!.map((c) => c.tag)).toEqual([undefined, undefined, undefined])
  })
})
