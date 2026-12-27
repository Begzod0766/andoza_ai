import { blocksOpening, overlaps, roomModel, type Rect, type RoomModel } from './aiDesignLayout'
import type { FurnitureRole } from './furnitureRole'
import type { RoomGeometry } from '@/store/types'
import { doorEntries, walkable, type Pt } from './walkway'

export type Role = FurnitureRole | 'machine' | 'lamp'
export type Pose = { rect: Rect; positionMm?: number }
export interface PlannerItem extends Pose {
  id: string
  name: string
  role: Role
  h: number
  estimated?: boolean
  locked?: boolean
  // Only these wall positions may be used for appliances with water connections.
  positions?: Pose[]
}
export interface PlannerInput {
  geometry: RoomGeometry
  ceiling: number
  items: PlannerItem[]
  solid: Rect[]
  overhead: { rect: Rect; bottom: number }[]
}
export interface Placement extends Pose { id: string; role: Role }
export interface Choice { placements: Placement[]; width: number }
export interface PlannerResult {
  choices: Choice[]
  issue?: 'empty' | 'room' | 'locked' | 'fit' | 'path' | 'height'
  item?: string
  cm?: number
}

type State = { placed: Placement[]; solid: Rect[]; clear: Rect[]; targets: Pt[]; score: number }
const order: Partial<Record<Role, number>> = {
  machine: 0, kitchen_set: 1, bed: 2, sofa: 2, dining_table: 3, desk: 4, wardrobe: 5,
  shelf: 6, tv_unit: 7, nightstand: 8, coffee_table: 9, desk_chair: 10, dining_chair: 10, lamp: 12, rug: 13,
}
const distance = (r: Rect, s: Rect) => Math.hypot(r.x - s.x, r.z - s.z)
const hit = (r: Rect, list: Rect[]) => list.some(b => overlaps(r, b, 0))
const paired: Partial<Record<Role, Role>> = {
  dining_chair: 'dining_table', desk_chair: 'desk', nightstand: 'bed', coffee_table: 'sofa', tv_unit: 'sofa', lamp: 'sofa',
}
function relative(base: Rect, shape: Rect, side: number, forward: number, turn = 0): Rect {
  const c = Math.cos(base.rotation), s = Math.sin(base.rotation)
  return { w: shape.w, d: shape.d, x: base.x + side * c + forward * s,
    z: base.z - side * s + forward * c, rotation: base.rotation + turn }
}

/** Reserve use space separately from solids. Different users can share the same aisle. */
function access(role: Role, r: Rect): Rect[] {
  const front = (d: number, w = r.w) => relative(r, { ...r, w, d }, 0, (r.d + d) / 2)
  switch (role) {
    case 'bed':
      return [-1, 1].map(k => relative(r, { ...r, w: 0.6, d: Math.min(1, r.d) }, k * (r.w + 0.6) / 2, 0))
    case 'wardrobe': case 'shelf': case 'kitchen_set': case 'machine': return [front(0.7)]
    case 'bidet': case 'toilet': return [front(0.8)]
    case 'sink': case 'shower': case 'bathtub': return [front(0.7, Math.min(0.7, r.w))]
    case 'desk_chair': case 'dining_chair': return [relative(r, { ...r, d: 0.6 }, 0, -(r.d + 0.6) / 2)]
    case 'armchair': case 'sofa': return [front(0.42, Math.min(0.7, r.w))]
    default: return []
  }
}

function samples(min: number, max: number, step: number, limit: number) {
  if (max < min) return []
  const n = Math.min(limit, Math.ceil((max - min) / step))
  return Array.from({ length: n + 1 }, (_, i) => n ? min + (max - min) * i / n : min)
}

