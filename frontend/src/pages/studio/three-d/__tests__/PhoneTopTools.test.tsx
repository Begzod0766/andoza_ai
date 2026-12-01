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
    expect(list.className).toMatch(/\btop-full\b/)
    expect(list.className).not.toMatch(/\bbottom-full\b/)
    const picks = within(list).getAllByRole('button')
    expect(picks).toHaveLength(5)
    fireEvent.click(picks[0])
    expect(p.onPick).toHaveBeenCalledTimes(1)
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
