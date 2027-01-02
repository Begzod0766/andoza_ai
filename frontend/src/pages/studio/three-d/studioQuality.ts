import type { Room } from '@/lib/api'
import type { PlacedRoom } from '@/lib/borrowedOpenings'
import { isHidden, type OwnedFields } from '@/lib/ownedItems'
import { isRoomVisible } from '@/lib/roomFocus'
import { siblingLodTier } from '@/lib/siblingRoomView'
import { shownFurniture } from '@/lib/shownFurniture'
import { surfaceBudget } from '@/lib/studioDisplay'

// A single slow sample can recover. After sustained pressure, keep the
// fallback for this Studio mount: its faster FPS cannot prove that the
// expensive composer would run smoothly if we enabled it again.
export function nextQualityLevel(level: number, event: "incline" | "decline") {
  if (level >= 2) return 2
  return event === "decline" ? level + 1 : 0
}

// These hints are optional and intentionally coarse. A missing value, e.g.
// deviceMemory on Safari, is not evidence of a slow device.
export function constrainedHardware({ deviceMemory, hardwareConcurrency }: {
  deviceMemory?: number; hardwareConcurrency?: number
}) {
  return [deviceMemory, hardwareConcurrency].some(n => n != null && n > 0 && n <= 4)
}

export function visiblePieces(furniture: readonly OwnedFields[]) {
  let count = 0
  for (const piece of furniture) if (piece && !isHidden(piece)) count++
  return count
}

// Reuse the layout already computed for the shared openings. Only full
// siblings mount their saved furniture. Give each extra shell a small
// allowance too, so a flat with many empty rooms still gets a cheaper pass.
export function siblingLoad(
  rooms: readonly Pick<Room, 'id' | 'state'>[] | undefined,
  placed: readonly Pick<PlacedRoom, 'id' | 'offsetXM' | 'offsetZM'>[],
  focusedRoomId: string | null,
  /** The made pieces with nothing to show now: they cost nothing. */
  emptyMade: string[] = [],
) {
  if (!rooms || !placed.length) return 0
  const states = new Map(rooms.map(room => [room.id, room.state]))
  let load = 0
  for (const { id, offsetXM, offsetZM } of placed) {
    if (!isRoomVisible(focusedRoomId, id)) continue
    const tier = siblingLodTier(Math.hypot(offsetXM, offsetZM), rooms.length - 1)
    if (tier === 'hidden') continue
    if (tier === 'block') { load++; continue }
    const state = states.get(id)
    if (focusedRoomId === null) load += 3
    if (Array.isArray(state?.furniture)) load += visiblePieces(shownFurniture({ furniture: state.furniture, emptyMade }))
    if (Array.isArray(state?.lights)) load += state.lights.length
  }
  return load
}

// Recovering a GL context must also drop the contact pass. Use the same
// threshold for surface detail, contact shadows and the optional composer.
export function studioBudget(touch: boolean, pieces: number, level: number, lowPower = false, retry = 0) {
  const tier = surfaceBudget(touch, pieces, level, retry, lowPower)
  const light = tier === 'limited' || (touch && tier !== 'full')
  const dpr: number | [number, number] = level || retry ? 1 : [1, light ? 1.5 : 2]
  return { dpr, contact: !light, tier }
}

// A 2x tablet can allocate over five million pixels per buffer. Quantize
// down to eighths so small changes of browser chrome don't churn targets.
export function restingDpr(dpr: number | [number, number], area: number): number | [number, number] {
  if (typeof dpr === 'number' || !Number.isFinite(area) || area <= 0) return dpr
  const cap = Math.max(dpr[0], Math.floor(8 * Math.sqrt(2_000_000 / area)) / 8)
  return cap < dpr[1] ? [dpr[0], cap] : dpr
}

// Touch gestures only. Limit both the scale and total pixels rasterized:
// the same DPR costs substantially more on a tablet than on a small phone.
// A previous FPS decline already asked for 1x. It can still benefit from a
// modest transient reduction, but never go below 0.8x for legible details.
export function movingDpr(dpr: number | [number, number], native: number, area: number) {
  const rest = typeof dpr === 'number' ? dpr : Math.min(dpr[1], Math.max(dpr[0], native))
  if (area <= 0 || !Number.isFinite(area)) return rest
  if (typeof dpr === 'number') return Math.min(rest, Math.max(0.8, rest * 0.7))
  return Math.min(rest, Math.max(1, Math.min(rest * 0.7, Math.sqrt(700_000 / area))))
}
