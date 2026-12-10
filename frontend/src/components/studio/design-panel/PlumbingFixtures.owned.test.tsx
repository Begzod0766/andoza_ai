/** An owned («Sizniki») fixture taken out or swapped is listed dimmed with its status and a way back, never a × (final review I3). */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'
import { PlumbingFixtures } from './PlumbingFixtures'

const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry
const toilet = { id: 't', furniture_id: 'slug-t', name: 'Unitaz kompakt', x: 0, y: 0, rotation: 0, owned: true as const }

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry, roomType: 'hammom', catalogFurniture: [] })
})
afterEach(cleanup)

describe('PlumbingFixtures: owned fixtures', () => {
  it('a staying owned toilet has the usual ×', () => {
    useRoomStore.setState({ furniture: [toilet] })
    render(<PlumbingFixtures />)
    expect(screen.getByRole('button', { name: /olib tashlash|o'chirish|Unitaz/i })).toBeInTheDocument()
    expect(screen.queryByText('Olib tashlanadi', { exact: false })).toBeNull()
  })
  it('a removed owned toilet is dimmed with its status, no ×, and «Qoladi» brings it back', () => {
    useRoomStore.setState({ furniture: [{ ...toilet, removed: true }] })
    render(<PlumbingFixtures />)
    expect(screen.getByText(/Olib tashlanadi/)).toBeInTheDocument()
    expect(screen.queryByText('×')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Qoladi' }))
    expect(useRoomStore.getState().furniture[0].removed).toBeUndefined()
  })
})
