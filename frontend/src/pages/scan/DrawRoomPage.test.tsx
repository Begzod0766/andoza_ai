/**
 * The drawing page end to end in jsdom: real pointer events (touch and mouse)
 * on the canvas, the controls around it, and the hand-off to the wizard.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import DrawRoomPage from './DrawRoomPage'
import { useRoomStore } from '@/store/roomStore'

// jsdom has no PointerEvent: without it pointerId/pointerType never reach React.
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    class PE extends MouseEvent {
      pointerId: number
      pointerType: string
      isPrimary: boolean
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 1
        this.pointerType = init.pointerType ?? 'mouse'
        this.isPrimary = init.isPrimary ?? true
      }
    }
    ;(window as unknown as Record<string, unknown>).PointerEvent = PE
    ;(globalThis as unknown as Record<string, unknown>).PointerEvent = PE
  }
})

// A 375 × 500 canvas at its default zoom (9 m across the short side).
const W = 375, H = 500
let rectSpy: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ x: 0, y: 0, left: 0, top: 0, width: W, height: H, right: W, bottom: H, toJSON() {} }) as DOMRect,
  )
})
afterEach(() => rectSpy.mockRestore())

const SCALE = W / 9000 // px per mm
/** Screen point of a plan point (mm), with the origin at the canvas centre. */
const px = (xMm: number, zMm: number) => ({ clientX: W / 2 + xMm * SCALE, clientY: H / 2 + zMm * SCALE })

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/scan/draw']}>
      <Routes>
        <Route path="/scan/draw" element={<DrawRoomPage />} />
        <Route path="/wizard" element={<div data-testid="wizard">wizard</div>} />
      </Routes>
    </MemoryRouter>,
  )
  return screen.getByTestId('draw-canvas')
}

type P = { clientX: number; clientY: number }
const touch = (id: number) => ({ pointerId: id, pointerType: 'touch', isPrimary: id === 1 })

/**
 * One finger: down at `a`, a wobbly path (±wobblePx), a settle on `b` with a
 * ±1 px tremor, and a lift-off that rolls the contact point a few px.
 */
function swipe(canvas: HTMLElement, a: P, b: P, wobblePx = 4) {
  fireEvent.pointerDown(canvas, { ...a, ...touch(1) })
  for (let i = 1; i <= 12; i++) {
    const t = i / 12
    fireEvent.pointerMove(canvas, {
      clientX: a.clientX + (b.clientX - a.clientX) * t + Math.sin(i * 3.1) * wobblePx,
      clientY: a.clientY + (b.clientY - a.clientY) * t + Math.cos(i * 1.7) * wobblePx,
      ...touch(1),
    })
  }
  for (let i = 0; i < 6; i++) {
    fireEvent.pointerMove(canvas, { clientX: b.clientX + Math.sin(i * 2.3), clientY: b.clientY + Math.cos(i * 1.9), ...touch(1) })
  }
  fireEvent.pointerUp(canvas, { clientX: b.clientX + 4, clientY: b.clientY - 5, ...touch(1) })
}

const wallLabels = () => screen.queryAllByTestId(/^wall-label-/).map((el) => el.textContent)