interface Candidate extends Pose { score: number }
function spots(model: RoomModel, item: PlannerItem): Candidate[] {
  if (item.locked) return [{ rect: item.rect, positionMm: item.positionMm, score: 0 }]
  if (item.positions) return item.positions.map(p => ({ ...p, score: 5 - distance(p.rect, item.rect) }))
  const { role, rect: r } = item
  const out: Candidate[] = []
  const { minX, minZ, maxX, maxZ } = model.box
  const mid = { ...r, x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }
  const wallOnly = ['kitchen_set', 'wardrobe', 'shelf', 'tv_unit'].includes(role)
  if (!wallOnly) out.push({ rect: r, score: 0.15 })
  for (const wall of model.walls) {
    const span = (wall.length - r.w) / 2 - 0.05
    if (span < 0 || role === 'rug') continue
    const center = ['bed', 'sofa', 'desk'].includes(role)
    const offset = r.d / 2 + 0.04
    for (const t of new Set([0, ...samples(-span, span, 0.22, 24)])) {
      const rect = { w: r.w, d: r.d, rotation: Math.atan2(wall.nx, wall.nz),
        x: wall.midX + wall.dirX * t + wall.nx * offset, z: wall.midZ + wall.dirZ * t + wall.nz * offset }
      const edge = Math.abs(t) / Math.max(span, 0.001)
      const daylight = role === 'desk' && model.openings.some(o => o.kind === 'window' && o.wallId === wall.id && t >= o.from - 0.5 && t <= o.to + 0.5)
      const score = role === 'dining_table' ? 0 : 4 + (center ? 1 - edge : edge) + (daylight ? 1.2 : 0)
      out.push({ rect, score })
    }
  }
  if (wallOnly) return out
  const angles = role === 'rug' || role === 'dining_table' ? 2 : 4
  for (let i = 0; i < angles; i++) {
    const w = (i % 2 ? r.d : r.w) / 2, d = (i % 2 ? r.w : r.d) / 2
    for (const x of samples(minX + w, maxX - w, 0.4, 9)) {
      for (const z of samples(minZ + d, maxZ - d, 0.4, 9)) {
        const rect = { w: r.w, d: r.d, x, z, rotation: i * Math.PI / 2 }
        out.push({ rect, score: role === 'rug' || role === 'dining_table' ? 4 - distance(mid, rect) : 0 })
      }
    }
  }
  return out
}

/** Generate positions in the local frame of the particular table/bed/sofa, including rotated walls. */
function related(item: PlannerItem, placed: Placement[]): Candidate[] {
  const out: Candidate[] = []
  const { rect: r, role } = item
  const put = (rect: Rect, score = 10) => out.push({ rect, score })
  for (const { rect: a, role: base } of placed) {
    if (role === 'rug' && ['bed', 'sofa', 'dining_table', 'coffee_table'].includes(base)) {
      put(relative(a, r, 0, base === 'sofa' ? a.d / 2 + r.d * 0.25 : 0), 8)
    }
    if (paired[role] !== base) continue
    if (role === 'coffee_table') put(relative(a, r, 0, (a.d + r.d) / 2 + 0.48))
    if (role === 'lamp' || role === 'nightstand') {
      for (const k of [-1, 1]) put(relative(a, r, k * ((a.w + r.w) / 2 + 0.06), (r.d - a.d) / 2))
    }
    if (role === 'dining_chair' || role === 'desk_chair') {
      const chair = (length: number, depth: number, turn: number) => {
        const pivot = { ...a, rotation: a.rotation + turn }
        const n = role === 'desk_chair' ? 1 : Math.max(1, Math.floor(length / (r.w + 0.1)))
        for (let i = 0; i < n; i++) put(relative(pivot, r, (i - (n - 1) / 2) * length / n, (depth + r.d) / 2 + 0.06, Math.PI))
      }
      chair(a.w, a.d, 0)
      if (role === 'dining_chair') {
        chair(a.w, a.d, Math.PI)
        for (const side of [-1, 1]) chair(a.d, a.w, side * Math.PI / 2)
      }
    }
  }
  return out
}

