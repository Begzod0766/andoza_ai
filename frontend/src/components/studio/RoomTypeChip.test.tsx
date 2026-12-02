import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import { effectiveRoomType } from '@/lib/roomType'
import { splitForRoom } from '@/lib/roomMenus'
import { RoomTypeChip } from './RoomTypeChip'

const updateRoom = vi.fn()
vi.mock('@/lib/api', () => ({ updateRoom: (...a: unknown[]) => updateRoom(...a) }))

beforeEach(() => {
  updateRoom.mockReset()
  updateRoom.mockResolvedValue({})
  useRoomStore.getState().resetRoom()
})

/** The wall ring's keys, as buildRadialItems has them in a room the table knows nothing about. */
const WALL = ['paint', 'oboy', 'wall-kafel', 'santexnika', 'elektr', 'window', 'door', 'new-room'].map((key) => ({ key }))
const wallFront = () => {
  const s = useRoomStore.getState()
  return splitForRoom(WALL, 'wall', effectiveRoomType(s.roomType, s.name)).front.map((it) => it.key)
}

describe('RoomTypeChip', () => {
  it('asks to choose a type, in the accent colour, when there is neither one nor a guess', () => {
    useRoomStore.setState({ name: 'Mening xonam', roomType: null })
    render(<RoomTypeChip roomId="room-9" />)
    const chip = screen.getByRole('button', { name: 'Xona turini tanlang' })
    expect(chip).toHaveTextContent('Xona turini tanlang')
    expect(chip.className).toContain('text-accent')
    expect(chip).toHaveAttribute('aria-expanded', 'false')
  })

  it("shows the room's own type", () => {
    useRoomStore.setState({ name: 'Mening xonam', roomType: 'mehmonxona' })
    render(<RoomTypeChip roomId="room-9" />)
    const chip = screen.getByRole('button', { name: 'Xona turi: Mehmonxona' })
    expect(chip).toHaveTextContent(/^Mehmonxona$/)
    expect(chip.className).not.toContain('text-accent')
  })

  it('marks the guess from the name as a guess', () => {
    useRoomStore.setState({ name: 'Vanna', roomType: null })
    render(<RoomTypeChip roomId="room-9" />)
    expect(screen.getByRole('button', { name: 'Xona turi: Hammom (taxmin)' })).toHaveTextContent(/Hammom\s*\(taxmin\)/)
  })

  it('picking a type from the list re-orders the menus at once and saves it', async () => {
    useRoomStore.setState({ name: 'Mening xonam', roomType: null })
    const before = wallFront()
    expect(before).toEqual(WALL.map((it) => it.key))
    const onOpenChange = vi.fn()
    render(<RoomTypeChip roomId="room-9" onOpenChange={onOpenChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Xona turini tanlang' }))
    expect(onOpenChange).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('option', { name: 'Hammom' }))
    expect(useRoomStore.getState().roomType).toBe('hammom')
    expect(wallFront()[0]).toBe('wall-kafel')
    expect(wallFront()).not.toContain('oboy')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    await waitFor(() => expect(updateRoom).toHaveBeenCalledWith('room-9', { room_type: 'hammom' }))
    expect(screen.getByRole('button', { name: 'Xona turi: Hammom' })).toBeInTheDocument()
  })

  it('marks the type in use in the list', () => {
    useRoomStore.setState({ name: 'Mening xonam', roomType: 'oshxona' })
    render(<RoomTypeChip roomId="room-9" />)
    fireEvent.click(screen.getByRole('button', { name: 'Xona turi: Oshxona' }))
    expect(screen.getByRole('option', { name: 'Oshxona' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('option')).toHaveLength(7)
  })

  it('keeps a draft room local', () => {
    useRoomStore.setState({ name: 'Mening xonam', roomType: null })
    render(<RoomTypeChip roomId={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Xona turini tanlang' }))
    fireEvent.click(screen.getByRole('option', { name: 'Balkon' }))
    expect(useRoomStore.getState().roomType).toBe('balkon')
    expect(updateRoom).not.toHaveBeenCalled()
  })

  it('closes on Escape and on a tap outside', () => {
    useRoomStore.setState({ name: 'Mening xonam', roomType: 'kabinet' })
    render(<RoomTypeChip roomId="room-9" />)
    const chip = screen.getByRole('button', { name: 'Xona turi: Kabinet' })
    fireEvent.click(chip)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    fireEvent.click(chip)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('puts the previous type back when saving fails', async () => {
    updateRoom.mockRejectedValue(new Error('500'))
    useRoomStore.setState({ name: 'Mening xonam', roomType: 'yotoqxona', roomId: 'room-9' })
    render(<RoomTypeChip roomId="room-9" />)
    fireEvent.click(screen.getByRole('button', { name: 'Xona turi: Yotoqxona' }))
    fireEvent.click(screen.getByRole('option', { name: 'Oshxona' }))
    await waitFor(() => expect(useRoomStore.getState().roomType).toBe('yotoqxona'))
  })
})
