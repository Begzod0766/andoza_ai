/**
 * A bathroom's and a kitchen's fixtures are put from the floor's «Mebel», as a bedroom's bed is (owner,
 * 2026-12-03: «Ha, bir xil qil»). The floor's «Mebel» of a room with a Jihozlar stage opens on the room's
 * own fixtures — the catalog's bath, toilet, basin with their pictures, then the machine, the towel rail
 * and the boiler — exactly where a bedroom's opens on its beds; then «Boshqa xonalar», and the Jihozlar
 * panel (free space, the hatch) stays a tap away. Phone and desktop alike, as Mebel is.
 */
import { describe, it, expect } from 'vitest'
import { buildRadialItems } from './radialMenuItems'
import type { RadialItem } from '@/components/studio/SurfaceRadialMenu'
import type { RadialState } from './useSurfaceRadialMenu'

type Call = [string, ...unknown[]]
const FLOOR: RadialState = { surface: 'floor', point: { x: 0.4, y: 0, z: -0.8 } }

const row = (id: string, name: string, room_type: string | null, placement: 'pol' | 'devor', thumb: string | null = null) =>
  ({ id, name_uz: name, category: 'boshqa', room_type, placement, store_id: null, store_name: null, price_uzs: null, glb_url: `/m/${id}.glb`, thumbnail_url: thumb, footprint_w: 60, footprint_d: 40, height_cm: 80 })
const CATALOG = [
  { ...row('bed', 'Karavot 1', 'yotoqxona', 'pol'), category: 'karavot' },
  { ...row('sofa', 'Divan 1', 'mehmonxona', 'pol'), category: 'divan' },
  row('bath', 'Vanna 1', 'hammom', 'pol', '/t/bath.png'),
  row('wc', 'Unitaz 1', 'hammom', 'pol'),
  row('basin', 'Rakovina osma', 'hammom', 'devor'),
  row('ksink', 'Moyka 2', 'oshxona', 'pol'),
  { ...row('table', 'Stol 1', 'oshxona', 'pol'), category: 'stol' },
]

function ring(roomType: string, phone: boolean) {
  const calls: Call[] = []
  const deps = {
    phone, roomType, waterHeater: false,
    setSelectedWall: () => {}, setActivePhase: (p: string) => calls.push(['phase', p]), setShowPanel: (v: boolean) => calls.push(['panel', v]),
    createOpening: () => {}, placeElectrical: () => {}, createWindowStyled: () => {}, createDoorStyled: () => {}, restyleOpening: () => {},
    placeLight: () => {}, setCornice: () => {}, setSkirting: () => {}, setCeilingDesign: () => {}, setFloorPattern: () => {},
    wallpapers: [], applyWallpaper: () => {}, applyWallColor: () => {}, applyWallTile: () => {}, addRoomThroughWall: () => {},
    placeFixture: (w: string, _p: unknown, what: string) => calls.push(['fixture', w, what]),
    nearestWall: () => 'C',
    mebel: {
      catalog: CATALOG, uploads: [],
      onFloor: (pick: { furnitureId: string }) => calls.push(['floor', pick.furnitureId]),
      onWall: (pick: { furnitureId: string }, wallId: string) => calls.push(['wall', pick.furnitureId, wallId]),
    },
  }
  return { calls, items: buildRadialItems(FLOOR!, deps as never) }
}
const keys = (items: RadialItem[] | undefined) => (items ?? []).map((i) => i.key)
const mebelOf = (items: RadialItem[]) => items.find((i) => i.key === 'mebel')!

describe('the floor «Mebel» of a bathroom or kitchen holds its fixtures, as a bedroom\'s holds its beds', () => {
  for (const phone of [true, false]) {
    const dev = phone ? 'phone' : 'desktop'

    it(`${dev}: a bathroom's floor «Mebel» opens on the bath, toilet, basin, machine, rail and boiler; no separate Santexnika`, () => {
      const { items } = ring('hammom', phone)
      expect(keys(items)).not.toContain('santexnika')
      const top = keys(mebelOf(items).children)
      expect(top.slice(0, 6)).toEqual(['sx:shop:bath', 'sx:shop:wc', 'sx:shop:basin', 'sx:rail', 'sx:washer', 'sx:heater'])
      // Then the other rooms, as a bedroom's Mebel goes on to them, and the Jihozlar panel.
      expect(top).toEqual(expect.arrayContaining(['mebel:others', 'sx:panel']))
      expect(top).not.toContain('room:vanna')
    })

    it(`${dev}: a fixture shows its 3D model picture and is put where the floor was tapped`, () => {
      const { items, calls } = ring('hammom', phone)
      const bath = mebelOf(items).children!.find((i) => i.key === 'sx:shop:bath')!
      expect(bath.fill).toBeDefined()
      expect(bath.closesMenu).toBe(true)
      bath.onSelect()
      expect(calls).toContainEqual(['floor', 'bath'])
    })

    it(`${dev}: the machine and rail go on the wall nearest the tap`, () => {
      const { items, calls } = ring('hammom', phone)
      mebelOf(items).children!.find((i) => i.key === 'sx:washer')!.onSelect()
      mebelOf(items).children!.find((i) => i.key === 'sx:rail')!.onSelect()
      expect(calls).toEqual(expect.arrayContaining([['fixture', 'C', 'washer'], ['fixture', 'C', 'rail']]))
    })

    it(`${dev}: the Jihozlar panel (free space, hatch warnings) is a tap away in the floor «Mebel»`, () => {
      const { items, calls } = ring('hammom', phone)
      const panel = mebelOf(items).children!.find((i) => i.key === 'sx:panel')!
      expect(panel.closesMenu).toBe(true)
      panel.onSelect()
      expect(calls).toEqual(expect.arrayContaining([['phase', 'jihozlar'], ['panel', true]]))
    })

    it(`${dev}: a kitchen's floor «Mebel» has its sinks and machines beside its own furniture`, () => {
      const top = keys(mebelOf(ring('oshxona', phone).items).children)
      expect(top).toEqual(expect.arrayContaining(['sx:shop:ksink', 'sx:sink', 'sx:dish', 'sx:washer', 'mebel:oshxona:table', 'sx:panel']))
      expect(top).not.toContain('sx:rail')
    })

    it(`${dev}: a bedroom's floor «Mebel» is as it was — no fixtures, no Jihozlar panel`, () => {
      const top = keys(mebelOf(ring('yotoqxona', phone).items).children)
      expect(top[0]).toBe('mebel:yotoqxona:bed')
      expect(top.some((k) => k.startsWith('sx:'))).toBe(false)
    })
  }
})