function extend(model: RoomModel, input: PlannerInput, state: State, item: PlannerItem, candidate: Candidate): State | null {
  const { rect: r, positionMm } = candidate
  const { id, role } = item
  const rug = role === 'rug'
  if (!model.inside(r) || blocksOpening(r, item.h > 1.1, model, { doors: true, windows: true }, item.h)) return null
  if (rug) {
    if (hit(r, input.solid) || state.placed.some(p => p.role === 'rug' ? overlaps(r, p.rect, 0)
      : p.role === 'machine' && (overlaps(r, p.rect, 0) || hit(r, access(p.role, p.rect))))) return null
  } else if (hit(r, state.solid) || hit(r, state.clear) ||
    input.overhead.some(o => item.h >= o.bottom && overlaps(r, o.rect, 0))) return null

  // A desk without its own chair still needs an approach. With a chair, reserve the
  // pull-out space behind the chair instead of blocking the chair's seat here.
  const needed = role === 'desk' && !input.items.some(i => i.role === 'desk_chair')
    ? [relative(r, { ...r, w: Math.min(r.w, 0.8), d: 0.75 }, 0, r.d / 2 + 0.375)]
    : access(role, r)
  const zones = needed.filter(a => model.inside(a) && !hit(a, state.solid))
  if (!zones.length && needed.length) return null
  const targets = role === 'sofa' ? [] : zones.map(a => [a.x, a.z] as Pt)
  let score = state.score + candidate.score - Math.min(1, distance(item.rect, r) / 5)
  if (role === 'bed' && zones.length === 2) score += 1.5
  if (role === 'tv_unit') {
    const sofa = state.placed.find(p => p.role === 'sofa')?.rect
    if (sofa) {
      const side = (r.x - sofa.x) * Math.cos(sofa.rotation) - (r.z - sofa.z) * Math.sin(sofa.rotation)
      score += -3 * Math.cos(r.rotation - sofa.rotation) - Math.abs(side)
    }
  }
  return {
    placed: [...state.placed, { id, rect: r, role, positionMm }], score,
    solid: rug ? state.solid : [...state.solid, r], clear: [...state.clear, ...zones], targets: [...state.targets, ...targets],
  }
}

// Swapping identical chairs or turning a rug through 180 degrees is not another layout.
function different(a: State, b: State, threshold: number) {
  return a.placed.some((p, i) => b.placed[i] !== p && !b.placed.some(q => p.role === q.role && Math.abs(p.rect.w - q.rect.w) < 0.01 &&
    Math.abs(p.rect.d - q.rect.d) < 0.01 && distance(p.rect, q.rect) < threshold &&
    (Math.abs(p.rect.w - p.rect.d) < 0.05 || Math.abs(Math.sin(p.rect.rotation - q.rect.rotation)) < 0.35)))
}
// Keep some candidates for each main wall or activity zone during search. Otherwise
// many equally good lamp/rug permutations crowd every other sofa location out of the beam.
function mainChange(a: State, b: State, index: number, minDistance: number) {
  const p = a.placed[index], q = b.placed[index]
  const turn = Math.abs(Math.sin(p.rect.rotation - q.rect.rotation))
  // A long dining table with its seats turned by 90 degrees makes a new use area.
  return distance(p.rect, q.rect) >= minDistance ||
    (p.role === 'dining_table' && Math.abs(p.rect.w - p.rect.d) >= 0.25 && turn > 0.7)
}

function shortlist(list: State[], max: number, threshold: number, main = -1) {
  const out: State[] = []
  list.sort((a, b) => b.score - a.score)
  if (main >= 0) {
    for (const state of list) {
      if (out.length >= Math.ceil(max / 3) || state.score < list[0].score - 3) break
      if (out.every(o => mainChange(state, o, main, 1.1) && different(state, o, threshold))) out.push(state)
    }
  }
  for (const state of list) {
    if (out.every(o => state !== o && different(state, o, threshold))) out.push(state)
    if (out.length === max) break
  }
  return out
}

