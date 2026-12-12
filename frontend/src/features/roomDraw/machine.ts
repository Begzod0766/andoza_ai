/**
 * The room drawing's interaction state — a pure reducer, no React, no DOM.
 *
 * Phases:
 *   idle                 nothing drawn yet
 *   placing_first_point  the first corner is down, no wall yet
 *   drawing_wall         a finger is dragging out the next wall
 *   wall_completed       one or more walls, the outline still open
 *   closing_room         the wall being drawn is on the first corner — let go to close
 *   room_completed       the outline is closed; corners and lengths stay editable
 *
 * How it keeps a shaky finger from adding walls:
 *  - one press → at most one wall, committed only on release;
 *  - a release that ends closer to the anchor than the finger slop, or makes a
 *    wall under MIN_WALL_MM, adds nothing;
 *  - the wall end is snapped (axis lock, 5 cm step) on every move, so jitter
 *    while drawing changes nothing about the wall;
 *  - a second finger cancels the wall in progress (it's a pinch, not a wall).
 *
 * Undo/redo keep whole outline snapshots, taken only when something is
 * committed (a wall, closing, an edit, clearing), so one Undo = the latest
 * wall or edit, and Redo puts exactly that back.
 */
import {
  MIN_WALL_MM, dist, moveVertex, selfIntersects, setWallLength, wallsOf,
  type Outline, type Pt,
} from './geometry'
import { snapCorner, snapPoint, snapWallEnd, type Axis } from './dimensions'

export type Phase =
  | 'idle'
  | 'placing_first_point'
  | 'drawing_wall'
  | 'wall_completed'
  | 'closing_room'
  | 'room_completed'

/** Finger tolerances, already converted from screen px to mm at the current zoom. */
export interface Tolerance {
  /** Movement below this is a tap, not a drag. */
  slopMm: number
  /** Grab radius of a corner handle. */
  grabMm: number
  /** "On the first corner" radius. */
  closeMm: number
  /** Line-up radius (level/plumb with the first corner or a neighbour). */
  alignMm: number
  /** Length step (5 cm, or 10 cm when zoomed far out). */
  stepMm?: number
  /** Hysteresis: a snapped end only moves to the next step once the finger is
   *  this far past the rounding boundary, so tremor at a boundary can't flicker it. */
  holdMm?: number
}

export interface Draft {
  /** Snapped end of the wall being drawn (the anchor is the last corner). */
  end: Pt
  axis: Axis
  closing: boolean
}

type Gesture =
  | { kind: 'draw'; downAt: Pt; moved: boolean; placedFirst: boolean }
  | { kind: 'vertex'; index: number; origin: Outline; moved: boolean; blocked: boolean }

export type DrawEvent = 'wall' | 'close' | 'axis' | 'reject' | 'edit'

export interface DrawState {
  phase: Phase
  outline: Outline
  past: Outline[]
  future: Outline[]
  draft: Draft | null
  gesture: Gesture | null
  /** Index of the wall committed last (for the completion animation), or null. */
  lastWall: number | null
  /** Side-effect feed for haptics/animation: bump `seq`, read `events`. */
  seq: number
  events: DrawEvent[]
}

export type DrawAction =
  | { type: 'down'; p: Pt; tol: Tolerance }
  | { type: 'move'; p: Pt; tol: Tolerance }
  | { type: 'up'; p: Pt; tol: Tolerance }
  /** Pointer lost, or a second finger arrived (pinch): drop the gesture. */
  | { type: 'cancel' }
  /** Mouse left the canvas: hide the hover preview. */
  | { type: 'leave' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'clear' }
  | { type: 'close' }
  | { type: 'setLength'; index: number; mm: number }

const EMPTY: Outline = { vertices: [], closed: false }

export const initialDrawState: DrawState = {
  phase: 'idle', outline: EMPTY, past: [], future: [], draft: null, gesture: null,
  lastWall: null, seq: 0, events: [],
}

export function phaseOf(outline: Outline): Phase {
  if (outline.vertices.length === 0) return 'idle'
  if (outline.closed) return 'room_completed'
  if (outline.vertices.length === 1) return 'placing_first_point'
  return 'wall_completed'
}

const HISTORY_CAP = 100

function emit(s: DrawState, ...events: DrawEvent[]): DrawState {
  return events.length ? { ...s, seq: s.seq + 1, events } : s
}

