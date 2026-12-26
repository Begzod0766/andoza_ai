import { describe, it, expect } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import i18n from '@/i18n'
import { StudioMenu } from './StudioMenu'

function Harness({ glass = false }: { glass?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <p>outside</p>
      <StudioMenu glass={glass} open={open} onOpenChange={setOpen}>
        <button type="button">Ulashish</button>
      </StudioMenu>
    </div>
  )
}

const kebab = () => screen.getByRole('button', { name: "Ko'proq" })

describe('StudioMenu', () => {
  it('says it opens a menu, and whether it is open', () => {
    render(<Harness />)
    expect(kebab()).toHaveAttribute('aria-haspopup', 'menu')
    expect(kebab()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Ulashish')).toBeNull()
    fireEvent.click(kebab())
    expect(kebab()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Ulashish')).toBeInTheDocument()
  })

  it('keeps expanded rows scrollable inside the viewport', () => {
    render(<Harness />)
    fireEvent.click(kebab())
    const menu = document.getElementById(kebab().getAttribute('aria-controls')!)
    expect(menu).toHaveClass('overflow-y-auto', 'overscroll-contain')
    expect(menu?.className).toContain('max-h-[calc(100dvh-')
  })

  it('closes on Escape and hands focus back to the button', () => {
    render(<Harness />)
    fireEvent.click(kebab())
    screen.getByText('Ulashish').focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('Ulashish')).toBeNull()
    expect(kebab()).toHaveAttribute('aria-expanded', 'false')
    expect(kebab()).toHaveFocus()
  })

  it('closes on a click outside, but not on a click inside', () => {
    render(<Harness />)
    fireEvent.click(kebab())
    fireEvent.mouseDown(screen.getByText('Ulashish'))
    expect(screen.getByText('Ulashish')).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByText('outside'))
    expect(screen.queryByText('Ulashish')).toBeNull()
  })

  it('toggles shut from its own button rather than closing and reopening', () => {
    render(<Harness />)
    fireEvent.click(kebab())
    fireEvent.mouseDown(kebab())
    fireEvent.click(kebab())
    expect(screen.queryByText('Ulashish')).toBeNull()
  })

  it('sits on the themed card surface, not a fixed white one', () => {
    render(<Harness />)
    fireEvent.click(kebab())
    const panel = screen.getByText('Ulashish').parentElement!
    expect(panel.className).toContain('bg-card')
    expect(panel.className).not.toContain('bg-white')
  })

  it('uses a clear panel and keeps outside dismissal in the 3D glass variant', () => {
    const { container } = render(<Harness glass />)
    fireEvent.click(kebab())
    const panel = document.getElementById(kebab().getAttribute('aria-controls')!)!
    expect(panel).toHaveClass('studio-glass-dropdown')
    expect(panel).not.toHaveClass('bg-card', 'shadow-panel')
    expect(screen.getByText('Ulashish').parentElement).toHaveClass('overflow-y-auto')
    const backdrop = container.querySelector('[data-studio-popup]')!
    expect(backdrop).not.toHaveClass('bg-black/25')
    fireEvent.click(backdrop)
    expect(kebab()).toHaveAttribute('aria-expanded', 'false')
  })

  it('its button is 44 pt on a phone (W5; was 40)', () => {
    render(<Harness />)
    const button = screen.getByRole('button', { name: i18n.t('studio.menu.more') })
    expect(button.className).toMatch(/(^|\s)w-11(\s|$)/)
    expect(button.className).toMatch(/(^|\s)h-11(\s|$)/)
  })
})