describe('DrawRoomPage', () => {
  it('draws a 4 × 5 rectangle by touch, with live length, and closes on the start', () => {
    const canvas = renderPage()
    expect(canvas.dataset.phase).toBe('idle')

    // Wall 1, vertical 4 m, drawn with a shaky finger — live length shown while drawing.
    fireEvent.pointerDown(canvas, { ...px(-2500, -2000), ...touch(1) })
    fireEvent.pointerMove(canvas, { ...px(-2480, 0), ...touch(1) })
    expect(canvas.dataset.phase).toBe('drawing_wall')
    expect(screen.getByTestId('live-length').textContent).toBe('2.00 m')
    fireEvent.pointerMove(canvas, { ...px(-2530, 2000), ...touch(1) })
    expect(screen.getByTestId('live-length').textContent).toBe('4.00 m')
    fireEvent.pointerUp(canvas, { ...px(-2510, 2010), ...touch(1) })
    expect(wallLabels()).toEqual(['4.00 m'])
    expect(screen.queryByTestId('live-length')).toBeNull()

    swipe(canvas, px(-2500, 2000), px(2500, 2000))
    expect(wallLabels()).toEqual(['4.00 m', '5.00 m'])
    swipe(canvas, px(2500, 2000), px(2500, -2000))
    // Fourth wall released a few px off the start: snaps on and closes.
    swipe(canvas, px(2500, -2000), { clientX: px(-2500, -2000).clientX + 9, clientY: px(-2500, -2000).clientY + 6 })
    expect(canvas.dataset.phase).toBe('room_completed')
    expect(wallLabels()).toEqual(['4.00 m', '5.00 m', '4.00 m', '5.00 m'])
    expect(screen.getByTestId('area-label').textContent).toMatch(/^20\.0/)
    expect(screen.getByTestId('room-summary').textContent).toContain('20.0')
  })

  it('touch noise, a tap on the corner and a pinch add no corners', () => {
    const canvas = renderPage()
    swipe(canvas, px(0, -2000), px(0, 2000))
    expect(wallLabels()).toEqual(['4.00 m'])
    // Tap on the last corner with a ±4 px tremor.
    swipe(canvas, px(0, 2000), { clientX: px(0, 2000).clientX + 4, clientY: px(0, 2000).clientY - 3 }, 4)
    expect(wallLabels()).toEqual(['4.00 m'])
    // Two fingers: pinch. The first finger's wall is dropped.
    fireEvent.pointerDown(canvas, { ...px(0, 2000), ...touch(1) })
    fireEvent.pointerMove(canvas, { ...px(1500, 2000), ...touch(1) })
    fireEvent.pointerDown(canvas, { ...px(2500, 0), ...touch(2) })
    fireEvent.pointerMove(canvas, { ...px(3500, -500), ...touch(2) })
    fireEvent.pointerUp(canvas, { ...px(3500, -500), ...touch(2) })
    fireEvent.pointerUp(canvas, { ...px(1500, 2000), ...touch(1) })
    expect(wallLabels()).toEqual(['4.00 m'])
  })

  it('typing a length sets it exactly; undo/redo restore it', () => {
    const canvas = renderPage()
    swipe(canvas, px(0, -2000), px(0, 1700))
    expect(wallLabels()).toEqual(['3.70 m'])
    fireEvent.click(screen.getByTestId('wall-label-0'))
    const input = screen.getByTestId('length-input') as HTMLInputElement
    fireEvent.change(input, { target: { value: '4.00' } })
    fireEvent.click(screen.getByTestId('length-save'))
    expect(wallLabels()).toEqual(['4.00 m'])
    fireEvent.click(screen.getByRole('button', { name: 'Orqaga' }))
    expect(wallLabels()).toEqual(['3.70 m'])
    fireEvent.click(screen.getByRole('button', { name: 'Qaytarish' }))
    expect(wallLabels()).toEqual(['4.00 m'])
  })

  it('Delete asks first, then clears', () => {
    const canvas = renderPage()
    swipe(canvas, px(0, -2000), px(0, 2000))
    fireEvent.click(screen.getByRole('button', { name: "O'chirish" }))
    const dialog = screen.getByRole('dialog')
    expect(wallLabels()).toEqual(['4.00 m']) // not yet
    fireEvent.click(within(dialog).getByTestId('confirm-yes'))
    expect(wallLabels()).toEqual([])
    expect(canvas.dataset.phase).toBe('idle')
  })

  it('zoom buttons change the picture, not the lengths', () => {
    const canvas = renderPage()
    swipe(canvas, px(1000, -2000), px(1000, 2000))
    const before = screen.getByTestId('wall-label-0').style.left
    fireEvent.click(screen.getByRole('button', { name: 'Yaqinlashtirish' }))
    expect(screen.getByTestId('wall-label-0').style.left).not.toBe(before)
    expect(wallLabels()).toEqual(['4.00 m'])
  })

  it('an L-shaped room goes to the wizard as six W-walls, counter-clockwise, in metres', () => {
    const canvas = renderPage()
    const pts: [number, number][] = [[-3000, -2500], [3000, -2500], [3000, 0], [0, 0], [0, 2500], [-3000, 2500]]
    for (let i = 1; i < pts.length; i++) swipe(canvas, px(...pts[i - 1]), px(...pts[i]))
    swipe(canvas, px(...pts[5]), px(...pts[0]))
    expect(canvas.dataset.phase).toBe('room_completed')
    expect(wallLabels()).toEqual(['6.00 m', '2.50 m', '3.00 m', '2.50 m', '3.00 m', '5.00 m'])
    act(() => { fireEvent.click(screen.getByRole('button', { name: /Davom etish/ })) })
    expect(screen.getByTestId('wizard')).toBeInTheDocument()
    const g = useRoomStore.getState().geometry
    expect(g.walls.map((w) => w.id)).toEqual(['W1', 'W2', 'W3', 'W4', 'W5', 'W6'])
    expect(g.walls.map((w) => Math.round(w.length)).sort((a, b) => a - b)).toEqual([2500, 2500, 3000, 3000, 5000, 6000])
    expect(g.vertices).toHaveLength(6)
  })
})