/** Commit a new outline: the current one goes on the undo stack, redo is dropped. */
function commit(s: DrawState, before: Outline, outline: Outline): DrawState {
  const past = [...s.past, before].slice(-HISTORY_CAP)
  return { ...s, outline, past, future: [], phase: phaseOf(outline), draft: null, gesture: null }
}

function anchorOf(o: Outline): Pt | null {
  return o.closed || o.vertices.length === 0 ? null : o.vertices[o.vertices.length - 1]
}

function draftFor(o: Outline, p: Pt, tol: Tolerance, prev?: Draft | null): Draft {
  const anchor = anchorOf(o)!
  const canClose = o.vertices.length >= 3
  const { point, axis, closing } = snapWallEnd(anchor, p, {
    closeTarget: canClose ? o.vertices[0] : null,
    closeMm: tol.closeMm,
    alignMm: tol.alignMm,
    stepMm: tol.stepMm,
  })
  // Hold the previous end while the finger trembles around it: it only moves
  // once the finger is clearly (half a step + holdMm) away from it.
  if (prev && !closing && !prev.closing && prev.axis === axis && (point.x !== prev.end.x || point.z !== prev.end.z)) {
    const band = (tol.stepMm ?? 50) / 2 + (tol.holdMm ?? 0)
    const off = axis === 'h' ? Math.abs(p.x - prev.end.x) : axis === 'v' ? Math.abs(p.z - prev.end.z) : dist(p, prev.end)
    const sameLine = axis === 'h' ? prev.end.z === point.z : axis === 'v' ? prev.end.x === point.x : false
    if (sameLine && off <= band) return prev
  }
  return { end: point, axis, closing }
}

/** True when adding the wall anchor → end keeps the outline simple. */
function wallFits(o: Outline, end: Pt, closing: boolean): boolean {
  const anchor = anchorOf(o)!
  if (dist(anchor, end) < MIN_WALL_MM) return false
  const next: Outline = closing ? { vertices: o.vertices, closed: true } : { vertices: [...o.vertices, end], closed: false }
  return !selfIntersects(next)
}

