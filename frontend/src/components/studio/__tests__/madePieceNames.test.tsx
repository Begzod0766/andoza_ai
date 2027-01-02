/**
 * A piece made on /mebel called after a plumbing fixture: the plumbing panels, the stage banner and the
 * bathroom's own 3D parts (screens, drains, boxes) read fixtures off the name, and read nothing off its.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { queryClient } from '@/lib/queryClient'
import { useRoomStore, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'
import { useNamedFurniture } from '@/hooks/useShownFurniture'
import { roomBoilerSpot } from '@/features/studio/fixtureClearance'
import { promptSceneFromStore, describePiece } from '@/lib/renderPrompt'
import { frameBoxSpots } from '@/lib/bathroomBoxes'
import { showerZones } from '@/lib/floorDrain'
import { screenedBaths, screenedShowers } from '@/lib/showerScreens'
import { FurnitureCard } from '@/features/studio/FurnitureCard'
import { FurnitureFitWarnings } from '../design-panel/FurnitureFitWarnings'
import { SantexnikaSection } from '../design-panel/SantexnikaSection'
import { RenderProducts } from '../RenderProducts'
import { StageBanner } from '../StageBanner'

vi.mock('../design-panel/ShopPickList', () => ({ ShopPickList: () => null }))

const geometry = { walls: ['A', 'B', 'C', 'D'].map((id, i) => ({ id, length: i % 2 ? 2000 : 2500, elements: [] })) } as unknown as RoomGeometry
const FIXTURES = ['Vanna', 'Dush', 'Osma unitaz', 'Rakovina']
/** An own model called so, standing with its back on wall A; `made` on /mebel or an import. */
function room(name: string, made: boolean) {
  const entry = {
    id: 'own', serverId: 'own', name, emoji: '', blobId: 'own', modelPath: 'blob:x', scale: 1, category: made ? 'shkaf' : 'boshqa',
    sizeM: { w: 1.6, d: 0.56, h: 0.72 }, ...(made ? { mebelPart: 'floor', version: 1, hasBase: true } : {}),
  } as UserFurnitureEntry
  useRoomStore.setState({ userFurniture: [entry], furniture: [{ id: 'f', furniture_id: 'own', name, x: 0, y: -700, rotation: 0 }] })
}
const st = () => useRoomStore.getState()

beforeEach(() => {
  st().resetRoom()
  useRoomStore.setState({ geometry, roomType: 'hammom', catalogFurniture: [], userFurniture: [], emptyMade: [], viewStage: 'full' })
})

describe('a made piece called after a fixture', () => {
  it.each(FIXTURES)('«%s» is not in the plumbing panel, an import is', (name) => {
    room(name, false)
    const first = render(<SantexnikaSection part="jihozlar" bathroom />)
    expect(screen.getAllByText(name).length).toBeGreaterThan(0)
    first.unmount()
    room(name, true)
    render(<SantexnikaSection part="jihozlar" bathroom />)
    expect(screen.queryAllByText(name)).toEqual([])
  })

  it.each(FIXTURES)('«%s» comes with Mebel, not Jihozlar', (name) => {
    useRoomStore.setState({ viewStage: 'pol' })
    room(name, false)
    const first = render(<StageBanner />)
    expect(screen.getByRole('status').textContent).toMatch(/santexnika/i)
    first.unmount()
    room(name, true)
    render(<StageBanner />)
    expect(screen.getByRole('status').textContent).not.toMatch(/santexnika/i)
    expect(screen.getByRole('status').textContent).toMatch(/mebel/i)
  })

  it.each(FIXTURES)('«%s» gets no screen, no drain and no box', (name) => {
    const drawn = () => {
      const { result, unmount } = renderHook(() => useNamedFurniture())
      const f = result.current
      unmount()
      return [...screenedBaths(f, []), ...screenedShowers(f, []), ...showerZones(f, []), ...frameBoxSpots(f, [], geometry)].length
    }
    room(name, false)
    expect(drawn()).toBe(name === 'Rakovina' ? 0 : name === 'Dush' ? 2 : 1)
    room(name, true)
    expect(drawn()).toBe(0)
  })

  it('leaves the wall to the towel rail and the water heater', () => {
    const at = (made: boolean) => {
      useRoomStore.setState({ towelRails: [], plumbingRiser: { wallId: 'A', positionMm: 300 } })
      room('Dush', made)
      st().addTowelRail()
      return [st().towelRails[0]?.wallId, st().towelRails[0]?.positionMm, roomBoilerSpot(st())?.wallId, roomBoilerSpot(st())?.positionMm]
    }
    useRoomStore.setState({ plumbingRiser: { wallId: 'A', positionMm: 300 }, towelRails: [] })
    st().addTowelRail()
    const bare = [st().towelRails[0]?.wallId, st().towelRails[0]?.positionMm, roomBoilerSpot(st())?.wallId, roomBoilerSpot(st())?.positionMm]
    expect(at(true)).toEqual(bare)
    expect(at(false)).not.toEqual(bare)
  })

  it('leaves the water heater its place by the riser', () => {
    useRoomStore.setState({ towelRails: [], plumbingRiser: { wallId: 'A', positionMm: 300 } })
    const bare = roomBoilerSpot(st())!
    const with_ = (made: boolean) => {
      room('Dush', made)
      // Across the very spot: wall A runs from x = -1250.
      useRoomStore.setState({ furniture: [{ ...st().furniture[0], x: bare.positionMm - 1250, y: -650 }] })
      return roomBoilerSpot(st())
    }
    expect(bare.wallId).toBe('A')
    expect(with_(true)).toEqual(bare)
    expect(with_(false)).not.toEqual(bare)
  })

  it('is cabinets to the render prompt, in no colour its name has', () => {
    const said = (made: boolean) => {
      room("Oq moyka osti", made)
      return describePiece(promptSceneFromStore(st(), {}).furniture[0])?.one
    }
    expect(said(true)).toBe('straight cabinet')
    expect(said(false)).not.toBe('straight cabinet')
  })

  it('keeps the same list while nothing changes', () => {
    room('Dush', true)
    const { result, rerender } = renderHook(() => useNamedFurniture())
    const before = result.current
    rerender()
    expect(result.current).toBe(before)
  })
})

