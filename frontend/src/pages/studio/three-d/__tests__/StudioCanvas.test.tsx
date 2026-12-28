import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { StudioCanvas } from '../StudioCanvas'
import { movingDpr } from '../studioQuality'

vi.mock('@react-three/fiber', async () => {
  const { forwardRef } = await import('react')
  return {
    Canvas: forwardRef<HTMLCanvasElement, { dpr: number | number[] }>(({ dpr }, ref) =>
      <canvas ref={ref} data-dpr={JSON.stringify(dpr)} />),
  }
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('devicePixelRatio', 3)
  vi.stubGlobal('innerWidth', 390)
  vi.stubGlobal('innerHeight', 844)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(touch = true) {
  const view = render(<StudioCanvas touch={touch} adaptive dpr={[1, 2]} />)
  const canvas = view.container.querySelector('canvas')!
  Object.defineProperties(canvas, { clientWidth: { value: 390 }, clientHeight: { value: 844 } })
  const density = () => JSON.parse(canvas.dataset.dpr!)
  const pointer = (type: string, x: number, id = 1, target: EventTarget = canvas) => {
    const event = new MouseEvent('pointer' + type, { clientX: x, clientY: 25, bubbles: true, cancelable: true })
    Object.defineProperty(event, 'pointerId', { value: id })
    act(() => { target.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(false)
  }
  return { ...view, pointer, density }
}

it('uses the physical pixel area and existing quality ceiling during gestures', () => {
  expect(movingDpr([1, 2], 3, 390 * 844)).toBeCloseTo(1.4)
  expect(movingDpr([1, 1.5], 3, 390 * 844)).toBeCloseTo(1.05)
  expect(movingDpr([1, 2], 2, 1024 * 1366)).toBe(1)
  expect(movingDpr([1, 2], 1, 390 * 844)).toBe(1)
  expect(movingDpr(1, 3, 390 * 844)).toBe(0.8)
  expect(movingDpr([1, 2], 3, 0)).toBe(2)
})

it('leaves taps and fine pointer desktops at full quality', () => {
  const { pointer, density, unmount } = setup()
  pointer('down', 5)
  pointer('move', 9)
  pointer('up', 9)
  pointer('move', 200)
  expect(density()).toEqual([1, 2])
  unmount()
  vi.stubGlobal('innerWidth', 1440)
  vi.stubGlobal('innerHeight', 900)
  const desktop = setup(false)
  desktop.pointer('down', 5)
  desktop.pointer('move', 200)
  expect(desktop.density()).toEqual([1, 2])
})

it('keeps a captured multi-touch drag cheap and restores the latest tier after settling', () => {
  const { pointer, density, rerender } = setup()
  pointer('down', 15)
  pointer('down', 35, 2)
  pointer('move', 50, 2, window)
  expect(density()).toBeCloseTo(1.4)
  pointer('cancel', 50, 2)
  act(() => { vi.advanceTimersByTime(210) })
  pointer('move', 25)
  rerender(<StudioCanvas touch adaptive dpr={[1, 1.5]} />)
  expect(density()).toBeCloseTo(1.05)
  pointer('up', 25, 1, window)
  act(() => { vi.advanceTimersByTime(200) })
  expect(density()).toBeCloseTo(1.05)
  act(() => { vi.advanceTimersByTime(100) })
  expect(density()).toEqual([1, 1.5])
})

it('returns to full resolution on mode changes, interruption and cleanup', () => {
  const { pointer, density, rerender, unmount } = setup()
  pointer('down', 0)
  pointer('move', 18)
  expect(density()).toBeCloseTo(1.4)
  act(() => { window.dispatchEvent(new Event('blur')) })
  expect(density()).toEqual([1, 2])
  pointer('down', 0)
  pointer('move', 35)
  rerender(<StudioCanvas touch adaptive={false} dpr={1} />)
  expect(density()).toBe(1)
  pointer('down', 0)
  pointer('move', 45)
  expect(density()).toBe(1)
  rerender(<StudioCanvas touch adaptive dpr={[1, 2]} />)
  expect(density()).toEqual([1, 2])
  pointer('down', 0)
  pointer('move', 45)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('limits the first tablet allocation and restores detail for a smaller split view', () => {
  vi.stubGlobal('innerWidth', 1024)
  vi.stubGlobal('innerHeight', 1366)
  let resize: (width: number, height: number) => void
  const disconnect = vi.fn()
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: ResizeObserverCallback) {
      resize = (width, height) => act(() => cb([{ contentRect: { width, height } } as ResizeObserverEntry], this as unknown as ResizeObserver))
    }
    observe() {}
    disconnect = disconnect
  })
  const { density, pointer, unmount } = setup()
  expect(density()).toEqual([1, 1.125])
  resize!(0, 0)
  expect(density()).toEqual([1, 1.125])
  pointer('down', 10)
  pointer('move', 30)
  expect(density()).toBe(1)
  resize!(390, 844)
  pointer('up', 30)
  act(() => { vi.advanceTimersByTime(300) })
  expect(density()).toEqual([1, 2])
  unmount()
  expect(disconnect).toHaveBeenCalledOnce()
})
