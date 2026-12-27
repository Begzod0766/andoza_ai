/**
 * Where a surface's menu opens beside a corner camera's row («Rasmga olish»), which stands under the
 * header at the menu's usual height, and under the 360 camera's header of two rows (app check
 * 2026-12-27). The layout itself is in e2e/studio-phone-overlaps.spec.ts; here, what the menu gives way to.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StudioSurfaceMenu } from './StudioSurfaceMenu'

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

/** The menu where a 375 px phone has it, with the row's one button at `at`. */
function openBeside(at: DOMRect, visible = true) {
  const row = document.createElement('div')
  row.setAttribute('data-surface-menu-under', '')
  row.innerHTML = `<button style="visibility: ${visible ? 'visible' : 'hidden'}">Rasmga olish</button>`
  document.body.appendChild(row)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.tagName === 'SECTION') return rect(257, 82, 110, 200)
    return this.parentElement === row ? at : rect(0, 0, 0, 0)
  })
  render(<StudioSurfaceMenu surface="ceiling" items={[{ key: 'light', label: 'Chiroq', icon: <svg />, onSelect: vi.fn() }]}
    onClose={vi.fn()} onDismiss={vi.fn()} />)
  return screen.getByRole('dialog', { name: 'Shift' })
}

/** The header, `height` tall, over the camera row's button at `at`. */
function openUnderHeader(height: number, at = rect(12, 140, 130, 48)) {
  const header = document.createElement('header')
  header.setAttribute('data-surface-menu-header', '')
  header.getBoundingClientRect = () => rect(0, 0, 375, height)
  document.body.appendChild(header)
  return openBeside(at)
}

afterEach(() => {
  vi.restoreAllMocks()
  document.querySelectorAll('[data-surface-menu-under], [data-surface-menu-header]').forEach(el => el.remove())
})

describe('StudioSurfaceMenu beside the camera row', () => {
  it('opens under a button that reaches into its column, and still ends above the foot of the screen', () => {
    const menu = openBeside(rect(200, 140, 130, 48))
    expect(menu.style.top).toBe('196px')
    expect(menu.style.maxHeight).toBe('calc(100% - 260px)')
  })

  it('keeps its usual place beside a button that does not reach it', () => {
    expect(openBeside(rect(12, 140, 130, 48)).style.top).toBe('')
  })

  it('passes over a hidden button', () => {
    expect(openBeside(rect(200, 140, 130, 48), false).style.top).toBe('')
  })
})

describe('StudioSurfaceMenu under the header', () => {
  it('keeps its usual place under a header of one row', () => {
    expect(openUnderHeader(60).style.top).toBe('')
  })

  it('opens as far under a header of two rows (the 360 camera), clear of ? and ⋮', () => {
    const menu = openUnderHeader(116)
    expect(menu.style.top).toBe('138px')
    expect(menu.style.maxHeight).toBe('calc(100% - 202px)')
  })

  it('takes the lower of the header and the camera row', () => {
    expect(openUnderHeader(116, rect(200, 140, 130, 48)).style.top).toBe('196px')
  })
})
