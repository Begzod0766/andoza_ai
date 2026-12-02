/**
 * W1 (phone QA 2026-12-02): with the wall ring open, the first tap on Undo only closed the ring.
 * The tap now closes it and reaches the button under the finger. Names wrap rather than truncate (W4).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import SurfaceRadialMenu, { RadialIcons } from './SurfaceRadialMenu'

function pointer(type: string, buttons: number, x = 120, y = 760) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX: x, clientY: y })
  Object.assign(e, { pointerId: 1, pointerType: 'touch', isPrimary: true })
  return e
}

const original = document.elementsFromPoint
afterEach(() => { document.elementsFromPoint = original })

describe('wall ring dismiss', () => {
  it('a tap away from the ring dismisses it and presses the button under it', () => {
    const undo = vi.fn()
    const onDismiss = vi.fn()
    render(
      <div>
        <button onClick={undo}>Undo</button>
        <SurfaceRadialMenu x={240} y={470} surface="wall"
          items={[{ key: 'paint', label: 'Rang', icon: RadialIcons.paint, onSelect: () => {} }]}
          onClose={() => {}} onDismiss={onDismiss} />
      </div>,
    )
    const backdrop = document.querySelector('.fixed.inset-0') as HTMLElement
    document.elementsFromPoint = vi.fn(() => [backdrop, screen.getByRole('button', { name: 'Undo' })])
    act(() => {
      backdrop.dispatchEvent(pointer('pointerdown', 1))
      backdrop.dispatchEvent(pointer('pointerup', 0))
    })
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('wraps a long name instead of cutting it', () => {
    render(<SurfaceRadialMenu x={240} y={470} surface="wall"
      items={[{ key: 'k', label: 'Kir yuvish mashinasi', icon: RadialIcons.paint, onSelect: () => {} }]}
      onClose={() => {}} />)
    // An uz name too long for a line is drawn with soft hyphens beside its plain copy (ArcLabelText).
    const label = screen.getByText('Kir yuvish mashinasi').closest('.line-clamp-2')!
    expect(label.className).toContain('line-clamp-2')
    expect(label.className).not.toContain('truncate')
  })
})
