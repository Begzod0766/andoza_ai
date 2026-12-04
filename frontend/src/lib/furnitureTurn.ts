/**
 * The «Burish» button on a selected model's card (phone QA 2026-12-03 K9): a model turned only with a
 * two-finger twist, which nobody found and which zoomed the camera too. A tap turns it a quarter turn
 * clockwise seen from above, by the twist's own rule: only into room the piece can occupy, shifted off a
 * wall it would turn into, leaving out what it already overlaps (a table on a rug).
 */
import { obstaclesClearOf, resolveFurnitureRotation, type Obstacle } from './furnitureCollision'
import { halfExtentsToBounds, type PlanPoint, type RoomBounds } from './furnitureBounds'

/** A quarter turn, clockwise seen from above: a negative turn about +y, as the twist's. */
export const TURN_STEP = Math.PI / 2

export function turnFurnitureBy(args: {
  at: PlanPoint
  /** The piece's own half-extents, mm, unrotated. */
  half: { w: number; d: number }
  rotation: number
  room: RoomBounds
  others: readonly Obstacle[]
  step?: number
}): { at: PlanPoint; rotation: number } | null {
  const { at, half, rotation, room, others, step = TURN_STEP } = args
  const box = (r: number) => ({ ...halfExtentsToBounds(half.w, half.d), rotation: r })
  const want = rotation - step
  return resolveFurnitureRotation(at, box(want), want, room, obstaclesClearOf(at, box(rotation), others))
}
