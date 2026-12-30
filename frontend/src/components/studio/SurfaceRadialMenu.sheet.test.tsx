/**
 * Phone QA 2026-12-07 #2: with the wall ring open, a vertical swipe inside the design sheet turned the ring
 * instead of scrolling the sheet — the ring's full-screen layer (touch-action: none) lay over it. The layer
 * now stops at the top of an open sheet (`data-radial-exempt`), so touches in the sheet reach the sheet.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import SurfaceRadialMenu from './SurfaceRadialMenu'

const items = ['Rang', 'Kafel', 'Elektr', 'Mebel', 'Oyna', 'Eshik', 'Oboy'].map((l) => ({ key: l, label: l, icon: <span />, onSelect: () => {} }))
const layer = () => screen.getByRole('button', { name: 'Rang' }).closest('.fixed.inset-0') as HTMLElement

function sheet(top: number, height = 400) {
  const el = document.createElement('div')
  el.setAttribute('data-radial-exempt', '')
  el.getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 375, width: 375, x: 0, y: top, toJSON: () => ({}) })
  document.body.appendChild(el)
  return el
}

afterEach(() => { document.querySelectorAll('[data-radial-exempt]').forEach((el) => el.remove()) })

describe('the ring over an open design sheet', () => {
  it('stops its full-screen layer at the sheet\'s top, so a swipe in the sheet scrolls it', () => {
    sheet(window.innerHeight - 300)
    render(<SurfaceRadialMenu x={180} y={200} surface="wall" items={items} onClose={() => {}} />)
    expect(layer().style.bottom).toBe('300px')
    expect(layer().style.touchAction).toBe('none')
  })

  it('covers the whole screen when the sheet is closed (slid below the screen)', () => {
    sheet(window.innerHeight + 10)
    render(<SurfaceRadialMenu x={180} y={200} surface="wall" items={items} onClose={() => {}} />)
    expect(layer().style.bottom).toBe('0px')
  })

  it('keeps the scene covered beside a docked opening editor without blocking Move', () => {
    const dock = sheet(66)
    dock.className = 'opening-panel'
    const rect = dock.getBoundingClientRect()
    dock.getBoundingClientRect = () => ({ ...rect, left: window.innerWidth - 400, right: window.innerWidth, width: 400 })
    render(<SurfaceRadialMenu x={180} y={200} surface="window" items={items} onClose={() => {}} />)
    expect(layer().style.bottom).toBe('0px')
    expect(layer().style.right).toBe('400px')
  })

  it('covers the whole screen with no sheet', () => {
    render(<SurfaceRadialMenu x={180} y={200} surface="wall" items={items} onClose={() => {}} />)
    expect(layer().style.bottom).toBe('0px')
  })
})
