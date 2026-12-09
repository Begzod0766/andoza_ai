/**
 * While a window or door is dragged, the wall's hole goes with it (phone, prod, 2026-12-09).
 *
 * The frame, glass and leaf follow the finger through `liveOpeningDrag`, but the wall used to keep
 * its hole at the committed spot until pointerup — and cover that spot with a patch. At the new
 * spot the wall was solid, and the opening, set back in its niche, sat BEHIND the wall face:
 * mid-drag the window or door vanished, only the pink distance lines were left on a blank wall.
 * Now the wall is cut where the opening is being dragged to, from the very numbers pointerup
 * will commit.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import type { WallElement } from '@/store/roomStore'

const frames: Array<() => void> = []
vi.mock('@react-three/fiber', () => ({
  useFrame: (cb: () => void) => { frames.push(cb) },
  useThree: () => ({ invalidate: () => {} }),
}))

import { Wall } from '../WallComponents'
import { liveOpeningDrag } from '@/lib/liveOpeningDrag'

const win: WallElement = { id: 'w1', type: 'deraza', width: 1200, height: 1400, sill_height: 900, position: 500, positionAuto: false }
const door: WallElement = { id: 'd1', type: 'eshik', width: 900, height: 2100, sill_height: 0, position: 500, positionAuto: false }

/** The wall's drawn pieces: [x, y, height] of each mesh, metres. */
function pieces(container: HTMLElement): Array<[number, number]> {
  return [...container.querySelectorAll('mesh')]
    .map((m) => m.getAttribute('position'))
    .filter((p): p is string => !!p)
    .map((p) => { const [x, y] = p.split(',').map(Number); return [x, y] as [number, number] })
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

function mount(el: WallElement) {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  frames.length = 0
  const view = render(
    <Wall wallId="A" length={4} height={2.7} thickness={0.2} covering={{ kind: 'paint', color: '#ffffff' }}
      elements={[el]} axis="X" cx={0} cz={-1.5} />,
  )
  const tick = () => act(() => { frames.forEach((f) => f()) })
  return { view, tick }
}

afterEach(() => { liveOpeningDrag.current = null; vi.restoreAllMocks() })

describe('a dragged opening takes its hole along', () => {
  it('window: the piece over it moves with it, and the old spot is wall again', () => {
    const { view, tick } = mount(win)
    // At rest: the strip over the window (y 2.3–2.7, centre 2.5) is centred on the window, x −0.9.
    expect(pieces(view.container).some(([x, y]) => near(x, -0.9) && near(y, 2.5))).toBe(true)

    liveOpeningDrag.current = { wallId: 'A', elId: 'w1', position: 2500, sill_height: 600 }
    tick()
    const p = pieces(view.container)
    // Centre now (2500 + 600 − 2000) mm = 1.1 m; its top at 2.0 m, so the strip over it is 2.0–2.7.
    expect(p.some(([x, y]) => near(x, 1.1) && near(y, 2.35))).toBe(true)
    // The sill piece under it, 0–0.6 m.
    expect(p.some(([x, y]) => near(x, 1.1) && near(y, 0.3))).toBe(true)
    // Nothing is cut at the old spot any more.
    expect(p.some(([x, y]) => near(x, -0.9) && near(y, 2.5))).toBe(false)
  })

  it('door: the hole follows along the wall', () => {
    const { view, tick } = mount(door)
    liveOpeningDrag.current = { wallId: 'A', elId: 'd1', position: 2800, sill_height: 0 }
    tick()
    // Centre (2800 + 450 − 2000) mm = 1.25 m; the strip over a 2.1 m door is 2.1–2.7, centre 2.4.
    expect(pieces(view.container).some(([x, y]) => near(x, 1.25) && near(y, 2.4))).toBe(true)
  })

  it('a drag on another wall leaves this one alone', () => {
    const { view, tick } = mount(win)
    const before = pieces(view.container)
    liveOpeningDrag.current = { wallId: 'B', elId: 'w1', position: 2500, sill_height: 600 }
    tick()
    expect(pieces(view.container)).toEqual(before)
  })

  it('back to the committed spot once the drag ends', () => {
    const { view, tick } = mount(win)
    liveOpeningDrag.current = { wallId: 'A', elId: 'w1', position: 2500, sill_height: 600 }
    tick()
    liveOpeningDrag.current = null
    tick()
    expect(pieces(view.container).some(([x, y]) => near(x, -0.9) && near(y, 2.5))).toBe(true)
  })
})
