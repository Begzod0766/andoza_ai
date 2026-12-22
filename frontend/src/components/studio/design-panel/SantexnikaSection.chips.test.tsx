import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import { SantexnikaSection } from './SantexnikaSection'

vi.mock('./ShopPickList', () => ({ ShopPickList: () => null }))

const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] }

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry: geometry as never, roomType: 'hammom', catalogFurniture: [] })
})

// 2026-12-08: «Suv tarmog'i» was the last native select in Quvurlar; the OS picker is oversized on the phone.
describe('SantexnikaSection water scheme', () => {
  it('is a two-option segmented control, not a select, and writes waterScheme', () => {
    render(<SantexnikaSection part="quvurlar" bathroom />)
    expect(screen.queryByRole('combobox', { name: "Suv tarmog'i" })).toBeNull()
    const group = screen.getByRole('tablist', { name: "Suv tarmog'i" })
    const tee = screen.getByRole('tab', { name: "Ketma-ket" })
    const collector = screen.getByRole('tab', { name: "Alohida" })
    expect(group).toContainElement(tee)
    expect(tee).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Nuqtalar ketma-ket ulanadi')).toBeInTheDocument()

    fireEvent.click(collector)
    expect(useRoomStore.getState().designState.waterScheme).toBe('collector')
    expect(screen.getByRole('tab', { name: "Alohida" })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Har nuqtaga alohida quvur')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: "Ketma-ket" }))
    expect(useRoomStore.getState().designState.waterScheme).toBeUndefined()
  })
})
