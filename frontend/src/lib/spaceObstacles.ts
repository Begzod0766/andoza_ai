import type { DesignState, PlacedLight, RoomGeometry, TowelRail, Washer } from '@/store/types'
import type { Rect, RoomModel } from './aiDesignLayout'
import { lightType } from './lightCatalog'
import { isHidden } from './ownedItems'
import { radiatorWidthMm } from './radiator'
import { railSize } from './towelRail'
import { washerBox } from './washer'

export interface Fixtures {
  washers?: Washer[]
  towelRails?: TowelRail[]
  designState?: DesignState
  lights?: PlacedLight[]
}

/** Floor space for opening and using a piece. People can walk here, furniture cannot stand here. */
export function inFront(r: Rect, d = 0.7, w = r.w): Rect {
  const offset = (r.d + d) / 2
  return { x: r.x + Math.sin(r.rotation) * offset, z: r.z + Math.cos(r.rotation) * offset, rotation: r.rotation, w, d }
}

export function fixtureFloor(geometry: RoomGeometry, model: RoomModel, state: Fixtures) {
  const solid: Rect[] = [], access: Rect[] = []
  for (const m of state.washers ?? []) {
    if (isHidden(m)) continue
    const r = washerBox(geometry, m)
    if (r) { solid.push(r); access.push(inFront(r)) }
  }
  function onWall(item: { wallId: string; positionMm: number }, w: number, d: number) {
    const wall = model.walls.find(v => v.id === item.wallId)
    if (!wall) return
    const at = item.positionMm / 1000 - wall.length / 2
    solid.push({ x: wall.midX + wall.dirX * at + wall.nx * d / 2, z: wall.midZ + wall.dirZ * at + wall.nz * d / 2,
      w, d, rotation: Math.atan2(wall.nx, wall.nz) })
  }
  for (const rail of state.towelRails ?? []) onWall(rail, railSize(rail).w / 1000 + 0.1, 0.1)
  const design = state.designState
  for (const r of design?.radiators ?? []) onWall(r, (design?.radiatorPanel?.widthMm ?? radiatorWidthMm(r)) / 1000, 0.16)
  for (const b of design?.scanBoxes ?? []) {
    solid.push({ x: b.xMm / 1000, z: b.yMm / 1000, rotation: b.rotation, w: b.widthMm / 1000, d: b.depthMm / 1000 })
  }
  for (const l of state.lights ?? []) {
    const light = lightType(l.type)
    if (light.mount === 'floor') solid.push({ x: (l.xMm - model.offsetMm.x) / 1000, z: (l.zMm - model.offsetMm.z) / 1000,
      w: light.sizeM.w, d: light.sizeM.d, rotation: 0 })
  }
  return { solid, access }
}
