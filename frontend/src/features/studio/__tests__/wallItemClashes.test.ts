import { beforeEach, describe, expect, it } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'
import { wallWalk } from '@/lib/plumbingRuns'
import { wallItemClashes } from '@/features/studio/wallItemClashes'

const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry
const st = () => useRoomStore.getState()
/** The couch (2.10 × 0.90 × 0.80 m) against wall A, centred `alongMm` along it, facing the room. */
function couchAt(alongMm: number) {
  const w = wallWalk(geometry).find((x) => x.id === 'A')!
  const t = alongMm / 1000
  return { id: 'c', furniture_id: 'couch_84', x: (w.startX + w.dirX * t + w.nx * 0.45) * 1000, y: (w.startZ + w.dirZ * t + w.nz * 0.45) * 1000, rotation: Math.atan2(w.nx, w.nz) }
}

beforeEach(() => {
  st().resetRoom()
  useRoomStore.setState({ geometry, catalogFurniture: [], userFurniture: [] })
})

describe('wallItemClashes', () => {
  it('nothing in the room: no clash', () => {
    expect(wallItemClashes(st())).toEqual({})
  })

  it('a machine in the couch: the machine names the couch', () => {
    useRoomStore.setState({ furniture: [couchAt(1250)], washers: [{ id: 'm', wallId: 'A', positionMm: 800 }] })
    expect(wallItemClashes(st())).toEqual({ m: ["Uch o'rinli divan"] })
  })

  it('a rail hung at 1 m above the 0.8 m couch does not touch it; one at 0.5 m does', () => {
    useRoomStore.setState({ furniture: [couchAt(1250)], towelRails: [{ id: 'r', wallId: 'A', positionMm: 1250, heightMm: 1000 }] })
    expect(wallItemClashes(st())).toEqual({})
    useRoomStore.setState({ towelRails: [{ id: 'r', wallId: 'A', positionMm: 1250, heightMm: 500 }] })
    expect(wallItemClashes(st())).toEqual({ r: ["Uch o'rinli divan"] })
  })

  it('on another wall: no clash', () => {
    useRoomStore.setState({ furniture: [couchAt(1250)], washers: [{ id: 'm', wallId: 'C', positionMm: 800 }] })
    expect(wallItemClashes(st())).toEqual({})
  })
})

describe('a kitchen sink in the cabinets that carry it', () => {
  const SET = { id: 'set', name_uz: 'Oshxona garnituri', category: 'oshxona', placement: 'pol', footprint_w: 180, footprint_d: 56, height_cm: 72, glb_url: 'x', room_type: 'oshxona' } as never
  const ROW = { id: 'row', name: 'Pastki qator', emoji: '', blobId: 'row', modelPath: 'x', scale: 1, sizeM: { w: 1.8, d: 0.56, h: 0.72 }, mebelPart: 'floor', hasBase: true, version: 1 }
  const at = (furniture_id: string) => ({ ...couchAt(1250), id: 'a', furniture_id })
  const touches = (kind?: 'kitchen_sink') => {
    useRoomStore.setState({ washers: [{ id: 'm', wallId: 'A', positionMm: 1250, ...(kind ? { kind } : {}) }] })
    return wallItemClashes(st())
  }

  it("does not touch them, a shop's set or a row made on /mebel; a washing machine there does", () => {
    for (const [id, name] of [['set', 'Oshxona garnituri'], ['row', 'Pastki qator']]) {
      useRoomStore.setState({ furniture: [at(id)], catalogFurniture: [SET], userFurniture: [ROW as never] })
      expect([touches('kitchen_sink'), touches()]).toEqual([{}, { m: [name] }])
    }
  })

  it('touches what is no kitchen row: a made piece with no cabinet on the floor, a couch', () => {
    useRoomStore.setState({ furniture: [at('row')], userFurniture: [{ ...ROW, hasBase: false } as never] })
    expect(touches('kitchen_sink')).toEqual({ m: ['Pastki qator'] })
    useRoomStore.setState({ furniture: [couchAt(1250)] })
    expect(touches('kitchen_sink')).toEqual({ m: ["Uch o'rinli divan"] })
  })
})

describe('a shop fixture with no height (mobile QA 2026-11-18, #298)', () => {
  it('a toilet whose row has no height_cm, standing in the machine: the machine names it', () => {
    // The shop's "Unitaz" (56 × 70, no height): read as 0 m tall, it touched nothing at any height.
    useRoomStore.setState({
      catalogFurniture: [{ id: 'wc', name_uz: 'Unitaz', category: 'boshqa', room_type: 'hammom', glb_url: '/m/wc.glb', footprint_w: 56, footprint_d: 70, height_cm: null } as never],
      furniture: [{ id: 't', furniture_id: 'wc', name: 'Unitaz', x: 860, y: -600, rotation: -Math.PI / 2 } as never],
      washers: [{ id: 'm', wallId: 'A', positionMm: 2200 }],
    })
    expect(wallItemClashes(st())).toEqual({ m: ['Unitaz'] })
  })
})

describe('a shower with no height (mobile QA #381, 2026-11-22)', () => {
  it('a rail hung at 1 m inside a glass shower whose row has no height_cm names the shower', () => {
    // The shop's "Dush 2 (shishali)" (100 × 100, no height): read as 0.8 m tall, the rails hidden inside it
    // at 1 m touched nothing, and the panel said nothing while the 3D showed no rail.
    const a = wallWalk(geometry).find((x) => x.id === 'A')!
    const along = 0.6
    useRoomStore.setState({
      catalogFurniture: [{ id: 'sh', name_uz: 'Dush 2 (shishali)', category: 'boshqa', room_type: 'hammom', glb_url: '/m/sh.glb', footprint_w: 100, footprint_d: 100, height_cm: null } as never],
      furniture: [{ id: 's', furniture_id: 'sh', name: 'Dush 2 (shishali)', x: (a.startX + a.dirX * along + a.nx * 0.5) * 1000, y: (a.startZ + a.dirZ * along + a.nz * 0.5) * 1000, rotation: Math.atan2(a.nx, a.nz) } as never],
      towelRails: [{ id: 'r', wallId: 'A', positionMm: 650, heightMm: 1000 }],
    })
    expect(wallItemClashes(st())).toEqual({ r: ['Dush 2 (shishali)'] })
  })
})

describe('a hung piece (spec 2026-12-02)', () => {
  it('is a solid from its own height up: a rail under a piece hung high is clear, one at its height is not', () => {
    useRoomStore.setState({ towelRails: [{ id: 'r', wallId: 'A', positionMm: 1250, heightMm: 1000 }] })
    useRoomStore.setState({ furniture: [{ ...couchAt(1250), wallId: 'A', elevationMm: 1900 }] })
    expect(wallItemClashes(st())).toEqual({})
    useRoomStore.setState({ furniture: [{ ...couchAt(1250), wallId: 'A', elevationMm: 1200 }] })
    expect(wallItemClashes(st())).toEqual({ r: ["Uch o'rinli divan"] })
  })
})
