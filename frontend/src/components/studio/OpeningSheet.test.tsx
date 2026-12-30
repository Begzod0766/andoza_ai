/**
 * Holding a door or a window in the 3D opens its own bottom sheet (owner's design, 2026-12-09):
 * "Deraza · Devor C", the same width/height/sill steppers and limits as «Xona sozlamalari», and
 * «Ko'chirish» / «O'chirish» at the bottom. It writes through the same store action, so the 3D,
 * undo/redo and the estimate follow exactly as they do from the room settings.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import { OpeningSheet } from './OpeningSheet'

// The shop list has its own test (ShopOpeningPicker.test) and needs a query client.
vi.mock('./ShopOpeningPicker', () => ({ ShopOpeningPicker: () => null }))

function seed() {
  useRoomStore.getState().resetRoom()
  const g = useRoomStore.getState().geometry
  useRoomStore.setState({
    geometry: {
      ...g,
      walls: g.walls.map((w) => w.id === 'C'
        ? { ...w, elements: [{ id: 'w1', type: 'deraza' as const, width: 900, height: 1200, sill_height: 800, position: 500 }] }
        : w.id === 'B'
          ? { ...w, elements: [{ id: 'd1', type: 'eshik' as const, width: 900, height: 2100, sill_height: 0, position: 300 }] }
          : w),
    },
  })
  useRoomStore.temporal.getState().clear()
}

const el = (wallId: string, id: string) =>
  useRoomStore.getState().geometry.walls.find((w) => w.id === wallId)!.elements.find((e) => e.id === id)

beforeEach(seed)

describe('OpeningSheet', () => {
  it('renders nothing with no opening picked', () => {
    const { container } = render(<OpeningSheet sel={null} onClose={() => {}} onMove={() => {}} />)
    expect(container.querySelector('[data-testid="opening-sheet"]')?.className).toContain('translate-y-full')
  })

  it('names the window and its wall', () => {
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={() => {}} onMove={() => {}} />)
    expect(screen.getByRole('heading').textContent).toBe('Deraza · Devor C')
  })

  it('a window gets width, height and sill steppers that write to the store', () => {
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={() => {}} onMove={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Kenglik oshirish' }))
    expect(el('C', 'w1')!.width).toBe(1000)
    fireEvent.click(screen.getByRole('button', { name: 'Balandlik kamaytirish' }))
    expect(el('C', 'w1')!.height).toBe(1100)
    fireEvent.click(screen.getByRole('button', { name: 'Poldan balandlik oshirish' }))
    expect(el('C', 'w1')!.sill_height).toBe(900)
  })

  it('keeps the range visible and announces it for an invalid opening width', () => {
    const scroll = vi.fn()
    const old = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = scroll
    try {
      render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={() => {}} onMove={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: /900 mm/ }))
      const input = screen.getByRole('textbox')
      scroll.mockClear()
      fireEvent.change(input, { target: { value: '9000' } })
      expect(input).toHaveAccessibleDescription('400–3000')
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(el('C', 'w1')!.width).toBe(900)
    } finally {
      HTMLElement.prototype.scrollIntoView = old
    }
  })

  it('a change is one undo step', () => {
    // History is a leading-edge throttle on Date.now(): step past the seed's own write first.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 5000)
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={() => {}} onMove={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Kenglik oshirish' }))
    vi.useRealTimers()
    useRoomStore.temporal.getState().undo()
    expect(el('C', 'w1')!.width).toBe(900)
  })

  it('keeps to the room settings limits', () => {
    useRoomStore.getState().updateElement('C', 'w1', { width: 3000 })
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={() => {}} onMove={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Kenglik oshirish' }))
    expect(el('C', 'w1')!.width).toBe(3000)
  })

  it('a door has no sill stepper', () => {
    render(<OpeningSheet sel={{ wallId: 'B', elId: 'd1' }} onClose={() => {}} onMove={() => {}} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Eshik · Devor B')
    expect(screen.getByRole('heading', { level: 3, name: '3D eshiklar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Poldan balandlik/i })).toBeNull()
  })

  it('«Ko\'chirish» starts the move and closes the sheet', () => {
    const onMove = vi.fn(); const onClose = vi.fn()
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={onClose} onMove={onMove} />)
    fireEvent.click(screen.getByRole('button', { name: "Ko'chirish" }))
    expect(onMove).toHaveBeenCalledWith({ wallId: 'C', elId: 'w1' })
    expect(onClose).toHaveBeenCalled()
  })

  it('«O\'chirish» removes the opening and closes the sheet', () => {
    const onClose = vi.fn()
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={onClose} onMove={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: "O'chirish" }))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: "O'chirish" }))
    expect(el('C', 'w1')).toBeUndefined()
    expect(onClose).toHaveBeenCalled()
  })

  it('closes with ✕ and with a swipe down on its header', () => {
    const onClose = vi.fn()
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={onClose} onMove={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    const handle = screen.getByTestId('opening-sheet-handle')
    fireEvent.touchStart(handle, { touches: [{ clientY: 100 }] })
    fireEvent.touchEnd(handle, { changedTouches: [{ clientY: 200 }] })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('stays short enough to leave the opening in view', () => {
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={() => {}} onMove={() => {}} />)
    const sheet = screen.getByTestId('opening-sheet')
    expect(sheet.className).toMatch(/max-h-\[(4[0-5]|3\d)vh\]/)
    expect(sheet.className).not.toContain('inset-0')
  })

  it('closes itself when the opening is gone (an undo, a delete elsewhere)', () => {
    const onClose = vi.fn()
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={onClose} onMove={() => {}} />)
    act(() => { useRoomStore.getState().removeElement('C', 'w1') })
    expect(onClose).toHaveBeenCalled()
  })

  it('«Turi» names the current design and opens the ring of designs for this opening', () => {
    useRoomStore.getState().updateElement('B', 'd1', { styleId: 'p009' })
    const onPickStyle = vi.fn()
    render(<OpeningSheet sel={{ wallId: 'B', elId: 'd1' }} onClose={() => {}} onMove={() => {}} onPickStyle={onPickStyle} />)
    const turi = screen.getByRole('button', { name: /Turi/ })
    expect(turi.textContent).toContain('MY-P009')
    fireEvent.click(turi)
    expect(onPickStyle).toHaveBeenCalledWith({ wallId: 'B', elId: 'd1' })
  })

  it('a window\'s «Turi» names its window type', () => {
    render(<OpeningSheet sel={{ wallId: 'C', elId: 'w1' }} onClose={() => {}} onMove={() => {}} onPickStyle={() => {}} />)
    expect(screen.getByRole('button', { name: /Turi/ })).toBeTruthy()
  })
})

it('keeps the door angle after a geometry round trip and shows sliding travel', async () => {
  const { apiGeometryToStoreGeometry, storeGeometryToApiGeometry } = await import('@/lib/apiRoomGeometry')
  render(<OpeningSheet sel={{ wallId: 'B', elId: 'd1' }} onClose={() => {}} onMove={() => {}} />)
  fireEvent.change(screen.getByRole('slider'), { target: { value: '90' } })
  const restored = apiGeometryToStoreGeometry(storeGeometryToApiGeometry(useRoomStore.getState().geometry))!
  expect(restored.walls.find(w => w.id === 'B')!.elements[0].openAngle).toBe(90)
  act(() => useRoomStore.getState().updateElement('B', 'd1', { doorKind: 'sliding', openAngle: 55 }))
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '50%')
  act(() => useRoomStore.getState().updateElement('B', 'd1', { doorKind: 'opening' }))
  expect(screen.queryByRole('slider')).toBeNull()
})

it('edits exact millimetres and lets the user cancel deletion', () => {
  render(<OpeningSheet sel={{wallId:'C',elId:'w1'}} onClose={() => {}} onMove={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /900 mm/ }))
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value:'927' } })
  fireEvent.keyDown(input, { key:'Enter' })
  expect(el('C','w1')?.width).toBe(927)
  fireEvent.click(screen.getByRole('button', {name:"O'chirish"}))
  fireEvent.click(screen.getByRole('button', {name:/Bekor/}))
  expect(el('C','w1')).toBeDefined()
})
