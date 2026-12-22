/**
 * The wall menu's one job is to act when a button is tapped.
 *
 * It stopped doing that: the backdrop dismisses on pointerUP, and the buttons
 * only swallowed pointerDOWN — so a tap bubbled up, closed the menu, and the
 * click never landed. Every button looked dead, including the one that opens
 * the device list. A tap is pointerdown → pointerup → click, so a test that
 * only fires `click` would have sailed past it; these fire the whole sequence.
 */
import * as React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import SurfaceRadialMenu, { RadialIcons, type RadialItem } from './SurfaceRadialMenu'
import { useLastChoiceStore } from '@/store/lastChoiceStore'

/** A button's name as written: an uz name too long for a line also shows a copy with soft hyphens
 *  (ArcLabelText), hidden from screen readers. */
const nameOf = (b: Element) => (b.querySelector('.sr-only') ?? b).textContent!.trim()

// The ring now opens turned to whatever was last picked in it, and that memory
// outlives a render — so every test has to start from a ring that has never
// been used, or one test's picks would quietly move another's buttons.
beforeEach(() => {
  useLastChoiceStore.setState({ choices: {} })
})

/**
 * jsdom has no PointerEvent, so a MouseEvent carrying the pointer fields does
 * the job — React dispatches on the event's type name, which is what matters.
 */
function pointer(type: string, buttons: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons })
  Object.assign(e, { pointerId: 1, pointerType: 'touch', isPrimary: true })
  return e
}

/**
 * What a finger actually sends, in order. Wrapped in `act` so React has
 * flushed the state it set before the assertions look at the DOM.
 */