describe('the name of a made piece, in another language', () => {
  afterEach(async () => { await i18n.changeLanguage('uz') })
  const text = (ui: React.ReactElement) => {
    const { container, unmount } = render(ui)
    const said = container.textContent
    unmount()
    return said
  }

  it("is the user's own on the card in 3D", async () => {
    await i18n.changeLanguage('ru')
    const card = <FurnitureCard name="Moyka osti" widthM={1.8} depthM={0.56} priceUzs={null} />
    room('Moyka osti', false)
    expect(text(card)).toContain('Раковина osti')
    room('Moyka osti', true)
    expect(text(card)).toContain('Moyka osti')
  })
  it('and in the warnings: out of the room, in a toilet, before the hatch', async () => {
    await i18n.changeLanguage('ru')
    const toilet = { id: 't', furniture_id: 'un', name: 'Unitaz', x: 0, y: -700, rotation: 0 }
    const shop = [{ id: 'un', name_uz: 'Unitaz', category: 'santexnika', footprint_w: 40, footprint_d: 60, height_cm: 80, placement: 'pol' }]
    const said = (made: boolean) => {
      room('Moyka osti', made)
      useRoomStore.setState({ plumbingRiser: { wallId: 'A', positionMm: 300 }, furniture: [{ ...st().furniture[0], x: -500, y: -900 }, toilet], catalogFurniture: shop } as never)
      return [text(<FurnitureFitWarnings />), text(<SantexnikaSection part="jihozlar" bathroom />)].join()
    }
    expect(said(false)).toContain('Раковина osti')
    const made = said(true)
    expect(made).not.toContain('Раковина osti')
    // Three lines, each in its words, and the toilet in the reader's.
    expect(made.match(/Moyka osti/g)!.length).toBeGreaterThanOrEqual(4)
    expect(made).toContain('Унитаз')
  })
})

describe('a made piece renamed and priced anew on /mebel', () => {
  it('is so in the line under a render', () => {
    room('Eski nom', true)
    useRoomStore.setState({
      furniture: [{ ...st().furniture[0], unitPriceUzs: 1_000_000 }],
      userFurniture: [{ ...st().userFurniture[0], name: 'Yangi nom', priceUzs: 7_654_321 }],
    })
    render(<QueryClientProvider client={queryClient}><RenderProducts pins={[]} selected="f" pick={() => {}} edited={() => {}} /></QueryClientProvider>)
    expect(screen.getByText('Yangi nom').parentElement!.textContent).toMatch(/7\D?654\D?321/)
  })
})
