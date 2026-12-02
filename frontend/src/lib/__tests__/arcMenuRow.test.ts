/**
 * The corner menu's `row` maths (#437). The owner's «A» of 2026-12-02 was about the room-type chip (at the foot, by the stage), not
 * these circles; and since 2026-12-02 the phone has no corner menu at all (owner: «Butunlay olib tashla»),
 * so nothing renders the row now — kept tested until it is taken out. Closed, its categories are 44 pt
 * circles at the right end of the bottom row; open, the arc is lifted above the row and the room-type
 * chip over it, so no ring lands on Redo, the chip or the stage pill, and nothing hangs off the edge.
 */
import { describe, expect, it } from 'vitest'
import {
  ARC_ITEM, ARC_ITEM_OUTER, ARC_RADIUS, ARC_RADIUS_OUTER, ARC_ROW_GAP, ARC_ROW_ITEM, ARC_ROW_LIFT,
  arcCapacity, arcOffsets, arcRowOffsets, arcRowWidth, arcSlots, type ArcPoint,
} from '../arcMenu'

/** The row's top (half a button above its centre), a gap, and the 44 pt chip above it. */
const CLEAR_ABOVE = -(ARC_ROW_ITEM / 2 + ARC_ROW_GAP + 44)
/** The row's rightmost circle is 12 pt in from the screen edge; keep 4 pt of that. */
const RIGHT_LIMIT = ARC_ROW_ITEM / 2 + 8

function ringPoints(radius: number, size: number): ArcPoint[] {
  const even = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => arcOffsets(n, radius))
  // At rest (a whole offset) the slots just past either end are fully faded and take no taps.
  const scrolling = arcSlots(40, arcCapacity(radius, size), 3, radius).filter((s) => s.opacity > 0)
  return [...even, ...scrolling]
}

describe('arc row', () => {
  it('lays the closed categories out leftwards from the anchor, 44 pt apart plus the gap', () => {
    expect(ARC_ROW_ITEM).toBeGreaterThanOrEqual(44)
    expect(arcRowOffsets(1)).toEqual([{ dx: 0, dy: 0 }])
    expect(arcRowOffsets(2)).toEqual([{ dx: -(ARC_ROW_ITEM + ARC_ROW_GAP), dy: 0 }, { dx: 0, dy: 0 }])
    expect(arcRowWidth(1)).toBe(ARC_ROW_ITEM)
    expect(arcRowWidth(2)).toBe(2 * ARC_ROW_ITEM + ARC_ROW_GAP)
    expect(arcRowWidth(0)).toBe(0)
  })

  it.each([
    ['categories', ARC_RADIUS, ARC_ITEM],
    ['items', ARC_RADIUS_OUTER, ARC_ITEM_OUTER],
  ])('keeps the open %s ring above the row and the chip, and on screen', (_name, radius, size) => {
    for (const p of ringPoints(radius, size)) {
      expect(p.dy - ARC_ROW_LIFT + size / 2).toBeLessThanOrEqual(CLEAR_ABOVE)
      expect(p.dx + size / 2).toBeLessThanOrEqual(RIGHT_LIMIT)
    }
  })
})
