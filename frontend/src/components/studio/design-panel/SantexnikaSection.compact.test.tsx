/**
 * The plumbing panels made shorter (user's complaint 2026-11-23: "too many details and texts"):
 * no stage hint, no second "Jihozlar" title, no "N cm from the end" on the rows, × buttons a finger
 * can hit, and the hand point's form folded under «Qo'shimcha nuqta».
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen, fireEvent, within } from '@testing-library/react'
import { useFixtureSelection } from '@/features/studio/fixtureSelection'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'
import { SantexnikaSection } from './SantexnikaSection'

vi.mock('./ShopPickList', () => ({ ShopPickList: () => null }))

const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry, roomType: 'hammom', catalogFurniture: [] })
})

describe('SantexnikaSection: Jihozlar, short', () => {
  it('has no stage hint and names itself once', () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    expect(screen.queryByText(/kafel va poldan keyin/)).toBeNull()
    expect(screen.getAllByText('Jihozlar')).toHaveLength(1)
  })

  it('a rail and a machine row say what they are, not how far along the wall', () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    fireEvent.click(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" }))
    expect(screen.queryByText(/chetidan/)).toBeNull()
    expect(screen.getByRole('listitem', { name: 'Sochiq quritgich' })).toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: 'Kir yuvish mashinasi' })).toBeInTheDocument()
  })

  it('two rails are told apart by number', () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    expect(screen.getByRole('listitem', { name: 'Sochiq quritgich 1' })).toBeInTheDocument()
    expect(screen.getByRole('listitem', { name: 'Sochiq quritgich 2' })).toBeInTheDocument()
  })

  it('a row is the name and its ×: kind and size are on the card in the 3D (PR2)', () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    fireEvent.click(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" }))
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    expect(screen.queryByRole('button', { name: 'Suvli' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: "O'lchami" })).toBeNull()
    // Phone QA 2026-12-21 F3: each row takes its piece out with a ×, as the furniture list's rows do.
    expect(within(screen.getByRole('listitem', { name: 'Sochiq quritgich' })).getByRole('button', { name: 'Olib tashlash: Sochiq quritgich' })).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: 'Kir yuvish mashinasi' })).getByRole('button', { name: 'Olib tashlash: Kir yuvish mashinasi' })).toBeInTheDocument()
  })

  it("a row's × takes the rail out, and out of the selection (phone QA 2026-12-21 F3)", () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    fireEvent.click(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" }))
    const [rail] = useRoomStore.getState().towelRails
    act(() => useFixtureSelection.getState().select({ kind: 'rail', id: rail.id }))
    fireEvent.click(screen.getByRole('button', { name: 'Olib tashlash: Sochiq quritgich' }))
    expect(useRoomStore.getState().towelRails).toEqual([])
    expect(useFixtureSelection.getState().sel).toBeNull()
    expect(screen.queryByRole('listitem', { name: 'Sochiq quritgich' })).toBeNull()
    // The machine stays.
    expect(useRoomStore.getState().washers).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Olib tashlash: Kir yuvish mashinasi' }))
    expect(useRoomStore.getState().washers).toEqual([])
  })

  it("a row's × turns red under a mouse only: a phone keeps :hover on the row slid under the finger (QA after #618)", () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    for (const x of [screen.getByRole('button', { name: 'Olib tashlash: Sochiq quritgich 1' }), screen.getByRole('button', { name: 'Olib tashlash: Sochiq quritgich 2' })]) {
      const cls = x.className.split(/\s+/)
      expect(cls).toContain('[@media(hover:hover)]:hover:text-red-500')
      expect(cls).not.toContain('hover:text-red-500')
    }
  })
})

describe('SantexnikaSection: Quvurlar, short', () => {
  it('says the pipes draw themselves', () => {
    render(<SantexnikaSection part="quvurlar" bathroom />)
    expect(screen.getByText(/Quvurlar avtomatik ulanadi/)).toBeInTheDocument()
  })

  it("keeps the hand point's form folded until «Qo'shimcha nuqta» is tapped", () => {
    render(<SantexnikaSection part="quvurlar" bathroom />)
    expect(screen.queryByLabelText('Turi')).toBeNull()
    const open = screen.getByRole('button', { name: "Qo'shimcha nuqta" })
    expect(open).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(open)
    expect(open).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Turi')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /nuqta qo'shish/i })).toBeInTheDocument()
  })

  it('has no riser hint', () => {
    render(<SantexnikaSection part="quvurlar" bathroom />)
    expect(screen.queryByText(/stoyakni devor bo'ylab surish/i)).toBeNull()
  })
})
