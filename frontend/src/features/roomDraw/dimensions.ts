/**
 * Dimension maths for the room drawing: how a raw finger position becomes a
 * clean wall end (axis lock, length step, closing on the first corner), how a
 * length reads, and where the length labels go so they never sit on top of
 * each other.
 *
 * Snapping works in millimetres. Tolerances that are really about the finger
 * (how close is "on the first corner") arrive already converted from screen
 * pixels by the caller, so zooming changes how forgiving the snap feels, never
 * what length a wall gets.
 */
import { dist, type Pt } from './geometry'

/** Wall lengths land on whole 5 cm (the step the mobile app used) — or 10 cm
 *  when zoomed so far out that 5 cm is under a few pixels a finger can't hit. */
export const LENGTH_STEP_MM = 50
export const COARSE_STEP_MM = 100
/** A wall within this many degrees of horizontal/vertical is made exactly straight. */
export const AXIS_SNAP_DEG = 10

export type Axis = 'h' | 'v' | null

export interface SnapContext {
  /** The first corner, when closing on it is allowed (≥ 3 corners). */
  closeTarget: Pt | null
  /** "On the first corner" radius, mm. */
  closeMm: number
  /** Line-up-with-the-first-corner radius, mm. */
  alignMm: number
  /** Length step, mm (default LENGTH_STEP_MM). */
  stepMm?: number
}

export interface SnappedEnd {
  point: Pt
  axis: Axis
  closing: boolean
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step

/** Snaps a lone point (the first corner) to the 5 cm grid. */
export function snapPoint(p: Pt, step = LENGTH_STEP_MM): Pt {
  return { x: roundTo(p.x, step), z: roundTo(p.z, step) }
}

/**
 * The end of the wall being drawn from `anchor` toward the finger at `raw`.
 *
 *  1. On the first corner (within `closeMm`) → exactly the first corner: the room closes.
 *  2. Near horizontal / vertical → locked to that axis, length on the 5 cm step,
 *     and pulled level with the first corner when it is nearly level with it,
 *     so the last walls of a rectangle meet square.
 *  3. Otherwise the direction is kept and only the length steps.
 */
export function snapWallEnd(anchor: Pt, raw: Pt, ctx: SnapContext): SnappedEnd {
  const { closeTarget } = ctx
  const step = ctx.stepMm ?? LENGTH_STEP_MM
  const roundStep = (v: number) => roundTo(v, step)
  if (closeTarget && dist(raw, closeTarget) <= ctx.closeMm) {
    return { point: { ...closeTarget }, axis: null, closing: true }
  }
  const dx = raw.x - anchor.x
  const dz = raw.z - anchor.z
  const len = Math.hypot(dx, dz)
  if (len < 1) return { point: { ...anchor }, axis: null, closing: false }
  const deg = (Math.atan2(Math.abs(dz), Math.abs(dx)) * 180) / Math.PI // 0 = horizontal, 90 = vertical

  let point: Pt
  let axis: Axis = null
  if (deg <= AXIS_SNAP_DEG) {
    axis = 'h'
    let x = anchor.x + roundStep(dx)
    if (closeTarget && Math.abs(raw.x - closeTarget.x) <= ctx.alignMm) x = closeTarget.x
    point = { x, z: anchor.z }
  } else if (deg >= 90 - AXIS_SNAP_DEG) {
    axis = 'v'
    let z = anchor.z + roundStep(dz)
    if (closeTarget && Math.abs(raw.z - closeTarget.z) <= ctx.alignMm) z = closeTarget.z
    point = { x: anchor.x, z }
  } else {
    const L = roundStep(len)
    point = { x: anchor.x + (dx / len) * L, z: anchor.z + (dz / len) * L }
  }
  // An axis-locked end that lands on the first corner closes the room too.
  if (closeTarget && dist(point, closeTarget) < 0.5) return { point: { ...closeTarget }, axis, closing: true }
  return { point, axis, closing: false }
}

/**
 * Snap for dragging an existing corner: 5 cm grid, and lined up with either
 * neighbour when it is within `alignMm` of being level/plumb with it.
 */
export function snapCorner(raw: Pt, neighbours: Pt[], alignMm: number, step = LENGTH_STEP_MM): Pt {
  let { x, z } = snapPoint(raw, step)
  for (const n of neighbours) {
    if (Math.abs(raw.x - n.x) <= alignMm) x = n.x
    if (Math.abs(raw.z - n.z) <= alignMm) z = n.z
  }
  return { x, z }
}

/** «4.00 m» — always two decimals, the precision a builder reads off a tape. */
export function formatLength(mm: number): string {
  return `${(Math.round(mm / 10) / 100).toFixed(2)} m`
}

/** «20.0» (m²) — one decimal, like the rest of the app's areas. */
export function formatArea(mm2: number): string {
  return (mm2 / 1_000_000).toFixed(1)
}

/**
 * Parses a typed length in metres («4», «4.00», «4,5», «4.5 m») into mm.
 * Null for anything that isn't a plain positive number.
 */
export function parseLengthInput(text: string): number | null {
  const cleaned = text.trim().replace(',', '.').replace(/\s*m$/i, '')
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(cleaned)) return null
  const m = Number(cleaned)
  if (!isFinite(m) || m <= 0) return null
  return Math.round(m * 1000)
}

// ─── Label layout (screen px) ────────────────────────────────────────────────

export interface Rect { x: number; y: number; w: number; h: number }

export interface LabelRequest {
  id: string
  /** Anchor point (wall midpoint), px. */
  cx: number
  cy: number
  w: number
  h: number
  /** Unit normal to push the label off the wall, px space (any side). */
  nx: number
  ny: number
  /** Unit direction along the wall, for sliding the label. */
  ux: number
  uy: number
}

export interface PlacedLabel extends Rect { id: string }

const overlaps = (a: Rect, b: Rect, pad = 3) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad

const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

/**
 * Places each label near its wall without covering another label or a
 * blocker (the corner handles). Tries the preferred side first, then the
 * other side, then further out and slid along the wall; if every spot
 * collides, takes the one with the least overlap. Greedy, in request order —
 * good enough for the handful of walls a room has.
 */
export function layoutLabels(requests: LabelRequest[], blockers: Rect[] = []): PlacedLabel[] {
  const placed: PlacedLabel[] = []
  for (const r of requests) {
    const off = r.h / 2 + 8
    const candidates: [number, number][] = []
    for (const d of [off, -off, off * 2.2, -off * 2.2]) {
      for (const s of [0, r.w * 0.6, -r.w * 0.6]) candidates.push([d, s])
    }
    let best: PlacedLabel | null = null
    let bestCost = Infinity
    for (const [d, s] of candidates) {
      const cx = r.cx + r.nx * d + r.ux * s
      const cy = r.cy + r.ny * d + r.uy * s
      const rect: PlacedLabel = { id: r.id, x: cx - r.w / 2, y: cy - r.h / 2, w: r.w, h: r.h }
      const others = [...placed, ...blockers]
      if (!others.some((o) => overlaps(rect, o))) { best = rect; bestCost = 0; break }
      const cost = others.reduce((sum, o) => sum + overlapArea(rect, o), 0) + 1
      if (cost < bestCost) { bestCost = cost; best = rect }
    }
    placed.push(best!)
  }
  return placed
}

export { overlaps as rectsOverlap }