export function drawReducer(s: DrawState, a: DrawAction): DrawState {
  switch (a.type) {
    case 'down': {
      const o = s.outline
      if (o.closed) {
        // Completed room: a press on a corner picks it up to move it.
        let best = -1, bestD = a.tol.grabMm
        o.vertices.forEach((v, i) => {
          const d = dist(v, a.p)
          if (d <= bestD) { bestD = d; best = i }
        })
        if (best < 0) return s
        return { ...s, gesture: { kind: 'vertex', index: best, origin: o, moved: false, blocked: false }, draft: null, events: [] }
      }
      if (o.vertices.length === 0) {
        // First touch puts the first corner down; dragging from here draws the first wall.
        const first = snapPoint(a.p, a.tol.stepMm)
        const outline = { vertices: [first], closed: false }
        return {
          ...s, outline, phase: 'placing_first_point', draft: { end: first, axis: null, closing: false },
          gesture: { kind: 'draw', downAt: a.p, moved: false, placedFirst: true }, events: [],
        }
      }
      const draft = draftFor(o, a.p, a.tol)
      return {
        ...s,
        gesture: { kind: 'draw', downAt: a.p, moved: false, placedFirst: false },
        draft,
        phase: draft.closing ? 'closing_room' : 'drawing_wall',
        events: [],
      }
    }

    case 'move': {
      const g = s.gesture
      if (g?.kind === 'vertex') {
        const o = g.origin
        const n = o.vertices.length
        const target = snapCorner(a.p, [o.vertices[(g.index - 1 + n) % n], o.vertices[(g.index + 1) % n]], a.tol.alignMm, a.tol.stepMm)
        const moved = g.moved || dist(a.p, o.vertices[g.index]) > a.tol.slopMm
        if (!moved) return s
        const next = moveVertex(o, g.index, target)
        if (!next) {
          // Would cross itself or squash a wall: stay at the last good spot
          // (and buzz once, on the way into the blocked zone).
          const kept: DrawState = { ...s, gesture: { ...g, moved, blocked: true } }
          return g.blocked ? kept : emit(kept, 'reject')
        }
        return { ...s, outline: next, gesture: { ...g, moved, blocked: false } }
      }
      if (g?.kind === 'draw') {
        const moved = g.moved || dist(a.p, g.downAt) > a.tol.slopMm
        if (!moved) return s
        const draft = draftFor(s.outline, a.p, a.tol, s.draft)
        const snappedNow = draft.axis !== null && draft.axis !== s.draft?.axis
        const closingNow = draft.closing && !s.draft?.closing
        const next: DrawState = {
          ...s, draft, gesture: { ...g, moved },
          phase: draft.closing ? 'closing_room' : 'drawing_wall',
        }
        return emit(next, ...(closingNow ? ['close' as const] : snappedNow ? ['axis' as const] : []))
      }
      // No button down: a mouse hovering shows where the next wall would go.
      if (!s.outline.closed && s.outline.vertices.length > 0) {
        return { ...s, draft: draftFor(s.outline, a.p, a.tol) }
      }
      return s
    }

    case 'up': {
      const g = s.gesture
      if (g?.kind === 'vertex') {
        if (s.outline === g.origin) return { ...s, gesture: null }
        return emit(commit(s, g.origin, s.outline), 'edit')
      }
      if (g?.kind !== 'draw') return s
      const o = s.outline
      // After a drag, the wall is what the live measurement last showed — a
      // finger rolling off the glass on release doesn't nudge it a step.
      // A tap (no drag) ends the wall where the finger went DOWN: the release
      // point of a tap wanders as the fingertip rolls off.
      const point = g.moved ? a.p : g.downAt
      const draft = g.moved ? (s.draft ?? draftFor(o, point, a.tol)) : g.placedFirst ? null : draftFor(o, point, a.tol)
      const anchor = anchorOf(o)!
      // A tap/release that barely left the anchor is not a wall.
      const tooSmall = !draft || dist(point, anchor) <= a.tol.slopMm || dist(draft.end, anchor) < MIN_WALL_MM
      if (tooSmall) {
        return { ...s, draft: null, gesture: null, phase: phaseOf(o) }
      }
      if (!wallFits(o, draft.end, draft.closing)) {
        return emit({ ...s, draft: null, gesture: null, phase: phaseOf(o) }, 'reject')
      }
      // The very first wall's "before" is the empty canvas, so one Undo takes
      // the wall AND its starting corner — not leave a lone dot behind.
      const before: Outline = o.vertices.length === 1 ? EMPTY : o
      if (draft.closing) {
        const closed = { vertices: o.vertices, closed: true }
        return emit({ ...commit(s, before, closed), lastWall: o.vertices.length - 1 }, 'close')
      }
      const next = { vertices: [...o.vertices, draft.end], closed: false }
      return emit({ ...commit(s, before, next), lastWall: next.vertices.length - 2 }, 'wall')
    }

    case 'cancel': {
      const g = s.gesture
      if (!g) return s.draft ? { ...s, draft: null } : s
      if (g.kind === 'vertex') return { ...s, outline: g.origin, gesture: null }
      const outline = g.placedFirst ? EMPTY : s.outline
      return { ...s, outline, gesture: null, draft: null, phase: phaseOf(outline) }
    }

    case 'leave':
      return s.gesture ? s : { ...s, draft: null }

    case 'undo': {
      if (s.gesture) return s
      if (s.past.length === 0) {
        // Only a lone first corner (no wall yet): Undo lifts it.
        if (s.outline.vertices.length === 1) return { ...s, outline: EMPTY, phase: 'idle', draft: null }
        return s
      }
      const outline = s.past[s.past.length - 1]
      return {
        ...s, outline, past: s.past.slice(0, -1), future: [...s.future, s.outline],
        phase: phaseOf(outline), draft: null, lastWall: null,
      }
    }

    case 'redo': {
      if (s.gesture || s.future.length === 0) return s
      const outline = s.future[s.future.length - 1]
      return {
        ...s, outline, future: s.future.slice(0, -1), past: [...s.past, s.outline],
        phase: phaseOf(outline), draft: null, lastWall: null,
      }
    }

    case 'clear': {
      if (s.outline.vertices.length === 0) return s
      return { ...commit(s, s.outline, EMPTY), lastWall: null }
    }

    case 'close': {
      const o = s.outline
      if (o.closed || o.vertices.length < 3 || s.gesture) return s
      if (!wallFits(o, o.vertices[0], true)) return emit(s, 'reject')
      return emit({ ...commit(s, o, { vertices: o.vertices, closed: true }), lastWall: o.vertices.length - 1 }, 'close')
    }

    case 'setLength': {
      if (s.gesture) return s
      const next = setWallLength(s.outline, a.index, a.mm)
      if (!next) return emit(s, 'reject')
      return emit({ ...commit(s, s.outline, next), lastWall: a.index }, 'edit')
    }
  }
}

/** Walls of the current outline (derived; see geometry.wallsOf). */
export const wallsOfState = (s: DrawState) => wallsOf(s.outline)
