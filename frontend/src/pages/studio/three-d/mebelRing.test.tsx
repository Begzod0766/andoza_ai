// «Mebel» on the floor and wall rings (spec 2026-12-02). QA #456 6e: in a bathroom (no bathroom
// furniture in the catalog) Pol → Mebel held «Boshqa xonalar» alone, and a piece was two more taps
// away (→ Mehmonxona → the piece). A level that would hold one thing to open is left out.
import { describe, it, expect } from 'vitest'
import i18n from '@/i18n'
import type { CatalogFurniture } from '@/lib/api'
import { mebelRingItems } from './mebelRing'

const row = (id: string, room_type: string, category = 'divan', name_uz = 'Divan') =>
  ({ id, name_uz, category, room_type, store_id: null, store_name: null, placement: 'pol', price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: 100, footprint_d: 50 }) as CatalogFurniture
const labels = (items: { label: string }[]) => items.map((i) => i.label)
const ctx = (catalog: CatalogFurniture[], roomType?: string, panel?: () => void) => ({ catalog, uploads: [], roomType, onPick: () => {}, panel })

describe('mebelRingItems', () => {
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
