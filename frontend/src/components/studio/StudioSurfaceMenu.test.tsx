import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { StudioSurfaceMenu } from './StudioSurfaceMenu'
import type { RadialItem } from './SurfaceRadialMenu'
import { useLastChoiceStore } from '@/store/lastChoiceStore'

const icon = <svg />

function showMenu() {
  const apply = vi.fn()
  const applyAll = vi.fn()
  const openPanel = vi.fn()
  const onClose = vi.fn()
  const onDismiss = vi.fn()
  const items: RadialItem[] = [
    { key: 'paint', label: 'Rang', icon, onSelect: vi.fn(), children: [
      { key: 'cream', label: 'Krem', icon, onSelect: apply, onSelectAll: applyAll },
    ] },
    { key: 'tile', label: 'Kafel', icon, onSelect: vi.fn(), children: [
      { key: 'format', label: '60 × 60', icon, onSelect: vi.fn(), children: [
        { key: 'model', label: 'Katalog', icon, onSelect: openPanel, closesMenu: true },
      ] },
    ] },
  ]
  render(<StudioSurfaceMenu surface="wall" items={items} onClose={onClose} onDismiss={onDismiss} openOn="paint" />)
  return { apply, applyAll, openPanel, onClose, onDismiss }
}

beforeEach(() => useLastChoiceStore.setState({ choices: {} }))

describe('StudioSurfaceMenu', () => {
  it('keeps categories accessible while navigating nested options', () => {
    const { openPanel, onClose } = showMenu()
    const categories = within(screen.getByRole('group'))
    expect(categories.getByRole('button', { name: 'Rang' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Krem' })).toBeVisible()
    fireEvent.click(categories.getByRole('button', { name: 'Kafel' }))
    fireEvent.click(screen.getByRole('button', { name: '60 × 60' }))
    expect(categories.getByRole('button', { name: 'Kafel' })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('button', { name: '60 × 60' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '60 × 60' }))
    fireEvent.click(screen.getByRole('button', { name: 'Katalog' }))
    expect(openPanel).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('applies one swatch on the first tap and applies it to all walls on the second', () => {
    const { apply, applyAll, onClose } = showMenu()
    const swatch = screen.getByRole('button', { name: 'Krem' })
    fireEvent.click(swatch)
    fireEvent.click(swatch)
    expect(apply).toHaveBeenCalledOnce()
    expect(applyAll).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })
})
