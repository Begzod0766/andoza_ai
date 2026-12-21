import { describe, it, expect, vi } from 'vitest'
import { useViewLockStore } from '@/store/viewLockStore'
import { act, render, screen, fireEvent } from '@testing-library/react'
import { ToolsDrawerPanel } from './ToolsDrawerPanel'
import i18n from '@/i18n'

function renderPanel(onOpenSmeta?: () => void, resetView?: () => void, showQibla = false) {
  const slot = document.createElement('div')
  document.body.appendChild(slot)
  const closeMenu = vi.fn()
  render(
    <ToolsDrawerPanel
      menuSlot={slot}
      closeMenu={closeMenu}
      showQibla={showQibla}
      setShowQibla={vi.fn()}
      sceneLightOn={false}
      sunHour={12}
      setSunHour={vi.fn()}
      setShowPanel={vi.fn()}
      activeRoomId="r1"
      onOpenRoom={vi.fn()}
      onOpenSmeta={onOpenSmeta}
      resetView={resetView}
    />,
  )
  return { closeMenu }
}

describe('the ⋮ menu smeta row', () => {
  it('opens the smeta and closes the menu (inside the native app)', () => {
    const open = vi.fn()
    const { closeMenu } = renderPanel(open)
    fireEvent.click(screen.getByRole('button', { name: 'Smeta' }))
    expect(closeMenu).toHaveBeenCalled()
    expect(open).toHaveBeenCalled()
  })

  it('is not there in a browser, where the header strip leads to it', () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: 'Smeta' })).toBeNull()
  })
})

describe('the ⋮ menu and the AI designer', () => {
  it('no longer lists it: it is a button at the foot of the 3D view now (2026-11-22)', () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: i18n.t('ai.builder_title') })).toBeNull()
  })
})

// ⟲ where the header slot is too narrow for it (a phone browser: PhoneTopTools' useResetFitsHeader).
describe('the ⋮ menu reset-view row', () => {
  it('brings the opening view back and closes the menu', () => {
    const reset = vi.fn()
    const { closeMenu } = renderPanel(undefined, reset)
    fireEvent.click(screen.getByRole('button', { name: "Boshlang'ich ko'rinish" }))
    expect(closeMenu).toHaveBeenCalled()
    expect(reset).toHaveBeenCalledTimes(1)
  })

  it('is not there when ⟲ fits in the header row', () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: "Boshlang'ich ko'rinish" })).toBeNull()
  })
})

it('prevents location edits while keeping the estimate available', () => {
  renderPanel(vi.fn(), undefined, true)
  act(() => useViewLockStore.setState({ locked: true }))
  try {
    expect(screen.getByRole('button', { name: 'Smeta' })).toBeEnabled()
    for (const select of screen.getAllByRole('combobox')) expect(select).toBeDisabled()
  } finally {
    act(() => useViewLockStore.setState({ locked: false }))
  }
})
