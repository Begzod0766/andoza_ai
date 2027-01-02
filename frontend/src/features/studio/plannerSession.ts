import i18n from '@/i18n'
import { useRoomStore } from '@/store/roomStore'
import { roomModel, overlaps, type Rect } from '@/lib/aiDesignLayout'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'
import { inferRole, isKitchenSet, placementRole, ROLE_GROUP } from '@/lib/furnitureRole'
import { isHidden } from '@/lib/ownedItems'
import { lightType } from '@/lib/lightCatalog'
import { roomRiser } from '@/lib/plumbingRuns'
import { riserKeepClear } from '@/lib/bathroomBoxes'
import { railHalf } from '@/lib/towelRail'
import { followTables, onFloor } from '@/lib/tabletop'
import { machineHalf, machineSize, nearestFreeWasher, riserTaken, washerBox } from '@/lib/washer'
import { fixtureFloor } from '@/lib/spaceObstacles'
import type { Choice, PlannerInput, PlannerItem, Pose } from '@/lib/spacePlanner'
import { placedFurnitureBoxes, placementGeometry } from './nextFurnitureSpot'
import { MADE_PLAN_ROLE } from '@/lib/madePiece'
import { shownFurniture } from '@/lib/shownFurniture'
import { measuredFootprints } from './furnitureNudge'
import { ceilingElevationMm, isOnCeiling } from '@/lib/furnitureMount'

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
  const attached: string[] = []
  const pinned = new Set<string>()
  const measured = new Map<string, ReturnType<typeof measuredFootprints.get>>()
  // Measure every visible instance, including tabletop children and wall/ceiling obstacles.
  const boxes = placedFurnitureBoxes(s).map(b => {
    const f = shownFurniture(s).find(f => b.id === f.id)!
    const row = s.catalogFurniture.find(c => c.id === f.furniture_id)
    const local = s.userFurniture.find(u => u.id === f.furniture_id)?.sizeM
      ?? FURNITURE_CATALOG.find(c => c.id === f.furniture_id)?.sizeM
    const hasW = !!(f.lengthCm || row?.footprint_w || local?.w)
    const hasD = !!(row?.footprint_d || local?.d)
    const hasH = !!(row?.height_cm || local?.h)
    // GLB bounds already include the instance scale, cut length and yaw. Only
    // substitute missing dimensions so catalogue lengths are never scaled twice.
    const size = measuredFootprints.get(f.id)
    if (!hasW || !hasD || !hasH) measured.set(f.id, size)
    const k = f.scaleOverride ?? 1
    const catalogOnly = row && !row.glb_url && !local ? row : undefined
    const w = catalogOnly?.footprint_w && !f.lengthCm ? catalogOnly.footprint_w * k / 100
      : hasW ? b.w : size?.hw ? size.hw * 2 : 0.6 * k
    const d = catalogOnly?.footprint_d ? catalogOnly.footprint_d * k / 100
      : hasD ? b.d : size?.hd ? size.hd * 2 : 0.6 * k
    // Keep the real height for fit checks even if Studio scales a tall model down for display.
    const h = hasH ? Math.max(((row?.height_cm ?? 0) / 100 || local?.h || 0) * k, b.h ?? 0)
      : size?.naturalH || size?.h || b.h || 0.8
    const y0 = isOnCeiling(f) ? ceilingElevationMm(h * 1000, s.ceilingHeight) / 1000 : b.y0
    const estimated = !(hasW || size?.hw) || !(hasD || size?.hd) || !(hasH || size?.h)
    return { ...b, f, row, w, d, h, y0, estimated }
  })
  const sinks = s.washers.filter(m => !isHidden(m) && m.kind === 'kitchen_sink')
  const builtIn = new Set<string>()
  for (const b of boxes) {
    const { f, row, w, d } = b
    const name = b.name || f.name || i18n.t('ai.qism_mebel')
    if (f.tabletop || b.hung) attached.push(name)
    if (f.tabletop) continue
    const role = /gilam|rug|carpet|kovrolin/i.test(row?.category ?? '') ? 'rug'
      : b.made ? MADE_PLAN_ROLE
      : isKitchenSet(name) ? 'kitchen_set' : placementRole(b.role ?? inferRole(row?.category, name), name)
    const rect = { x: b.x / 1000, z: b.y / 1000, rotation: b.rotation, w, d }
    if (b.hung) { overhead.push({ rect, bottom: b.y0 ?? 0 }); continue }
    const id = 'piece-' + f.id
    const sinkRow = b.made ? b.kitchenRow : role === 'kitchen_set'
    if (sinkRow) {
      for (const m of sinks) {
        const sink = washerBox(geometry, m)
        if (sink && overlaps(rect, sink, 0)) builtIn.add(m.id)
      }
    }
    const linked = boxes.filter(child => child.f.tabletop?.id === f.id)
    // A display-only ceiling fit must not silently make a physically oversized product fit.
    const h = Math.max(b.h,
      ...linked.map(child => (child.y0 ?? 0) + child.h))
    const estimated = b.estimated || linked.some(child => child.estimated)
    const locked = ROLE_GROUP[role] === 'plumbing' || (!!sinkRow && !!sinks.length) || !!f.owned || linked.some(l => l.f.owned)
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
  const shownAt = new Map(items.map(i => [i.id, i.rect]))
  /** Left where it is shown, to a millimetre. */
  function stays(id: string, r: Rect): boolean {
    const was = shownAt.get(id)
    return !!was && Math.hypot(r.x - was.x, r.z - was.z) < 0.001 && Math.abs(Math.sin((r.rotation - was.rotation) / 2)) < 0.001
  }
  function project(choice: Choice, locks: Set<string>): Layout {
    const moves = new Map(choice.placements.filter(p => !locks.has(p.id) && !items.find(i => i.id === p.id)?.locked).map(p => [p.id, p]))
    return {
      furniture: followTables(s.furniture.map(f => {
        const id = 'piece-' + f.id
        const r = moves.get(id)?.rect
        // Off an empty made piece it is still linked to in the saved room: left where it is shown, it is back on
        // that when it is filled again; moved, it stands where it is put.
        return r && !(f.tabletop && stays(id, r)) ? { ...onFloor(f), x: r.x * 1000, y: r.z * 1000, rotation: r.rotation } : f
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
    // A GLB may finish loading during a preview without changing the room store.
    for (const [id, before] of measured) {
      const after = measuredFootprints.get(id)
      if (before?.hw !== after?.hw || before?.hd !== after?.hd || before?.h !== after?.h || before?.naturalH !== after?.naturalH) return false
    }
    return now.roomId === s.roomId && now.furniture === s.furniture && now.emptyMade === s.emptyMade && now.washers === s.washers && now.lights === s.lights &&
      now.catalogFurniture === s.catalogFurniture && now.userFurniture === s.userFurniture && now.towelRails === s.towelRails &&
      now.ceilingHeight === s.ceilingHeight && now.plumbingRiser === s.plumbingRiser && now.designState === s.designState &&
      JSON.stringify(placementGeometry(now)) === JSON.stringify(geometry)
  }
  return { input, model, pinned, current, project, attached }
}
