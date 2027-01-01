import { describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { ActionMenu } from './ActionMenu'

function mount() {
  const a = vi.fn()
  const b = vi.fn()
  render(
    <>
      <ActionMenu label="Amallar" trigger="⋯" actions={[{ label: 'Birinchi', onSelect: a }, { label: 'Ikkinchi', onSelect: b }]} />
      <button type="button">tashqarida</button>
    </>,
  )
  return { a, b, trigger: screen.getByRole('button', { name: 'Amallar' }) }
}

describe('ActionMenu keyboard', () => {
  it('opening moves focus to the first item; arrows, Home and End move between items', () => {
    const { trigger } = mount()
    fireEvent.click(trigger)
    const [first, second] = screen.getAllByRole('menuitem')
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(second).toHaveFocus()
    fireEvent.keyDown(second, { key: 'ArrowDown' })
    expect(first).toHaveFocus() // wraps
    fireEvent.keyDown(first, { key: 'ArrowUp' })
    expect(second).toHaveFocus()
    fireEvent.keyDown(second, { key: 'Home' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'End' })
    expect(second).toHaveFocus()
  })

  it('Escape closes and gives focus back to the trigger', () => {
    const { trigger } = mount()
    fireEvent.click(trigger)
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('a choice closes, returns focus and runs the action', () => {
    const { trigger, b } = mount()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ikkinchi' }))
    expect(b).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('an item not to be chosen for now stays open to the arrows, but runs nothing', () => {
    const off = vi.fn()
    render(<ActionMenu label="Eksport" trigger="⋯" actions={[{ label: 'PDF', onSelect: off, disabled: true }, { label: 'CSV', onSelect: vi.fn() }]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Eksport' }))
    const [pdf, csv] = screen.getAllByRole('menuitem')
    expect(pdf).toHaveAttribute('aria-disabled', 'true')
    expect(pdf).toHaveFocus()
    fireEvent.click(pdf)
    expect(off).not.toHaveBeenCalled()
    fireEvent.keyDown(pdf, { key: 'ArrowDown' })
    expect(csv).toHaveFocus()
    expect(csv).not.toHaveAttribute('aria-disabled')
  })

  it('tabbing out of the menu closes it', () => {
    const { trigger } = mount()
    fireEvent.click(trigger)
    fireEvent.blur(screen.getAllByRole('menuitem')[0], { relatedTarget: screen.getByRole('button', { name: 'tashqarida' }) })
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('ActionMenu at the edge of the screen', () => {
  const open = (left: number, right: number, screenWidth = 360) => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(screenWidth)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left, right } as DOMRect)
    const { trigger } = mount()
    fireEvent.click(trigger)
    const { transform } = screen.getByRole('menu').style
    vi.restoreAllMocks()
    return transform
  }
  it('a list that runs off a side is moved back onto the screen', () => {
    expect(open(-45, 115)).toBe('translateX(53px)')
    cleanup()
    expect(open(230, 390)).toBe('translateX(-38px)')
  })
  it('one that is on the screen stays where it always was', () => {
    for (const [left, right] of [[0, 160], [100, 260], [200, 360]]) {
      expect(open(left, right)).toBe('')
      cleanup()
    }
  })
})
