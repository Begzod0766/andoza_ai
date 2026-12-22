import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import type { CatalogFurniture } from '@/lib/api'
import { roomModel } from '@/lib/aiDesignLayout'
import { SantexnikaSection } from './SantexnikaSection'
import { plumbingSummary, riserSpot, roomRiser } from '@/lib/plumbingRuns'
import { pipeScheme } from '@/lib/pipeScheme'
import { formatDecimal } from '@/lib/utils'

// The shop lists ask the server (react-query); here they are stand-ins that say which line they pick for.
vi.mock('./ShopPickList', () => ({
  ShopPickList: ({ smetaKey, title }: { smetaKey: string; title: string }) => <div data-testid={`pick-${smetaKey}`}>{title}</div>,
}))


const row = (id: string, name: string, w: number, d: number) =>
  ({ id, name_uz: name, category: 'boshqa', room_type: 'hammom', store_id: 's', store_name: 'H', placement: 'pol', price_uzs: 1, glb_url: 'x', thumbnail_url: null, footprint_w: w, footprint_d: d }) as CatalogFurniture

const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] }

function placeOn(id: string, furnitureId: string, wallId: string, d: number) {
  const w = roomModel(useRoomStore.getState().geometry).walls.find((x) => x.id === wallId)!
  const out = d / 2 + 0.04
  useRoomStore.getState().placeFurniture({ id, furniture_id: furnitureId, x: (w.midX + w.nx * out) * 1000, y: (w.midZ + w.nz * out) * 1000, rotation: Math.atan2(w.nx, w.nz) })
}

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry: geometry as never, roomType: 'hammom', catalogFurniture: [row('vanna', 'Vanna 1', 170, 70), row('rak', 'Rakovina 3', 41, 62)] })
})

