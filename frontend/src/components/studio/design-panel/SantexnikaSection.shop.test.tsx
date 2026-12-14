/** The shop's plumbing parts in the plumbing panel (seller catalogue step 5, 2026-12-14): a pick list
 *  for each part the room's estimate prices, the heater, the collector and the inlet parts; a picked
 *  towel rail's colour is kept for the 3D rail. */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'
import { SantexnikaSection } from './SantexnikaSection'

// The shop lists ask the server (react-query); here they are stand-ins that say which line they pick for,
// with a button that picks a product of a given colour.
vi.mock('./ShopPickList', () => ({
  ShopPickList: ({ smetaKey, title, onPick }: { smetaKey: string; title: string; onPick?: (p: unknown) => void }) => (
    <div data-testid={`pick-${smetaKey}`}>
      {title}
      <button onClick={() => onPick?.({ id: 'm1', color_hex: '#1F1F1F' })}>pick-{smetaKey}</button>
      <button onClick={() => onPick?.(null)}>clear-{smetaKey}</button>
    </div>
  ),
}))

const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry
const piece = (id: string, name: string) => ({ id, furniture_id: `slug-${id}`, name, x: 0, y: 0, z: 0, rotation: 0 })
// The building materials' lists (seller catalogue step 7) are always there in a bathroom: left out here.
const BUILDING = ['pick-silikon', 'pick-gidro_mastika', 'pick-gidro_lenta']
const lists = () => screen.queryAllByTestId(/^pick-/).map((el) => el.dataset.testid).filter((id) => !BUILDING.includes(id!))

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry, roomType: 'hammom', catalogFurniture: [] })
})

describe('SantexnikaSection: shop plumbing parts', () => {
  it("offers the shops' silicone and, in a bathroom, the waterproofing mastic and tape (step 7)", () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    for (const id of BUILDING) expect(screen.getByTestId(id)).toBeInTheDocument()
  })

  it('lists nothing for a room with no fixtures', () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    expect(lists()).toEqual([])
  })

  it("lists the parts of the placed fixtures, titled by the part", () => {
    useRoomStore.setState({ furniture: [piece('a', 'Rakovina 3'), piece('b', 'Osma unitaz')] as never })
    render(<SantexnikaSection part="jihozlar" bathroom />)
    expect(lists()).toEqual(['pick-smesitel_rakovina', 'pick-sifon_rakovina', 'pick-podvodka', 'pick-installyatsiya'])
    expect(screen.getByTestId('pick-smesitel_rakovina')).toHaveTextContent('Do\'kondan: Rakovina smesiteli')
  })

  it('the heater list only with the water heater on', () => {
    useRoomStore.setState({ designState: { ...useRoomStore.getState().designState, waterHeater: true } })
    render(<SantexnikaSection part="jihozlar" bathroom />)
    expect(lists()).toEqual(['pick-boyler'])
  })

  it('the collector and the inlet parts in the pipes stage, with their switches on', () => {
    useRoomStore.setState({ designState: { ...useRoomStore.getState().designState, waterScheme: 'collector', waterInlet: true } })
    render(<SantexnikaSection part="quvurlar" bathroom />)
    expect(lists()).toEqual(['pick-kollektor', 'pick-hisoblagich_suv', 'pick-filtr_suv', 'pick-reduktor', 'pick-klapan_teskari'])
  })

  it("a picked rail's colour is kept for the 3D rails of its kind, and cleared with the pick", () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    fireEvent.click(screen.getByRole('button', { name: "Sochiq quritgich qo'shish" }))
    fireEvent.click(screen.getByRole('button', { name: 'pick-sochiq_quritgich' }))
    expect(useRoomStore.getState().designState.railColors).toEqual({ water: '#1F1F1F' })
    fireEvent.click(screen.getByRole('button', { name: 'clear-sochiq_quritgich' }))
    expect(useRoomStore.getState().designState.railColors).toEqual({})
  })
})
