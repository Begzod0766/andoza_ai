/**
 * The chip as the flat's menu (owner's brief 2026-12-02, «B2»): in a flat of several rooms the
 * «Kvartira» toggle and the way to the other rooms join the room's kind in one menu, so the second
 * row at the top of the phone's 3D goes. A one-room project keeps only the kinds.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import { ROOM_TYPES } from '@/lib/roomType'
import { RoomTypeChip } from './RoomTypeChip'

vi.mock('@/lib/api', () => ({ updateRoom: vi.fn().mockResolvedValue({}) }))

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ name: 'Hammom', roomType: 'hammom' })
})

const openChip = () => fireEvent.click(screen.getByRole('button', { name: 'Xona turi: Hammom' }))

function flat(on = false) {
  return {
    on,
    toggle: vi.fn(),
    rooms: [{ id: 'r2', label: 'Xona 2' }, { id: 'r3', label: 'Xona 3' }],
    onOpenRoom: vi.fn(),
  }
}

describe('RoomTypeChip in a flat', () => {
  it('a one-room project lists only the kinds', () => {
    render(<RoomTypeChip roomId="r1" />)
    openChip()
    expect(screen.getAllByRole('option')).toHaveLength(ROOM_TYPES.length)
    expect(screen.queryByRole('button', { name: 'Butun kvartira' })).toBeNull()
    expect(screen.queryByText('Xona 2')).toBeNull()
  })

  it('a flat adds the whole-flat switch and the other rooms', () => {
    const f = flat(true)
    render(<RoomTypeChip roomId="r1" flat={f} />)
    openChip()
    expect(screen.getAllByRole('option')).toHaveLength(ROOM_TYPES.length)
    expect(screen.getByRole('button', { name: 'Butun kvartira' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Xona 2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Xona 3' })).toBeInTheDocument()
  })

  it('the switch turns the whole flat on and closes the menu', () => {
    const f = flat(false)
    render(<RoomTypeChip roomId="r1" flat={f} />)
    openChip()
    const sw = screen.getByRole('button', { name: 'Butun kvartira' })
    expect(sw).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(sw)
    expect(f.toggle).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Butun kvartira' })).toBeNull()
  })

  it('a room row opens that room', () => {
    const f = flat()
    render(<RoomTypeChip roomId="r1" flat={f} />)
    openChip()
    fireEvent.click(screen.getByRole('button', { name: 'Xona 3' }))
    expect(f.onOpenRoom).toHaveBeenCalledWith('r3')
    expect(screen.queryByRole('button', { name: 'Xona 3' })).toBeNull()
  })

  it('every row is at least 44 pt tall, and a long menu scrolls', () => {
    render(<RoomTypeChip roomId="r1" flat={flat()} />)
    openChip()
    for (const row of [...screen.getAllByRole('option'), screen.getByRole('button', { name: 'Butun kvartira' }), screen.getByRole('button', { name: 'Xona 2' })]) {
      expect(row.className).toContain('min-h-11')
    }
    expect(screen.getByTestId('room-chip-menu').className).toMatch(/overflow-y-auto/)
  })
})