function tap(el: Element) {
  act(() => {
    el.dispatchEvent(pointer('pointerdown', 1))
    el.dispatchEvent(pointer('pointerup', 0))
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

const DEVICES = [
  'Elektr qutisi', 'Bitta kalit', 'Ikkita kalit',
  'Bitta rozetka', 'Ikkita rozetka', 'TV + Ethernet + Ant.', 'Konditsioner',
]

function buildItems(onPaint: () => void, onDevice: (l: string) => void): RadialItem[] {
  return [
    { key: 'paint', label: 'Rang', icon: RadialIcons.paint, onSelect: onPaint },
    { key: 'window', label: 'Oyna', icon: RadialIcons.window, onSelect: () => {} },
    { key: 'door', label: 'Eshik', icon: RadialIcons.door, onSelect: () => {} },
    {
      key: 'elektr', label: 'Elektr', icon: RadialIcons.socket, childLabel: 'Elektr',
      onSelect: () => {},
      children: DEVICES.map((l, i) => ({
        key: `d${i}`, label: l, icon: RadialIcons.socket, onSelect: () => onDevice(l),
      })),
    },
  ]
}

function mount() {
  const onPaint = vi.fn()
  const onDevice = vi.fn()
  const onClose = vi.fn()
  render(
    <SurfaceRadialMenu
      x={240} y={470} surface="wall"
      items={buildItems(onPaint, onDevice)}
      onClose={onClose}
    />,
  )
  return { onPaint, onDevice, onClose }
}

describe('tapping a wall-menu button', () => {
  it('runs the item, rather than only dismissing', () => {
    // The bug this file was written for: the tap bubbled to the backdrop,
    // which closed the menu before the click could land.
    const { onPaint, onClose } = mount()
    tap(screen.getByText('Rang').closest('button')!)
    expect(onPaint).toHaveBeenCalledTimes(1)
    // ...and the ring stays up, so the next colour is one tap away.
    expect(onClose).not.toHaveBeenCalled()
  })

  it('opens the device list without dismissing the menu', () => {
    const { onClose } = mount()
    tap(screen.getByText('Elektr').closest('button')!)
    expect(onClose).not.toHaveBeenCalled()
    // The submenu is showing: a device the top level never had.
    expect(screen.getByText('Ikkita kalit')).toBeTruthy()
  })

  it('places a device picked from the list, and stays up for the next one', () => {
    // Choosing a finish means trying a few: the ring that shut on every pick
    // had to be reopened each time.
    const { onDevice, onClose } = mount()
    tap(screen.getByText('Elektr').closest('button')!)
    tap(screen.getByText('Ikkita kalit').closest('button')!)
    expect(onDevice).toHaveBeenCalledWith('Ikkita kalit')
    expect(onClose).not.toHaveBeenCalled()
    tap(screen.getByText('Bitta rozetka').closest('button')!)
    expect(onDevice).toHaveBeenCalledWith('Bitta rozetka')
  })

  it('dismisses for an item that hands over to a panel', () => {
    const onClose = vi.fn()
    const onPanel = vi.fn()
    act(() => {
      render(
        <SurfaceRadialMenu
          x={100} y={200} surface="wall" onClose={onClose}
          items={[{
            key: 'panel', label: 'Panel', icon: RadialIcons.add,
            closesMenu: true, onSelect: onPanel,
          }]}
        />,
      )
    })
    tap(screen.getByText('Panel').closest('button')!)
    expect(onPanel).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows a thumbnail-only item without its name', () => {
    const onClose = vi.fn()
    act(() => {
      render(
        <SurfaceRadialMenu
          x={100} y={200} surface="ceiling" onClose={onClose}
          items={[{
            key: 'c1', label: 'Suzuvchi shift', icon: RadialIcons.ceiling,
            fill: <svg data-testid="ceil-drawing" />, hideLabel: true,
            onSelect: () => {},
          }]}
        />,
      )
    })
    expect(screen.getByTestId('ceil-drawing')).toBeInTheDocument()
    expect(screen.queryByText('Suzuvchi shift')).toBeNull()
  })

  it('label_size: names are 11 px, readable on a phone (spec 2026-12-01; were 8 px)', () => {
    act(() => {
      render(
        <SurfaceRadialMenu
          x={100} y={200} surface="ceiling" onClose={() => {}}
          items={[
            { key: 'c1', label: 'Rasmli', icon: RadialIcons.ceiling, fill: <svg />, onSelect: () => {} },
            { key: 'c2', label: 'Belgili', icon: RadialIcons.ceiling, onSelect: () => {} },
          ]}
        />,
      )
    })
    for (const name of ['Rasmli', 'Belgili']) {
      // A short name keeps 11 px (arcLabel: only a word too long for the button steps down).
      expect(parseFloat(screen.getByText(name).style.fontSize)).toBe(11)
    }
  })

  it('shows three devices square on and a faded one either side', () => {
    mount()
    tap(screen.getByText('Elektr').closest('button')!)
    const buttons = [...document.querySelectorAll('button')]
      .filter((b) => DEVICES.includes(nameOf(b)))
      .map((b) => Number(b.style.opacity || 1))
    expect(buttons.filter((o) => o > 0.9)).toHaveLength(3)
    expect(buttons.filter((o) => o > 0.05 && o <= 0.9)).toHaveLength(2)
    // The rest are past the window's ends and must not be visible at all —
    // showing them at the edge fade put seven buttons where five belong.
    expect(buttons.filter((o) => o <= 0.05).length).toBeGreaterThan(0)
  })

  it('picks a faded edge button on the first tap, and turns it to the middle (QA 2026-11-05 #7)', () => {
    // A tap on the half-faded pair used to only turn the ring one step, so
    // every pick off-centre took two or three taps and read as a dead menu.
    for (const side of [0, 1]) {
      // A fresh ring for each side: turning it re-keys the buttons.
      cleanup()
      const { onDevice } = mount()
      tap(screen.getByText('Elektr').closest('button')!)
      const faded = [...document.querySelectorAll('button')]
        .filter((b) => DEVICES.includes(nameOf(b)))
        .filter((b) => { const o = Number(b.style.opacity || 1); return o > 0.05 && o <= 0.9 })
      expect(faded).toHaveLength(2)
      const btn = faded[side]
      const label = nameOf(btn)
      tap(btn)
      expect(onDevice).toHaveBeenCalledTimes(1)
      expect(onDevice).toHaveBeenCalledWith(label)
      // ...and it comes round to the centre slot, where it is plainly the pick.
      const now = [...document.querySelectorAll('button')]
        .filter((b) => nameOf(b) === label && Number(b.style.opacity || 1) > 0.9)
      expect(now).toHaveLength(1)
    }
  })

  it('still dismisses when the backdrop itself is tapped', () => {
    const { onClose, onPaint } = mount()
    const backdrop = document.querySelector('div.fixed.inset-0')!
    tap(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onPaint).not.toHaveBeenCalled()
  })
})

/**
 * "one click selection and option pop up, to other place one click should
 * work for pop up disappear": a tap on a surface both selects it and opens
 * its ring, so a tap anywhere else must take BOTH away. The backdrop reports
 * a dismissal (`onDismiss`) distinctly from an item that closes the ring
 * after acting (`onClose`), so the page can also drop the selection on the
 * one and keep it on the other.
 */
describe('a tap away from the ring', () => {
  it('is a dismissal, told apart from closing after a pick', () => {
    const onClose = vi.fn()
    const onDismiss = vi.fn()
    act(() => {
      render(
        <SurfaceRadialMenu
          x={100} y={200} surface="wall" onClose={onClose} onDismiss={onDismiss}
          items={[{ key: 'panel', label: 'Panel', icon: RadialIcons.add, closesMenu: true, onSelect: () => {} }]}
        />,
      )
    })
    tap(document.querySelector('div.fixed.inset-0')!)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a pick that hands over closes without dismissing', () => {
    const onClose = vi.fn()
    const onDismiss = vi.fn()
    act(() => {
      render(
        <SurfaceRadialMenu
          x={100} y={200} surface="wall" onClose={onClose} onDismiss={onDismiss}
          items={[{ key: 'panel', label: 'Panel', icon: RadialIcons.add, closesMenu: true, onSelect: () => {} }]}
        />,
      )
    })
    tap(screen.getByText('Panel').closest('button')!)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
  })
})

/**
 * "a tap on wall, ceiling, floor last chosen option (color, wallpaper, tile,
 * furniture ...) should be saved as main option in order user did not waste
 * extra time scrolling to find last choice".
 *
 * The ring shows three buttons out of a list that runs to dozens, so picking
 * the same paper for a second wall meant turning the ring back to it by hand.
 * Now the ring opens already turned to it — see `lib/lastChoice.ts` for why
 * that is a turn rather than a reorder of the list.
 */
describe('where the ring opens', () => {
  /** The labels of the three buttons sitting square on, in ring order — so
   *  `[1]` is the centre slot, which is the one a thumb hits without aiming. */
  function squareOn(): string[] {
    return [...document.querySelectorAll('button')]
      .filter((b) => b.style.opacity !== "" && Number(b.style.opacity) > 0.9)
      .map((b) => nameOf(b))
  }

  it('opens the device list at the start when nothing has been picked yet', () => {
    // The first item square on, the last peeking (phone QA 2026-12-03 K5, lib/lastChoice ringStartOffset).
    mount()
    tap(screen.getByText('Elektr').closest('button')!)
    expect(squareOn()).toEqual(['Elektr qutisi', 'Bitta kalit', 'Ikkita kalit'])
  })

  it('re-opens the device list centred on the device last placed', () => {
    mount()
    tap(screen.getByText('Elektr').closest('button')!)
    tap(screen.getByText('Bitta rozetka').closest('button')!)
    // Re-open the whole menu, as a tap on the next wall would.
    cleanup()
    mount()
    tap(screen.getByText('Elektr').closest('button')!)
    expect(squareOn()[1]).toBe('Bitta rozetka')
  })

  it('opens at the start again when the remembered device no longer exists', () => {
    // A deleted wallpaper or a revised catalogue leaves a key behind that
    // matches nothing. The ring must not sit turned to a gap.
    useLastChoiceStore.setState({ choices: { wall: 'elektr', 'wall/elektr': 'd-gone' } })
    mount()
    tap(screen.getByText('Elektr').closest('button')!)
    expect(squareOn()).toEqual(['Elektr qutisi', 'Bitta kalit', 'Ikkita kalit'])
  })

  it('remembers the last colour and the last paper separately', () => {
    // The user listed colour, wallpaper and tile as separate things: picking a
    // colour must not cost them the paper they had been using.
    const COLORS = Array.from({ length: 8 }, (_, i) => `C${i}`)
    const PAPERS = Array.from({ length: 9 }, (_, i) => `P${i}`)
    const twoRings = (): RadialItem[] => [
      {
        key: 'paint', label: 'Rang', icon: RadialIcons.paint, onSelect: () => {},
        children: COLORS.map((l) => ({
          key: `color:${l}`, label: l, icon: RadialIcons.paint, onSelect: () => {},
        })),
      },
      {
        key: 'oboy', label: 'Oboy', icon: RadialIcons.wallpaper, onSelect: () => {},
        children: PAPERS.map((l) => ({
          key: `wp:${l}`, label: l, icon: RadialIcons.wallpaper, onSelect: () => {},
        })),
      },
    ]
    const show = () => {
      render(<SurfaceRadialMenu x={240} y={470} surface="wall" items={twoRings()} onClose={() => {}} />)
    }
    const escape = () => {
      act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    }

    show()
    tap(screen.getByText('Rang').closest('button')!)
    tap(screen.getByText('C1').closest('button')!)
    escape()
    tap(screen.getByText('Oboy').closest('button')!)
    tap(screen.getByText('P3').closest('button')!)

    cleanup()
    show()
    tap(screen.getByText('Rang').closest('button')!)
    expect(squareOn()[1]).toBe('C1')
    escape()
    tap(screen.getByText('Oboy').closest('button')!)
    expect(squareOn()[1]).toBe('P3')
  })

  it('does not treat a look inside a submenu as a choice', () => {
    // Drilling into Kafel, seeing nothing wanted and backing out must not make
    // Kafel where the wall ring opens — the user never chose a tile.
    const roots: RadialItem[] = Array.from({ length: 7 }, (_, i) => ({
      key: `r${i}`, label: `R${i}`, icon: RadialIcons.paint, onSelect: () => {},
      children: i === 2
        ? [{ key: 'leaf', label: 'Leaf', icon: RadialIcons.paint, onSelect: () => {} }]
        : undefined,
    }))
    const show = () => {
      render(<SurfaceRadialMenu x={240} y={470} surface="wall" items={roots} onClose={() => {}} />)
    }
    show()
    expect(squareOn()).toEqual(['R0', 'R1', 'R2'])
    tap(screen.getByText('R2').closest('button')!)
    expect(screen.getByText('Leaf')).toBeTruthy()
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    // Back where it was, and a fresh opening is unchanged too.
    expect(squareOn()).toEqual(['R0', 'R1', 'R2'])
    cleanup()
    show()
    expect(squareOn()).toEqual(['R0', 'R1', 'R2'])
  })

  it('opens the wall ring on the branch the last finish came from', () => {
    // One turn, not one per level: the surface remembers which category, and
    // the category remembers which swatch.
    const roots: RadialItem[] = Array.from({ length: 7 }, (_, i) => ({
      key: `r${i}`, label: `R${i}`, icon: RadialIcons.paint, onSelect: () => {},
      children: [{ key: `leaf${i}`, label: `Leaf${i}`, icon: RadialIcons.paint, onSelect: () => {} }],
    }))
    const show = () => {
      render(<SurfaceRadialMenu x={240} y={470} surface="wall" items={roots} onClose={() => {}} />)
    }
    show()
    tap(screen.getByText('R3').closest('button')!)
    tap(screen.getByText('Leaf3').closest('button')!)
    cleanup()
    show()
    expect(squareOn()[1]).toBe('R3')
  })
})

/** The stage says what the ring is for (kitchen QA 2026-11-18 K6): in Montaj a wall tap opens on Elektr. */
describe('a ring opened by the stage', () => {
  const ROOT: RadialItem[] = ['Rang', 'Oboy', 'Plitka', 'Oyna', 'Eshik', 'Yangi xona', 'Elektr'].map((l, i) => ({
    key: `k${i}`, label: l, icon: RadialIcons.socket, onSelect: () => {},
  }))
  const centre = () => [...document.querySelectorAll('button')]
    .filter((b) => b.style.opacity !== "" && Number(b.style.opacity) > 0.9).map((b) => nameOf(b))[1]

  it('opens turned to the stage\'s item, over what was last picked', () => {
    useLastChoiceStore.setState({ choices: { wall: 'k2' } })
    render(<SurfaceRadialMenu x={200} y={200} surface="wall" items={ROOT} onClose={() => {}} openOn="k6" />)
    expect(centre()).toBe('Elektr')
  })
  it('without one, it opens where it always did', () => {
    useLastChoiceStore.setState({ choices: { wall: 'k2' } })
    render(<SurfaceRadialMenu x={200} y={200} surface="wall" items={ROOT} onClose={() => {}} />)
    expect(centre()).toBe('Plitka')
  })
})

// Prod QA #453: four «Oshxona rakovinasi» looked the same — a size added to the name was cut by the
// two-line label, so it rides in the icon's place (or over a thumbnail).
describe('a tag tells same-named buttons apart', () => {
  it('shows the tag on the button, in place of the icon, with the name still under it', () => {
    const items: RadialItem[] = [
      { key: 'a', label: 'Oshxona rakovinasi', icon: <svg data-testid="ico-a" />, tag: '90×64', onSelect: () => {} },
      { key: 'b', label: 'Oshxona rakovinasi', icon: <svg data-testid="ico-b" />, tag: '60×50', onSelect: () => {} },
    ]
    render(<SurfaceRadialMenu x={200} y={400} surface="floor" items={items} onClose={() => {}} />)
    const a = screen.getByRole('button', { name: /90×64/ })
    const b = screen.getByRole('button', { name: /60×50/ })
    expect(a).toHaveTextContent('Oshxona rakovinasi')
    expect(b).toHaveTextContent('Oshxona rakovinasi')
    expect(screen.queryByTestId('ico-a')).toBeNull()
  })

  it('over a thumbnail it sits at the top', () => {
    const items: RadialItem[] = [{ key: 'a', label: 'Divan', icon: null, fill: <img alt="" />, tag: '200×90', onSelect: () => {} }]
    render(<SurfaceRadialMenu x={200} y={400} surface="floor" items={items} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: /200×90/ })).toHaveTextContent('Divan')
  })
})

/** Phone QA 2026-12-03 K5/K6: what a top-level ring shows before it is turned, and whose memory it opens on. */
describe('the room ring before it is turned', () => {
  const ROOM = ['Kafel', 'Rang', 'Santexnika', 'Elektr', 'Mebel', 'Oyna', 'Eshik', 'Boshqalar']
  const roomItems = (): RadialItem[] => ROOM.map((l) => ({
    key: l.toLowerCase(), label: l, icon: RadialIcons.paint, onSelect: () => {},
    children: [{ key: `${l.toLowerCase()}:leaf`, label: `${l} leaf`, icon: RadialIcons.paint, onSelect: () => {} }],
  }))
  const visible = () => [...document.querySelectorAll('button')]
    .filter((b) => b.style.opacity !== "" && Number(b.style.opacity) > 0.05).map((b) => nameOf(b))
  const squareOn = () => [...document.querySelectorAll('button')]
    .filter((b) => b.style.opacity !== "" && Number(b.style.opacity) > 0.9).map((b) => nameOf(b))
  const show = (memoryScope?: string) =>
    render(<SurfaceRadialMenu x={200} y={400} surface="wall" items={roomItems()} onClose={() => {}} memoryScope={memoryScope} />)

  it('K5: shows the room\'s first three square on and «Boshqalar» peeking, unturned', () => {
    show('hammom')
    expect(squareOn()).toEqual(['Kafel', 'Rang', 'Santexnika'])
    expect(visible()).toContain('Boshqalar')
  })

  it('K6: a pick in one kind of room does not turn another kind\'s ring', () => {
    // The user's bathroom opened on Mebel/Oyna: the living room's last pick, remembered per surface.
    show('mehmonxona')
    tap(screen.getByText('Santexnika').closest('button')!)
    tap(screen.getByText('Santexnika leaf').closest('button')!)
    cleanup()
    show('hammom')
    expect(squareOn()).toEqual(['Kafel', 'Rang', 'Santexnika'])
    cleanup()
    // ...while the living room still opens on its own last pick.
    show('mehmonxona')
    expect(squareOn()[1]).toBe('Santexnika')
  })
})

/**
 * The floor ring has five buttons — Mebel, Plintus, Pol paneli, Parket, Boshqalar — the most that
 * show without scrolling. Fanned over 150° at radius 82 they sat 37.5° apart, 52.7px centre to
 * centre with 56px buttons: they overlapped, and «Pol paneli» ran under «Boshqalar» on a 402px
 * phone (mobile role QA 2026-12-08 #13). Every pair of buttons now keeps a gap, at any count.
 */
describe('buttons never overlap', () => {
  const BTN = 56
  const centres = () => screen.getAllByRole('button').map((b) => [parseFloat(b.style.left), parseFloat(b.style.top)] as const)

  for (const labels of [
    ['Mebel', 'Plintus', 'Pol paneli', 'Parket', 'Boshqalar'],
    ['Мебель', 'Плинтус', 'Панель пола', 'Паркет', 'Ещё'],
    ['A', 'B', 'C', 'D'],
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
  ]) {
    it(`${labels.length} buttons at 402px: ${labels[0]}…`, () => {
      Object.assign(window, { innerWidth: 402, innerHeight: 874 })
      render(
        <SurfaceRadialMenu x={201} y={600} surface="floor" onClose={() => {}}
          items={labels.map((l) => ({ key: l, label: l, icon: RadialIcons.floor, onSelect: () => {} }))} />,
      )
      const c = centres()
      for (let i = 0; i < c.length; i++)
        for (let j = i + 1; j < c.length; j++)
          expect(Math.hypot(c[i][0] - c[j][0], c[i][1] - c[j][1])).toBeGreaterThanOrEqual(BTN + 4)
      // And the ring stays on the screen.
      for (const [bx] of c) {
        expect(bx - BTN / 2).toBeGreaterThanOrEqual(0)
        expect(bx + BTN / 2).toBeLessThanOrEqual(402)
      }
      cleanup()
    })
  }
})

it('closes the radial menu from its centre without applying an item', () => {
  const onClose = vi.fn()
  const pick = vi.fn()
  render(<SurfaceRadialMenu x={200} y={420} surface="wall" items={buildItems(pick, pick)} onClose={onClose} />)
  tap(screen.getByRole('button', { name: 'Yopish' }))
  expect(onClose).toHaveBeenCalledOnce()
  expect(pick).not.toHaveBeenCalled()
})

it('shows skirting dimensions without clipping the model code and keeps the choices open', () => {
  const choose = vi.fn()
  const close = vi.fn()
  const items = [
    { key: 'skirting:none', label: 'None', icon: RadialIcons.none, onSelect: vi.fn() },
    { key: 'skirting:b052', label: 'B525-052', icon: RadialIcons.floor, onSelect: choose },
  ]
  render(<SurfaceRadialMenu x={160} y={420} surface="skirting" items={items} onClose={close} />)
  const card = screen.getByRole('button', { name: /B525-052.*119 × 18/ })
  expect(card.querySelector('svg polygon')).toBeTruthy()
  tap(card)
  expect(choose).toHaveBeenCalledOnce()
  expect(close).not.toHaveBeenCalled()
  cleanup()
})
