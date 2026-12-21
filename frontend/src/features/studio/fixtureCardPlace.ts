/**
 * Where a towel rail's or machine's card goes on the screen (phone QA 2026-12-21 F2).
 *
 * The card floated centred a fixed 22 cm over the piece, so from a few metres away, where 22 cm is a
 * few pixels, it sat right over the rail it was about: «Suvli / Elektr» and the size covered the very
 * ladder being sized. Now the card is placed from the piece's box on the screen: over it, else under
 * it, else beside it (right, then left), the first side where the whole card fits in the view, a gap
 * clear of the piece. Where none does (a piece filling the screen) it goes over, kept inside the view.
 */
import type { Box } from './viewportClamp'

export type CardSide = 'above' | 'below' | 'right' | 'left'

export interface CardPlace {
  /** The card's top-left corner, screen px. */
  left: number
  top: number
  side: CardSide
}

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)))

export function fixtureCardPlace({ piece, card, view, gap = 12, margin = 8 }: {
  /** The piece's box on the screen. */
  piece: Box
  /** The card's size, px. */
  card: { w: number; h: number }
  /** What of the screen the card may use: the 3D view less the bars over it. */
  view: Box
  /** Kept between the card and the piece, px. */
  gap?: number
  /** Kept between the card and the view's edge, px. */
  margin?: number
}): CardPlace {
  const lo = { x: view.left + margin, y: view.top + margin }
  const hi = { x: view.right - margin - card.w, y: view.bottom - margin - card.h }
  const cx = clamp((piece.left + piece.right) / 2 - card.w / 2, lo.x, hi.x)
  const cy = clamp((piece.top + piece.bottom) / 2 - card.h / 2, lo.y, hi.y)
  const tries: CardPlace[] = [
    { side: 'above', left: cx, top: piece.top - gap - card.h },
    { side: 'below', left: cx, top: piece.bottom + gap },
    { side: 'right', left: piece.right + gap, top: cy },
    { side: 'left', left: piece.left - gap - card.w, top: cy },
  ]
  const fits = (p: CardPlace) => p.left >= lo.x - 0.5 && p.left <= hi.x + 0.5 && p.top >= lo.y - 0.5 && p.top <= hi.y + 0.5
  const found = tries.find(fits)
  if (found) return found
  return { side: 'above', left: cx, top: clamp(piece.top - gap - card.h, lo.y, hi.y) }
}
