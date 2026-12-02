/**
 * The corner menu's `row` mode (#437). The owner's «A» of 2026-12-02 was about the room-type chip (at the foot, by the stage), not
 * these circles; and since 2026-12-02 the phone has no corner menu at all (owner: «Butunlay olib tashla»),
 * so nothing renders the row now — kept tested until it is taken out. Closed, 44 pt circles at
 * the row's right end; open, the rings rise from above the row so nothing lands on Redo or the chip;
 * and a tap on the scrim over the row closes the menu AND reaches the button under it (W1).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QuarterArcMenu, type ArcCategory } from './QuarterArcMenu'
import { ARC_ITEM, ARC_ROW_ITEM, ARC_ROW_LIFT, arcRowWidth } from '@/lib/arcMenu'

function cats(): ArcCategory[] {
  return [
    { key: 'mebel', label: 'Mebel', icon: null, tourKey: 'mebel', items: [{ key: 'm1', label: 'Divan', onSelect: () => {} }] },
    { key: 'jihoz', label: 'Сантехприборы', icon: null, items: [{ key: 'j1', label: 'Vanna', onSelect: () => {} }] },
  ]
}

const px = (v: string) => parseFloat(v)
const original = document.elementsFromPoint
afterEach(() => { document.elementsFromPoint = original })

describe('corner menu in the row', () => {
  it('stands its closed categories in the row as 44 pt circles, named for a screen reader', () => {
    render(<QuarterArcMenu row categories={cats()} tourId="arc" />)
    const mebel = screen.getByRole('button', { name: 'Mebel' })
    const jihoz = screen.getByRole('button', { name: 'Сантехприборы' })
    expect(px(mebel.style.width)).toBe(ARC_ROW_ITEM)
    expect(px(mebel.style.height)).toBe(ARC_ROW_ITEM)
    // One row, the same height; the last category at the anchor.
    expect(mebel.style.top).toBe(jihoz.style.top)
    expect(px(mebel.style.left)).toBeLessThan(px(jihoz.style.left))
  })

  it('makes the tour spotlight cover the row', () => {
    const { container } = render(<QuarterArcMenu row categories={cats()} tourId="arc" />)
    const spot = container.querySelector('[data-tour="arc"]') as HTMLElement
    expect(px(spot.style.width)).toBe(arcRowWidth(2))
    expect(px(spot.style.height)).toBe(ARC_ROW_ITEM)
  })

  it('opens its rings from above the row', () => {
    render(<QuarterArcMenu row categories={cats()} />)
    const closedTop = px(screen.getByRole('button', { name: 'Mebel' }).style.top)
    fireEvent.click(screen.getByRole('button', { name: 'Mebel' }))
    for (const name of ['Mebel', 'Сантехприборы', 'Divan']) {
      const b = screen.getByRole('button', { name })
      // Its centre is at least the lift above the row, less half a full-size button.
      expect(px(b.style.top)).toBeLessThanOrEqual(closedTop - ARC_ROW_LIFT + ARC_ITEM / 2)
    }
  })

  it('a tap on the scrim closes the menu and reaches the button under it', () => {
    const undo = vi.fn()
    render(
      <div>
        <button onClick={undo}>Undo</button>
        <QuarterArcMenu row categories={cats()} />
      </div>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Mebel' }))
    expect(screen.getByRole('button', { name: 'Divan' })).toBeInTheDocument()
    const scrim = document.querySelector('[data-arc-scrim]') as HTMLElement
    document.elementsFromPoint = vi.fn(() => [scrim, screen.getByRole('button', { name: 'Undo' })])
    fireEvent.pointerDown(scrim, { clientX: 150, clientY: 700 })
    fireEvent.pointerUp(scrim, { clientX: 150, clientY: 700 })
    expect(screen.queryByRole('button', { name: 'Divan' })).toBeNull()
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('a two-line name gets a smaller icon over it, so its second line is not cut by the circle (iPhone QA)', () => {
    const long: ArcCategory[] = [{ key: 'j', label: 'Jihozlar', icon: null, items: [
      { key: 'k', label: 'Kir yuvish mashinasi', icon: <svg data-testid="ic-long" />, onSelect: () => {} },
      { key: 'b', label: 'Boyler', icon: <svg data-testid="ic-short" />, onSelect: () => {} },
    ] }]
    render(<QuarterArcMenu row categories={long} />)
    fireEvent.click(screen.getByRole('button', { name: 'Jihozlar' }))
    expect(screen.getByTestId('ic-long').parentElement!.className).toContain('[&_svg]:h-4')
    expect(screen.getByTestId('ic-short').parentElement!.className).not.toContain('[&_svg]:h-4')
  })
})
