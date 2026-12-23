/**
 * The new-room sheet: does it open, does the drawing follow the numbers, and
 * does it hand back what the user actually typed.
 *
 * The open/closed condition is tested because a sheet that silently fails to
 * appear is indistinguishable, from the user's side, from a button that does
 * nothing — and that is exactly the failure this feature can have.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { NewRoomSheet } from './NewRoomSheet'
import { NEW_ROOM_DEFAULT_MM, NEW_ROOM_LIMITS_MM } from '@/lib/newRoomFromWall'

const noop = () => {}

describe('NewRoomSheet', () => {
  it('shows nothing until a wall has asked for it', () => {
    const { container } = render(
      <NewRoomSheet isOpen={false} side="north" onClose={noop} onConfirm={noop} />,
    )
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('shows nothing when the wall had no side to offer', () => {
    // `wallSideOf` returns null for a wall it cannot place; opening a sheet
    // that cannot say where the room goes would be worse than not opening.
    const { container } = render(
      <NewRoomSheet isOpen side={null} onClose={noop} onConfirm={noop} />,
    )
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('opens for a wall that has one, and says which way it faces', () => {
    render(<NewRoomSheet isOpen side="east" onClose={noop} onConfirm={noop} />)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText(/sharq/)).toBeTruthy()
  })

  it('starts at the defaults, and at this room’s own ceiling', () => {
    render(<NewRoomSheet isOpen side="north" defaultHeightMm={3100} onClose={noop} onConfirm={noop} />)
    expect((screen.getByLabelText('Eni, mm') as HTMLInputElement).value)
      .toBe(String(NEW_ROOM_DEFAULT_MM.width))
    expect((screen.getByLabelText('Balandligi, mm') as HTMLInputElement).value).toBe('3100')
  })

  it('draws the room, and redraws it when a number changes', () => {
    const { container } = render(
      <NewRoomSheet isOpen side="north" onClose={noop} onConfirm={noop} />,
    )
    const before = [...container.querySelectorAll('polygon')].map((p) => p.getAttribute('points')).join('|')
    fireEvent.change(screen.getByLabelText('Eni, mm'), { target: { value: '9000' } })
    const after = [...container.querySelectorAll('polygon')].map((p) => p.getAttribute('points')).join('|')
    expect(before).not.toBe(after)
  })

  it('hands back the numbers that are on screen', () => {
    const onConfirm = vi.fn()
    render(<NewRoomSheet isOpen side="south" onClose={noop} onConfirm={onConfirm} />)
    fireEvent.change(screen.getByLabelText('Eni, mm'), { target: { value: '4200' } })
    fireEvent.change(screen.getByLabelText("Bo‘yi, mm"), { target: { value: '2600' } })
    fireEvent.click(screen.getByRole('button', { name: 'Yaratish' }))
    expect(onConfirm).toHaveBeenCalledWith({
      widthMm: 4200, depthMm: 2600,
      heightMm: NEW_ROOM_DEFAULT_MM.height,
      wallThicknessMm: NEW_ROOM_DEFAULT_MM.wallThickness,
    })
  })

  it('will not let a typed number out of range', () => {
    const onConfirm = vi.fn()
    render(<NewRoomSheet isOpen side="south" onClose={noop} onConfirm={onConfirm} />)
    fireEvent.change(screen.getByLabelText('Eni, mm'), { target: { value: '999999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Yaratish' }))
    expect(onConfirm.mock.calls[0][0].widthMm).toBe(NEW_ROOM_LIMITS_MM.width.max)
  })

  // QA J5 (2026-12-03): every keystroke was clamped on the spot, so typing
  // "4000" went 4 → 1200, and clearing the field jumped back to 1200 — on a
  // phone the number could only be set with ~35 taps of +/−.
  it('lets a number be typed digit by digit, without snapping mid-way', () => {
    const onConfirm = vi.fn()
    render(<NewRoomSheet isOpen side="south" onClose={noop} onConfirm={onConfirm} />)
    const input = screen.getByLabelText('Eni, mm') as HTMLInputElement
    fireEvent.focus(input)
    for (const typed of ['', '4', '40', '400', '4000']) {
      fireEvent.change(input, { target: { value: typed } })
      expect(input.value).toBe(typed)
    }
    fireEvent.blur(input)
    expect(input.value).toBe('4000')
    fireEvent.click(screen.getByRole('button', { name: 'Yaratish' }))
    expect(onConfirm.mock.calls[0][0].widthMm).toBe(4000)
  })

  it('pulls a too-small typed number up to the limit when the field is left', () => {
    render(<NewRoomSheet isOpen side="south" onClose={noop} onConfirm={noop} />)
    const input = screen.getByLabelText('Eni, mm') as HTMLInputElement
    fireEvent.change(input, { target: { value: '5' } })
    expect(input.value).toBe('5')
    fireEvent.blur(input)
    expect(input.value).toBe(String(NEW_ROOM_LIMITS_MM.width.min))
  })

  it('goes back to the last good number when the field is left empty', () => {
    render(<NewRoomSheet isOpen side="south" onClose={noop} onConfirm={noop} />)
    const input = screen.getByLabelText('Eni, mm') as HTMLInputElement
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(input.value).toBe(String(NEW_ROOM_DEFAULT_MM.width))
  })

  it('steps by 10 cm', () => {
    render(<NewRoomSheet isOpen side="north" onClose={noop} onConfirm={noop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Eni oshirish' }))
    expect((screen.getByLabelText('Eni, mm') as HTMLInputElement).value)
      .toBe(String(NEW_ROOM_DEFAULT_MM.width + 100))
  })

  it('backs out without creating anything', () => {
    const onClose = vi.fn()
    const onConfirm = vi.fn()
    render(<NewRoomSheet isOpen side="north" onClose={onClose} onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }))
    expect(onClose).toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('cannot be confirmed twice while the room is being made', () => {
    render(<NewRoomSheet isOpen side="north" busy onClose={noop} onConfirm={noop} />)
    expect((screen.getByRole('button', { name: /Yaratilmoqda/ }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('offers the wall between the two rooms, one door-depth by default', () => {
    render(<NewRoomSheet isOpen side="north" onClose={noop} onConfirm={noop} />)
    expect((screen.getByLabelText('Devor qalinligi, mm') as HTMLInputElement).value)
      .toBe(String(NEW_ROOM_DEFAULT_MM.wallThickness))
  })

  it('steps the wall in centimetres, not tenths of a metre', () => {
    // A room moves in 100 mm; a wall that did would go 100 -> 200, which is
    // not a thickness anyone picks.
    render(<NewRoomSheet isOpen side="north" onClose={noop} onConfirm={noop} />)
    fireEvent.click(screen.getByRole('button', { name: 'Devor qalinligi oshirish' }))
    expect((screen.getByLabelText('Devor qalinligi, mm') as HTMLInputElement).value)
      .toBe(String(NEW_ROOM_DEFAULT_MM.wallThickness + 10))
  })

  it('shows the name the room will get, and draws it beside the room it is added to', () => {
    render(
      <NewRoomSheet isOpen side="east" title="Yangi xona 3"
        current={{ widthMm: 4000, depthMm: 3000, heightMm: 2700 }} onClose={noop} onConfirm={noop} />,
    )
    expect(screen.getByDisplayValue('Yangi xona 3')).toBeTruthy()
    const svg = screen.getByTestId('new-room-pair')
    expect(svg.querySelector('[data-room="current"]')).toBeTruthy()
    const added = svg.querySelector('[data-room="added"]')!
    const before = added.querySelector('polygon')!.getAttribute('points')
    fireEvent.click(screen.getAllByRole('button', { name: /\+|increase|oshir/i })[0])
    expect(added.querySelector('polygon')!.getAttribute('points')).not.toBe(before)
  })

  it('writes the new room\'s numbers on the drawing, and they follow the fields', () => {
    render(
      <NewRoomSheet isOpen side="south" title="Yangi xona 1"
        current={{ widthMm: 4000, depthMm: 3000, heightMm: 2700 }} onClose={noop} onConfirm={noop} />,
    )
    const dimsText = () => screen.getByTestId('new-room-dims').textContent
    expect(dimsText()).toContain('3.5 m')
    const [width] = screen.getAllByRole('spinbutton')
    fireEvent.change(width, { target: { value: '5200' } })
    expect(dimsText()).toContain('5.2 m')
  })

  it('creates the room under the name typed over the title', () => {
    const onConfirm = vi.fn()
    render(
      <NewRoomSheet isOpen side="south" title="Yangi xona 2"
        current={{ widthMm: 4000, depthMm: 3000, heightMm: 2700 }} onClose={noop} onConfirm={onConfirm} />,
    )
    fireEvent.change(screen.getByDisplayValue('Yangi xona 2'), { target: { value: 'Mehmonxona katta' } })
    fireEvent.click(screen.getAllByRole('button').at(-1)!)
    expect(onConfirm.mock.calls[0][1]).toBe('Mehmonxona katta')
  })
})

it('sends the chosen type and preserves the custom name with visible units', () => {
  const onConfirm = vi.fn()
  render(<NewRoomSheet isOpen title="Test" side="south" onClose={noop} onConfirm={onConfirm} />)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'sinf' } })
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '101' } })
  expect(screen.getAllByText(/^mm · /)).toHaveLength(4)
  fireEvent.click(screen.getByRole('button', { name: 'Yaratish' }))
  expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({room_type:'sinf'}), '101')
})
