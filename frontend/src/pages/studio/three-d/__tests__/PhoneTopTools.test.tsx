/** The phone's top-row tools (spec 2026-12-01): the camera, the AI designer and the lock. */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import i18n from '@/i18n'
import { PhoneTopTools, type PhoneTopToolsProps } from '../PhoneTopTools'

function props(over: Partial<PhoneTopToolsProps> = {}): PhoneTopToolsProps {
  return {
    listOpen: false, onToggleList: vi.fn(), onPick: vi.fn(),
    panorama: false, cameraStation: null,
    viewLocked: false, onToggleLock: vi.fn(), onOpenAi: vi.fn(),
    view: 'overview', onView: vi.fn(), showViews: true, onSnapshot: vi.fn(), onRender: vi.fn(),
    ...over,
  }
}

describe('PhoneTopTools', () => {
  it('order: camera, AI, lock — the camera and the lock marked for the tour', () => {
    render(<PhoneTopTools {...props()} />)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual([
      i18n.t('studio.three_d.kameralar'),
      i18n.t('ai.builder_title'),
      i18n.t('studio.three_d.tahrirlashni_qulflash'),
    ])
    expect(document.querySelector('[data-tour="camera"]')).not.toBeNull()
    expect(document.querySelector('[data-tour="lock"]')).not.toBeNull()
  })

  it('list_drops_down: the camera list opens BELOW the button, and a pick stands at that camera', () => {
    const p = props({ listOpen: true })
    render(<PhoneTopTools {...p} />)
    const list = screen.getByTestId('camera-list')
    // Across the screen under the header: anchored to the button it ran off the right edge.
    expect(list.className).toMatch(/\bfixed\b/)
    expect(list.className).toMatch(/\binset-x-3\b/)
    expect(list.className).not.toMatch(/\bbottom-full\b/)
    expect(within(list).getAllByRole('button')).toHaveLength(12)
    fireEvent.click(within(list).getByTestId('camera-list-render'))
    expect(p.onRender).toHaveBeenCalledTimes(1)
    fireEvent.click(within(list).getByRole('button', { name: /Atrofga qarash/ }))
    expect(p.onPick).toHaveBeenCalledWith(null)
    fireEvent.click(within(list).getByRole('button', { name: 'Old devor' }))
    expect(p.onView).toHaveBeenCalledWith('front')
  })

  it('touch_targets: every button is at least 44 px', () => {
    render(<PhoneTopTools {...props()} />)
    for (const b of screen.getAllByRole('button')) expect(b.className).toMatch(/\bh-11\b/)
  })

  it('wires the lock and the AI designer', () => {
    const p = props({ viewLocked: true })
    render(<PhoneTopTools {...p} />)
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.three_d.tahrirlashni_yoqish') }))
    expect(p.onToggleLock).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('ai.builder_title') }))
    expect(p.onOpenAi).toHaveBeenCalled()
  })
})
