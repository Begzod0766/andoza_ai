import i18n from '@/i18n'
import { useRoomStore } from '@/store/roomStore'
import { roomModel, overlaps } from '@/lib/aiDesignLayout'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'
import { inferRole, isKitchenSet, placementRole, ROLE_GROUP } from '@/lib/furnitureRole'
import { isHidden } from '@/lib/ownedItems'
import { lightType } from '@/lib/lightCatalog'
import { roomRiser } from '@/lib/plumbingRuns'
import { riserKeepClear } from '@/lib/bathroomBoxes'
import { railHalf } from '@/lib/towelRail'
import { followTables } from '@/lib/tabletop'
import { machineHalf, machineSize, nearestFreeWasher, riserTaken, washerBox } from '@/lib/washer'
import { fixtureFloor } from '@/lib/spaceObstacles'
import type { Choice, PlannerInput, PlannerItem, Pose } from '@/lib/spacePlanner'
import { placedFurnitureBoxes, placementGeometry } from './nextFurnitureSpot'

type Room = ReturnType<typeof useRoomStore.getState>
type Layout = Pick<Room, 'furniture' | 'lights' | 'washers'>

export function plannerSession(s: Room) {
  const geometry = placementGeometry(s)
  const model = roomModel(geometry)
  const { solid } = fixtureFloor(geometry, model, { designState: s.designState, towelRails: s.towelRails })
  const riser = roomRiser(geometry, s.plumbingRiser)
  if (s.roomType === 'hammom' || s.roomType === 'oshxona') solid.push(...riserKeepClear(geometry, riser))
  const overhead: PlannerInput['overhead'] = []
  const items: PlannerItem[] = []
  const pinned = new Set<string>()
  const boxes = placedFurnitureBoxes(s)
  const sinks = s.washers.filter(m => !isHidden(m) && m.kind === 'kitchen_sink')
  const builtIn = new Set<string>()
  for (const b of boxes) {
    const f = s.furniture.find(f => b.id === f.id)!
    if (f.tabletop) continue
    const row = s.catalogFurniture.find(c => c.id === f.furniture_id)
    const name = b.name || f.name || i18n.t('ai.qism_mebel')
    const role = /gilam|rug|carpet|kovrolin/i.test(row?.category ?? '') ? 'rug'
      : isKitchenSet(name) ? 'kitchen_set' : placementRole(b.role ?? inferRole(row?.category, name), name)
    const k = f.scaleOverride ?? 1
    const w = b.w || (row?.footprint_w ? row.footprint_w / 100 : 0.6) * k
    const d = b.d || (row?.footprint_d ? row.footprint_d / 100 : 0.6) * k
    const rect = { x: b.x / 1000, z: b.y / 1000, rotation: b.rotation, w, d }
    if (b.hung) { overhead.push({ rect, bottom: b.y0 ?? 0 }); continue }
    const id = 'piece-' + f.id
    if (role === 'kitchen_set') {
      for (const m of sinks) {
        const sink = washerBox(geometry, m)
        if (sink && overlaps(rect, sink, 0)) builtIn.add(m.id)
      }
    }
    const linked = s.furniture.filter(child => child.tabletop?.id === f.id && !isHidden(child))
    // A display-only ceiling fit must not silently make a physically oversized product fit.
    const h = Math.max((row?.height_cm ?? 0) * k / 100, b.h ?? 0.8, ...linked.map(child =>
      (child.elevationMm ?? 0) / 1000 + (boxes.find(box => box.id === child.id)?.h ?? 0.8)))
    const estimated = row ? !(row.footprint_w && row.footprint_d && row.height_cm)
      : !s.userFurniture.some(u => u.id === f.furniture_id && u.sizeM) && !FURNITURE_CATALOG.some(c => c.id === f.furniture_id)
    const locked = ROLE_GROUP[role] === 'plumbing' || (role === 'kitchen_set' && !!sinks.length) || !!f.owned || linked.some(l => l.owned)
    items.push({ id, rect, h, name, role, estimated, locked })
  }
  const taken = [...riserTaken(geometry, riser), ...s.towelRails.map(r => ({ ...r, halfMm: railHalf(r) }))]
  for (const m of s.washers) {
    if (isHidden(m) || builtIn.has(m.id)) continue
    const rect = washerBox(geometry, m)
    if (!rect) continue
    const id = 'washer-' + m.id
    const positions: Pose[] = []
    const locked = !!m.owned || m.kind === 'kitchen_sink'
    if (!locked) {
      pinned.add(id)
      const length = geometry.walls.find(w => w.id === m.wallId)?.length ?? 0
      const seen = new Set<number>()
      // Keep the same plumbing wall and only use legal spans. Other machines are in the solver.
      for (let i = 0; i <= 32; i++) {
        const positionMm = nearestFreeWasher(geometry, m.wallId, length * i / 32, taken, undefined, machineHalf(m))
        if (positionMm == null || seen.has(positionMm)) continue
        seen.add(positionMm)
        const box = washerBox(geometry, { ...m, positionMm })
        if (box) positions.push({ rect: box, positionMm })
      }
    }
    const name = i18n.t(m.kind === 'kitchen_sink' ? 'planner.sink' : m.kind === 'dishwasher' ? 'planner.dishwasher' : 'planner.washer')
    items.push({ id, rect, h: machineSize(m).h / 1000, name, role: 'machine', locked, positions, positionMm: m.positionMm })
  }
  const offset = model.offsetMm
  for (const lamp of s.lights) {
    const type = lightType(lamp.type)
    if (type.mount !== 'floor') continue
    const { w, h, d } = type.sizeM
    const rect = { x: (lamp.xMm - offset.x) / 1000, z: (lamp.zMm - offset.z) / 1000, w, d, rotation: lamp.rotation ?? 0 }
    items.push({ id: 'lamp-' + lamp.id, rect, name: i18n.t(type.nameKey), h, role: 'lamp' })
  }
  const input: PlannerInput = { geometry, items, overhead, solid, ceiling: s.ceilingHeight / 1000 }
  function project(choice: Choice, locks: Set<string>): Layout {
    const moves = new Map(choice.placements.filter(p => !locks.has(p.id) && !items.find(i => i.id === p.id)?.locked).map(p => [p.id, p]))
    return {
      furniture: followTables(s.furniture.map(f => {
        const r = moves.get('piece-' + f.id)?.rect
        return r ? { ...f, x: r.x * 1000, y: r.z * 1000, rotation: r.rotation } : f
      })),
      washers: s.washers.map(m => {
        const positionMm = moves.get('washer-' + m.id)?.positionMm
        return positionMm == null ? m : { ...m, positionMm }
      }),
      lights: s.lights.map(l => {
        const r = moves.get('lamp-' + l.id)?.rect
        return r ? { ...l, xMm: r.x * 1000 + offset.x, zMm: r.z * 1000 + offset.z } : l
      }),
    }
  }
  // A background room load, a catalog resize or a door edited in a neighbouring room invalidates the preview.
  function current() {
    const now = useRoomStore.getState()
    return now.roomId === s.roomId && now.furniture === s.furniture && now.washers === s.washers && now.lights === s.lights &&
      now.catalogFurniture === s.catalogFurniture && now.userFurniture === s.userFurniture && now.towelRails === s.towelRails &&
      now.ceilingHeight === s.ceilingHeight && now.plumbingRiser === s.plumbingRiser && now.designState === s.designState &&
      JSON.stringify(placementGeometry(now)) === JSON.stringify(geometry)
  }
  return { input, model, pinned, current, project }
}
