import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { StudioSurfaceMenu } from './StudioSurfaceMenu'
import type { RadialItem } from './SurfaceRadialMenu'
import { useLastChoiceStore } from '@/store/lastChoiceStore'

const icon = <svg />

function showMenu(openOn?: string) {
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
  render(<StudioSurfaceMenu surface="wall" items={items} onClose={onClose} onDismiss={onDismiss} openOn={openOn} />)
  return { apply, applyAll, openPanel, onClose, onDismiss }
}

beforeEach(() => useLastChoiceStore.setState({ choices: {} }))

describe('StudioSurfaceMenu', () => {
  it('replaces the categories with options in the same scroll container', () => {
    const { onDismiss } = showMenu()
    const column = screen.getByRole('group')
    expect(within(column).getByRole('button', { name: 'Rang' })).toBeVisible()
    expect(within(column).queryByRole('button', { name: 'Krem' })).not.toBeInTheDocument()

    fireEvent.click(within(column).getByRole('button', { name: 'Rang' }))
    expect(screen.getByRole('group', { name: 'Rang' })).toBe(column)
    expect(within(column).getByRole('button', { name: 'Krem' })).toBeVisible()
    expect(within(column).queryByRole('button', { name: 'Kafel' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Orqaga' }))
    expect(within(column).getByRole('button', { name: 'Kafel' })).toBeVisible()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('returns through nested options before dismissing the root menu', () => {
    const { openPanel, onClose, onDismiss } = showMenu()
    fireEvent.click(screen.getByRole('button', { name: 'Kafel' }))
    fireEvent.click(screen.getByRole('button', { name: '60 × 60' }))
    expect(screen.queryByRole('button', { name: 'Rang' })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('button', { name: '60 × 60' })).toBeVisible()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Kafel' })).toBeVisible()
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Kafel' }))
    fireEvent.click(screen.getByRole('button', { name: '60 × 60' }))
    fireEvent.click(screen.getByRole('button', { name: 'Katalog' }))
    expect(openPanel).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('applies one swatch on the first tap and applies it to all walls on the second', () => {
    const { apply, applyAll, onClose } = showMenu()
    fireEvent.click(screen.getByRole('button', { name: 'Rang' }))
    const swatch = screen.getByRole('button', { name: 'Krem' })
    fireEvent.click(swatch)
    fireEvent.click(swatch)
    expect(apply).toHaveBeenCalledOnce()
    expect(applyAll).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  // Montaj: a wall tap is for the electrics (kitchen QA 2026-11-18, K6).
  it("opens on the stage's item, and Back goes to the whole list", () => {
    const { onDismiss } = showMenu('tile')
    expect(screen.getByRole('group', { name: 'Kafel' })).toBeVisible()
    expect(screen.getByRole('button', { name: '60 × 60' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Rang' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Orqaga' }))
    expect(screen.getByRole('button', { name: 'Rang' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Kafel' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Orqaga' })).not.toBeInTheDocument()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('opens on the whole list when the item is not offered here', () => {
    const { onDismiss } = showMenu('elektr')
    expect(screen.getByRole('button', { name: 'Rang' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Orqaga' })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})