describe('SantexnikaSection', () => {
  it("Jihozlar lists the room's fixtures; Quvurlar their points", () => {
    placeOn('tub', 'vanna', 'A', 0.7)
    const { unmount } = render(<SantexnikaSection part="jihozlar" />)
    expect(screen.getByText('Vanna 1')).toBeInTheDocument()
    unmount()
    render(<SantexnikaSection part="quvurlar" />)
    expect(screen.getAllByRole('listitem', { name: /kanalizatsiya|sovuq suv|issiq suv/i })).toHaveLength(3)
  })

  // Santexnika split in two (spec 2026-11-18): the pipes before the plaster, the fixtures after the floor.
  it('Quvurlar has the pipes and the fixtures they serve (QA 2026-11-18 #5): no rails, machines, heater, screens or fan', () => {
    placeOn('tub', 'vanna', 'A', 0.7)
    render(<SantexnikaSection part="quvurlar" bathroom />)
    expect(screen.getByRole('heading', { name: 'Quvurlar' })).toBeInTheDocument()
    expect(screen.getByText('Vanna 1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Kir yuvish mashinasi qo'shish" })).toBeNull()
    expect(screen.queryByLabelText('Suv isitgich (boyler)')).toBeNull()
    expect(screen.queryByText(/sochiq quritgich/i)).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /ventilyator/i })).toBeNull()
    expect(screen.getByLabelText("Asosiy quvur qaysi devorda?")).toBeInTheDocument()
    expect(screen.getByLabelText("Hisoblagich, filtr va bosimni sozlagich")).toBeInTheDocument()
  })
  it('Jihozlar has the fixtures only: no point form, riser, pipe switches or summary', () => {
    render(<SantexnikaSection part="jihozlar" bathroom />)
    expect(screen.getByRole('heading', { name: 'Jihozlar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /nuqta qo'shish/i })).toBeNull()
    expect(screen.queryByLabelText("Asosiy quvur qaysi devorda?")).toBeNull()
    expect(screen.queryByLabelText('Eski santexnikani olib tashlash')).toBeNull()
    expect(screen.queryByText(/Kanalizatsiya: \d+ nuqta/)).toBeNull()
    expect(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" })).toBeInTheDocument()
    expect(screen.getByLabelText('Suv isitgich (boyler)')).toBeInTheDocument()
  })

  it('adds a point by hand, with no fixture of its own', () => {
    render(<SantexnikaSection part="quvurlar" />)
    fireEvent.click(screen.getByRole('button', { name: "Qo'shimcha nuqta" }))
    fireEvent.change(screen.getByLabelText('Turi'), { target: { value: 'cold' } })
    fireEvent.change(screen.getByLabelText('Devor'), { target: { value: 'B' } })
    fireEvent.change(screen.getByLabelText('Balandligi, sm'), { target: { value: '90' } })
    fireEvent.click(screen.getByRole('button', { name: /nuqta qo'shish/i }))
    const pts = useRoomStore.getState().plumbing
    expect(pts).toHaveLength(1)
    expect(pts[0]).toMatchObject({ kind: 'cold', wallId: 'B', heightMm: 900 })
    expect(pts[0].fixtureId).toBeUndefined()
  })

  it('a hand point can be removed from its row', () => {
    useRoomStore.getState().addPlumbing({ id: 'wm', kind: 'drain', diameterMm: 50, wallId: 'C', positionMm: 500, heightMm: 500 })
    render(<SantexnikaSection part="quvurlar" />)
    const item = screen.getByRole('listitem', { name: /kanalizatsiya/i })
    fireEvent.click(within(item).getByRole('button', { name: /olib tashlash/i }))
    expect(useRoomStore.getState().plumbing).toEqual([])
  })

  it('sums the points up: drains and water, with pipe metres', () => {
    placeOn('tub', 'vanna', 'A', 0.7)
    render(<SantexnikaSection part="quvurlar" />)
    const s = useRoomStore.getState()
    const sum = plumbingSummary(s.geometry, s.plumbing, riserSpot(s.geometry))
    expect(screen.getByText(new RegExp(`Kanalizatsiya: ${sum.drain.points} nuqta`))).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`Suv: ${sum.water.points} nuqta`))).toBeInTheDocument()
  })

  it('its pipe metres are the pipe scheme\'s, the same the estimate prices (spec 2026-11-11)', () => {
    placeOn('tub', 'vanna', 'A', 0.7)
    placeOn('sink', 'rak', 'C', 0.62)
    render(<SantexnikaSection part="quvurlar" />)
    const s = useRoomStore.getState()
    const p = pipeScheme(s.geometry, riserSpot(s.geometry), s.plumbing).pipes
    const m = (mm: number) => formatDecimal(Math.round(mm / 1000 * 1.15 * 100) / 100, 1)
    const dm = m(p.drain_50.trunkMm + p.drain_50.branchMm + p.drain_110.trunkMm + p.drain_110.branchMm)
    const wm = m(p.water_20.trunkMm + p.water_20.branchMm)
    expect(screen.getByText(`Kanalizatsiya: 2 nuqta, ~${dm} m · Suv: 4 nuqta, ~${wm} m`)).toBeInTheDocument()
  })

  // The riser the user moves (2026-11-13).
  describe('the riser', () => {
    it('shows where it is: the door corner until one is set', () => {
      render(<SantexnikaSection part="quvurlar" />)
      const auto = riserSpot(useRoomStore.getState().geometry)
      expect(screen.getByRole('radio', { name: `Devor ${auto.wallId}` }).getAttribute('aria-checked')).toBe('true')
      expect((screen.getByLabelText("Devor boshidan masofa, sm") as HTMLInputElement).value).toBe(String(Math.round(auto.positionMm / 10)))
      expect(screen.getByRole('button', { name: /Avtomatik/ })).toBeDisabled()
    })
    it('a wall and a distance set it by hand; "Avtomatik" puts it back at the door corner', () => {
      render(<SantexnikaSection part="quvurlar" />)
      fireEvent.click(screen.getByRole('radio', { name: 'Devor C' }))
      expect(useRoomStore.getState().plumbingRiser?.wallId).toBe('C')
      fireEvent.change(screen.getByLabelText("Devor boshidan masofa, sm"), { target: { value: '120' } })
      fireEvent.blur(screen.getByLabelText("Devor boshidan masofa, sm"))
      expect(useRoomStore.getState().plumbingRiser).toEqual({ wallId: 'C', positionMm: 1200 })
      fireEvent.click(screen.getByRole('button', { name: /Avtomatik/ }))
      expect(useRoomStore.getState().plumbingRiser).toBeNull()
    })
    // Phone QA 2026-12-07 #4: the OS's native select in the sheet; the riser's wall is picked with chips.
    it('its wall is picked with chips, one per wall, not a native select', () => {
      render(<SantexnikaSection part="quvurlar" />)
      const group = screen.getByRole('radiogroup', { name: "Asosiy quvur qaysi devorda?" })
      expect(group.querySelectorAll('[role="radio"]').length).toBe(useRoomStore.getState().geometry.walls.length)
      expect(screen.queryByRole('combobox', { name: "Asosiy quvur qaysi devorda?" })).toBeNull()
    })
    it('a distance past the wall\'s end stops at its end', () => {
      render(<SantexnikaSection part="quvurlar" />)
      fireEvent.click(screen.getByRole('radio', { name: 'Devor B' }))
      fireEvent.change(screen.getByLabelText("Devor boshidan masofa, sm"), { target: { value: '999' } })
      fireEvent.blur(screen.getByLabelText("Devor boshidan masofa, sm"))
      expect(useRoomStore.getState().plumbingRiser).toEqual({ wallId: 'B', positionMm: 2000 })
    })
    it('the summary measures from the riser the user set', () => {
      placeOn('tub', 'vanna', 'A', 0.7)
      useRoomStore.getState().setPlumbingRiser({ wallId: 'C', positionMm: 1250 })
      render(<SantexnikaSection part="quvurlar" />)
      const s = useRoomStore.getState()
      const sum = plumbingSummary(s.geometry, s.plumbing, roomRiser(s.geometry, s.plumbingRiser))
      const auto = plumbingSummary(s.geometry, s.plumbing, riserSpot(s.geometry))
      expect(sum.water.m).not.toBe(auto.water.m)
      expect(screen.getByText(new RegExp(`Suv: 2 nuqta, ~${formatDecimal(sum.water.m, 1)} m`))).toBeInTheDocument()
    })
  })

  // Old plumbing out and pipes in the wall (2026-11-13): two switches, for the estimate.
  it('"remove the old plumbing" is off until ticked; "pipes in the wall" is on until unticked', () => {
    render(<SantexnikaSection part="quvurlar" />)
    const demolish = screen.getByLabelText('Eski santexnikani olib tashlash') as HTMLInputElement
    const inWall = screen.getByLabelText("Quvurlarni devor ichidan o'tkazish") as HTMLInputElement
    expect(demolish.checked).toBe(false)
    expect(inWall.checked).toBe(true)
    fireEvent.click(demolish)
    fireEvent.click(inWall)
    expect(useRoomStore.getState().designState.plumbingDemolition).toBe(true)
    expect(useRoomStore.getState().designState.pipesInWall).toBe(false)
    expect(useRoomStore.getState().isDirty).toBe(true)
  })
  it('"water heater" is off until ticked, in a bathroom and a kitchen (2026-11-13)', () => {
    render(<SantexnikaSection part="jihozlar" />)
    const heater = screen.getByLabelText('Suv isitgich (boyler)') as HTMLInputElement
    expect(heater.checked).toBe(false)
    fireEvent.click(heater)
    expect(useRoomStore.getState().designState.waterHeater).toBe(true)
  })
  it('both switches are in a kitchen too', () => {
    useRoomStore.setState({ roomType: 'oshxona' })
    render(<SantexnikaSection part="quvurlar" />)
    expect(screen.getByLabelText('Eski santexnikani olib tashlash')).toBeInTheDocument()
    expect(screen.getByLabelText("Quvurlarni devor ichidan o'tkazish")).toBeInTheDocument()
  })

  // A washing machine (spec 2026-11-13).
  describe('the washing machine', () => {
    it('is added from the panel, listed, its two points with it, and removed with them', () => {
      render(<><SantexnikaSection part="jihozlar" bathroom /><SantexnikaSection part="quvurlar" bathroom /></>)
      fireEvent.click(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" }))
      const s = useRoomStore.getState()
      expect(s.washers).toHaveLength(1)
      expect(screen.getAllByText('(mashinaniki)')).toHaveLength(2)
      expect(screen.getByRole('listitem', { name: /^Kir yuvish mashinasi/ })).toBeInTheDocument()
      act(() => useRoomStore.getState().removeWasher(s.washers[0].id))
      expect(useRoomStore.getState().washers).toEqual([])
      expect(screen.queryAllByText('(mashinaniki)')).toHaveLength(0)
    })
    it('its points raise the summary by one water and one drain point', () => {
      render(<><SantexnikaSection part="jihozlar" bathroom /><SantexnikaSection part="quvurlar" bathroom /></>)
      const before = screen.getByText(/Kanalizatsiya: \d+ nuqta/).textContent!
      fireEvent.click(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" }))
      const after = screen.getByText(/Kanalizatsiya: \d+ nuqta/).textContent!
      const n = (t: string, re: RegExp) => Number(re.exec(t)![1])
      expect(n(after, /Kanalizatsiya: (\d+)/)).toBe(n(before, /Kanalizatsiya: (\d+)/) + 1)
      expect(n(after, /Suv: (\d+)/)).toBe(n(before, /Suv: (\d+)/) + 1)
    })
    it('is offered in a kitchen too', () => {
      useRoomStore.setState({ roomType: 'oshxona' })
      render(<SantexnikaSection part="jihozlar" />)
      expect(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" })).toBeInTheDocument()
    })
    it('no room left: the panel says so', () => {
      useRoomStore.setState({ geometry: { walls: [] } as never })
      render(<SantexnikaSection part="jihozlar" bathroom />)
      fireEvent.click(screen.getByRole('button', { name: "Kir yuvish mashinasi qo'shish" }))
      expect(screen.getByRole('alert')).toHaveTextContent("Devorlarda kir yuvish mashinasi uchun joy yo'q.")
    })
  })

  // A floor drain for a shower with no tray (spec 2026-11-13).
  it('"shower with no tray" is shown only with a shower, unticked; ticking sets floorDrain', () => {
    const { unmount } = render(<SantexnikaSection part="quvurlar" bathroom />)
    expect(screen.queryByLabelText("Dush suvi poldan oqib ketadi")).toBeNull()
    unmount()
    useRoomStore.setState({ catalogFurniture: [...useRoomStore.getState().catalogFurniture, row('dush', 'Dush poddoni 90', 90, 90)] })
    placeOn('sh', 'dush', 'C', 0.9)
    render(<SantexnikaSection part="quvurlar" bathroom />)
    const box = screen.getByLabelText("Dush suvi poldan oqib ketadi") as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(useRoomStore.getState().designState.floorDrain).toBe(true)
  })

  it('"water inlet" is off until ticked; ticking sets waterInlet (2026-11-14)', () => {
    render(<SantexnikaSection part="quvurlar" />)
    const box = screen.getByLabelText("Hisoblagich, filtr va bosimni sozlagich") as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(useRoomStore.getState().designState.waterInlet).toBe(true)
  })

  it('in a kitchen, a sink brings its three points', () => {
    useRoomStore.setState({ roomType: 'oshxona' })
    placeOn('sink', 'rak', 'B', 0.62)
    render(<SantexnikaSection part="quvurlar" />)
    expect(screen.getAllByRole('listitem', { name: /kanalizatsiya|sovuq suv|issiq suv/i })).toHaveLength(3)
  })
})

describe('SantexnikaSection pipe runs toggle', () => {
  // Mobile QA 2026-11-09 #3 (user's call): on a phone the open panel hides half the 3D, so the runs
  // stay drawn after the panel closes, until the box is unticked.
  it('switches the pipe runs on, and they stay on after the panel closes until unticked', () => {
    placeOn('tub', 'vanna', 'A', 0.7)
    const { unmount } = render(<SantexnikaSection part="quvurlar" />)
    fireEvent.click(screen.getByRole('checkbox', { name: /quvurlarni 3D da ko'rsatish/i }))
    expect(useRoomStore.getState().showPipeRuns).toBe(true)
    unmount()
    expect(useRoomStore.getState().showPipeRuns).toBe(true)
  })
})

describe('SantexnikaSection on a phone (mobile QA 2026-11-09)', () => {
  it('#4: the height field scrolls into view when focused, above the keyboard', () => {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    render(<SantexnikaSection part="quvurlar" />)
    fireEvent.click(screen.getByRole('button', { name: "Qo'shimcha nuqta" }))
    fireEvent.focus(screen.getByLabelText('Balandligi, sm'))
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }))
  })

  it('#5: in English the fixtures read by what they are, the model number kept', async () => {
    const i18n = (await import('@/i18n')).default
    await i18n.changeLanguage('en')
    try {
      placeOn('tub', 'vanna', 'A', 0.7)
      render(<SantexnikaSection part="jihozlar" />)
      expect(screen.getByText('Bathtub 1')).toBeInTheDocument()
      expect(screen.queryByText('Vanna 1')).toBeNull()
    } finally { await i18n.changeLanguage('uz') }
  })

  it('#6: the add button says "Add a point" once, with no "+" in the words', async () => {
    const i18n = (await import('@/i18n')).default
    for (const lng of ['uz', 'ru', 'en']) expect(i18n.t('studio.santexnika.add', { lng })).not.toMatch(/^\+/)
  })
})

describe('the wall picker follows the room (review minor 2026-11-09)', () => {
  it('when the room\'s walls change under an open panel, a new point goes on a wall the room has', () => {
    render(<SantexnikaSection part="quvurlar" />)
    useRoomStore.setState({ geometry: { walls: [{ id: 'W1', length: 3000, elements: [] }, { id: 'W2', length: 2000, elements: [] }, { id: 'W3', length: 3000, elements: [] }] } as never })
    fireEvent.click(screen.getByRole('button', { name: "Qo'shimcha nuqta" }))
    fireEvent.click(screen.getByRole('button', { name: /nuqta qo'shish/i }))
    expect(useRoomStore.getState().plumbing.at(-1)!.wallId).toBe('W1')
  })
})