export function planSpace(input: PlannerInput): PlannerResult {
  const model = roomModel(input.geometry)
  const { minX, maxX, minZ, maxZ } = model.box
  const width = maxX - minX, depth = maxZ - minZ
  if (model.walls.length < 3 || !(width > 0 && depth > 0 && width * depth <= 2500)) return { choices: [], issue: 'room' }
  if (!input.items.length) return { choices: [], issue: 'empty' }
  if (input.items.every(i => i.locked)) return { choices: [], issue: 'locked' }
  const doors = doorEntries(model)
  // A route includes its narrowest doorway, even when the room behind it is wide.
  const openingWidth = model.openings.reduce((w, o) => o.kind === 'door' ? Math.min(w, o.to - o.from) : w, Infinity)
  const widthsToCheck = [0.9, 0.8, 0.7, 0.6].filter(w => w <= openingWidth + 1e-6)
  if (!widthsToCheck.length) return { choices: [], issue: 'path' }
  const items = [...input.items].sort((a, b) =>
    Number(a.role === 'rug') - Number(b.role === 'rug') || Number(!!b.locked) - Number(!!a.locked) ||
    (order[a.role] ?? 11) - (order[b.role] ?? 11) || b.rect.w * b.rect.d - a.rect.w * a.rect.d)
  const main = items.findIndex(i => !i.locked && ['bed', 'sofa', 'dining_table', 'desk', 'kitchen_set', 'armchair'].includes(i.role))
  let beam: State[] = [{ solid: input.solid, placed: [], clear: [], targets: [], score: 0 }]
  const limit = items.length > 18 ? 12 : 32
  for (const [index, item] of items.entries()) {
    const { w, d } = item.rect
    if (item.h > input.ceiling) return { choices: [], issue: 'height', item: item.name, cm: Math.ceil((item.h - input.ceiling) * 100 - 1e-6) }
    if (![w, d, item.h].every(n => Number.isFinite(n) && n > 0)) return { choices: [], issue: 'fit', item: item.name }
    const candidates = spots(model, item)
    const next: State[] = []
    for (const state of beam) {
      const options = item.locked ? candidates : related(item, state.placed).concat(candidates)
      const children: State[] = []
      for (const c of options) {
        const child = extend(model, input, state, item, c)
        if (child) children.push(child)
      }
      next.push(...shortlist(children, beam.length === 1 ? limit : 6, 0.3, index === main ? main : -1))
    }
    beam = shortlist(next, limit, 0.3, index >= main ? main : -1)
    if (!beam.length) {
      const deficit = Math.max(0, Math.hypot(w, d) - Math.hypot(width, depth))
      return { choices: [], issue: 'fit', item: item.name, cm: Math.ceil(deficit * 100 - 1e-6) }
    }
  }
  const widths = new Map<State, number>()
  const valid = beam.filter(s => {
    const goals = [...doors, ...s.targets]
    // A coffee table can occupy the middle of a sofa's approach. Reach either end of the seat.
    const approaches = s.placed.filter(p => p.role === 'sofa').map(({ rect }) => {
      const end = Math.max(0, rect.w / 2 - 0.16)
      return [0, end, -end].map((x): Pt => {
        const p = relative(rect, rect, x, rect.d / 2 + 0.45)
        return [p.x, p.z]
      })
    })
    // In unfinished rooms with no doors connect all use points from one reachable starting point.
    const starts = goals.length ? [goals[0]] : approaches[0] ?? []
    const width = widthsToCheck.find(w => !starts.length ||
      starts.some(start => walkable(model, s.solid, [start], goals, w, approaches)))
    if (!width) return false
    widths.set(s, width)
    s.score += 10 * width
    return true
  })
  // Prefer a different main wall or seating zone over a different lamp or a small nudge.
  valid.sort((a, b) => b.score - a.score)
  const best: State[] = []
  for (const threshold of [1.1, 0.62, 0.3]) {
    for (const s of valid) {
      if (best.length >= 3) break
      if (!best.every(b => different(s, b, threshold))) continue
      // Prioritize cohesive groups. Keep less ideal but valid fits as a last choice in tight rooms.
      if (threshold > 0.3 && s.score < valid[0].score - 4) continue
      if (main >= 0 && threshold > 0.3 && !best.every(b => mainChange(s, b, main, threshold))) continue
      best.push(s)
    }
  }
  const choices = best.map(s => ({ placements: s.placed, width: widths.get(s)! }))
  return choices.length ? { choices } : { choices, issue: 'path' }
}
