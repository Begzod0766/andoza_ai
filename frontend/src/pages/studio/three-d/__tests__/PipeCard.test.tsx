/** The pipe card (spec 2026-11-24 § B): a tapped pipe's choices, each with what it changes in the estimate. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react'
import i18n from '@/i18n'
import { useRoomStore } from '@/store/roomStore'
import type { PlumbingPoint, RoomGeometry } from '@/store/types'
import type { PlumbingPrices } from '@/lib/pipeCost'
import { usePipeSelection, type PipeSel } from '@/features/studio/pipeSelection'
import money from '@/lib/__tests__/fixtures/pipeCost.json'

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui/Toast', () => ({ showToast: toast }))
const regrow = vi.hoisted(() => vi.fn())
vi.mock('@react-three/drei', () => ({ Html: ({ children }: any) => <div>{children}</div> }))
vi.mock('../usePipeGrow', () => ({ regrowPoints: regrow }))

import { PipeCardBody, floorSavesChase, pipeDeltaText, shortSum } from '../PipeCard'

const prices = money.prices as PlumbingPrices
// The pipeOptions room: 2500 × 2000, a door on D at 8000, the riser at D's start.
const geometry = {
  walls: (['A', 'B', 'C', 'D'] as const).map((id, i) => ({
    id, length: i % 2 ? 2000 : 2500, elements: id === 'D' ? [{ id: 'door', type: 'eshik', position: 650, width: 700 }] : [],
  })),
} as unknown as RoomGeometry
const pt = (id: string, kind: PlumbingPoint['kind'], wallId: string, positionMm: number, heightMm: number): PlumbingPoint =>
  ({ id, kind, diameterMm: kind === 'drain' ? 50 : 20, wallId, positionMm, heightMm })
const points = [pt('c1', 'cold', 'A', 1000, 550), pt('c2', 'cold', 'B', 500, 550), pt('d1', 'drain', 'A', 1000, 0), pt('d2', 'drain', 'B', 500, 0)]
const coldSel: PipeSel = { kind: 'cold', group: 'water', at: { wallId: 'B', positionMm: 1000 }, world: [0, 0.2, 0], key: 'trunk-cold-20-1000' }
const drainSel: PipeSel = { kind: 'drain', group: 'drain', at: { wallId: 'D', positionMm: 1000 }, world: [0, 0, 0], key: 'trunk-drain-50-7000' }

const ds = () => useRoomStore.getState().designState
const groupText = (n: number) => n.toLocaleString('uz-UZ')

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry, roomType: 'hammom', plumbing: points, plumbingRiser: { wallId: 'D', positionMm: 0 }, plumbingPrices: prices })
  usePipeSelection.getState().select(null)
  toast.mockClear()
  regrow.mockClear()
})
afterEach(() => { void i18n.changeLanguage('uz') })

describe('the pipe card', () => {
  it('titles the pipe with its group\'s length', () => {
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.getByText('Sovuq suv quvuri · 7.7 m')).toBeInTheDocument()
  })

  it('a water pipe the door holds: the note, no button; height and join still shown', () => {
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.getByText("Eshik sabab yo'l bitta")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Boshqa tomondan/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Polda' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Kollektor' })).toBeInTheDocument()
  })

  it('goes round the other way: one undoable write, the pipe grows again, a toast repeats the difference', () => {
    usePipeSelection.getState().select(drainSel)
    render(<PipeCardBody sel={drainSel} />)
    expect(screen.queryByRole('button', { name: 'Polda' })).toBeNull()
    const set = vi.spyOn(useRoomStore.getState(), 'setDesignState')
    useRoomStore.setState({ setDesignState: set })
    fireEvent.click(screen.getByRole('button', { name: "Boshqa tomondan aylanib o'tsin" }))
    expect(set).toHaveBeenCalledTimes(1)
    expect(set).toHaveBeenCalledWith({ pipeAvoid: { drain: drainSel.at } })
    expect(regrow).toHaveBeenCalledWith(['d1', 'd2'])
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast.mock.calls[0][0].title).toMatch(/^\+1\.\d m quvur, \+[\d\s  ]+ so'm$/)
    set.mockRestore()
  })

  it('writes the spot the options chose, not the tapped one (a tap on a point\'s place)', () => {
    const onNode: PipeSel = { ...drainSel, at: { wallId: 'A', positionMm: 1000 }, key: 'branch-d1' }
    render(<PipeCardBody sel={onNode} />)
    fireEvent.click(screen.getByRole('button', { name: "Boshqa tomondan aylanib o'tsin" }))
    expect(ds().pipeAvoid).toEqual({ drain: { wallId: 'A', positionMm: 999 } })
  })

  it('back to the first route removes the group\'s key, and the whole pipeAvoid when it empties', () => {
    useRoomStore.getState().setDesignState({ pipeAvoid: { drain: drainSel.at, water: coldSel.at } })
    const { unmount } = render(<PipeCardBody sel={drainSel} />)
    fireEvent.click(screen.getByRole('button', { name: "Avvalgi yo'lga qaytarish" }))
    expect(ds().pipeAvoid).toEqual({ water: coldSel.at })
    unmount()
    useRoomStore.getState().setDesignState({ pipeAvoid: { drain: drainSel.at } })
    render(<PipeCardBody sel={drainSel} />)
    fireEvent.click(screen.getByRole('button', { name: "Avvalgi yo'lga qaytarish" }))
    expect(ds().pipeAvoid).toBeUndefined()
  })

  it('height chips write waterTrunk; join chips write waterScheme', () => {
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.getByRole('button', { name: '20 sm' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '1 m' }))
    expect(ds().waterTrunk).toBe('high')
    expect(regrow).toHaveBeenCalledWith(['c1', 'c2'])
    fireEvent.click(screen.getByRole('button', { name: '20 sm' }))
    expect(ds().waterTrunk).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Kollektor' }))
    expect(ds().waterScheme).toBe('collector')
    fireEvent.click(screen.getByRole('button', { name: 'Troynik' }))
    expect(ds().waterScheme).toBeUndefined()
  })

  // The owner, 2026-11-29: only a short so'm under each choice, no metres; the estimate has the rest.
  it('each choice not in force shows its short so\'m: + neutral, − green, no metres', () => {
    useRoomStore.getState().setDesignState({ waterTrunk: 'high' })
    render(<PipeCardBody sel={coldSel} />)
    const back = screen.getByTestId('delta-height-default')
    expect(back.textContent).toMatch(/^−\d+ ming$/)
    expect(back.className).toContain('text-[#16A34A]')
    const collector = screen.getByTestId('delta-join-collector')
    expect(collector.textContent).toMatch(/^\+\d+(\.\d)? (ming|mln)$/)
    expect(collector.className).not.toContain('text-[#16A34A]')
    expect(screen.queryByTestId('delta-height-high')).toBeNull()
    expect(document.body.textContent).not.toMatch(/m quvur/)
  })

  it('a zero difference shows nothing under the choice', () => {
    // One cold point: its collector line is the tee trunk, so the metres match; with zero prices so does the money.
    const zero = JSON.parse(JSON.stringify(prices), (_k, v) => (typeof v === 'number' ? 0 : v)) as PlumbingPrices
    useRoomStore.setState({ plumbing: [pt('c1', 'cold', 'A', 1000, 550)], plumbingPrices: zero })
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.queryByTestId('delta-join-collector')).toBeNull()
  })

  it('no prices: nothing under the choices, and «Narx yuklanmadi»', () => {
    useRoomStore.setState({ plumbingPrices: null })
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.queryByTestId('delta-height-high')).toBeNull()
    expect(screen.getByText('Narx yuklanmadi')).toBeInTheDocument()
  })

  it('✕ closes it', () => {
    usePipeSelection.getState().select(coldSel)
    render(<PipeCardBody sel={coldSel} />)
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }))
    expect(usePipeSelection.getState().sel).toBeNull()
  })

  it('closes when its pipe is gone, or its spot is on no wall', () => {
    usePipeSelection.getState().select(coldSel)
    const { container } = render(<PipeCardBody sel={{ ...coldSel, at: { wallId: '', positionMm: 0 } }} />)
    expect(container.textContent).toBe('')
    expect(usePipeSelection.getState().sel).toBeNull()
  })

  it('ru and en titles', async () => {
    await i18n.changeLanguage('ru')
    const { unmount } = render(<PipeCardBody sel={drainSel} />)
    // The metre in Cyrillic, as everywhere else in Russian (phone QA 2026-11-29 rasm 30).
    expect(screen.getByText(/^Канализационная труба · [\d,]+ м$/)).toBeInTheDocument()
    unmount()
    await i18n.changeLanguage('en')
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.getByText('Cold water pipe · 7.7 m')).toBeInTheDocument()
  })
})

describe('pipeDeltaText on tiny changes', () => {
  const t = i18n.t.bind(i18n) as any
  it('metres only when the sum rounds to 0', () => {
    expect(pipeDeltaText({ m: 0.1, uzs: 0 }, t)).toBe('+0.1 m quvur')
  })
  it('nothing changes when both are 0', () => {
    expect(pipeDeltaText({ m: 0, uzs: 0 }, t)).toBe("Smeta o'zgarmaydi")
  })
})

/**
 * Phone QA #414 3a (2026-11-29): ✕, then another pipe at once, opened nothing (0/10 at ~0.15 s, 6/11 at ~0.4 s).
 * In iOS Safari the card's scroll box let iOS wait on a double tap: the ✕'s click came late or not at all, and a
 * late one closed the card just opened for the next pipe. The press on ✕ decides which card it closes.
 */
describe('✕ then another pipe within 0–500 ms', () => {
  const layerOn = { viewStage: 'quvurlar' as const, plumbingStage: true }
  const hotSel: PipeSel = { ...coldSel, kind: 'hot', key: 'trunk-hot-20-1000' }
  beforeEach(() => {
    useRoomStore.getState().resetRoom()
    useRoomStore.setState({ geometry, roomType: 'hammom', plumbing: [...points, pt('h1', 'hot', 'A', 1200, 550)], plumbingRiser: { wallId: 'D', positionMm: 0 },
      plumbingPrices: prices, ...layerOn, showPipeRuns: true })
    vi.useFakeTimers()
  })
  afterEach(() => { vi.useRealTimers(); cleanup(); usePipeSelection.getState().select(null) })

  for (const gap of [0, 50, 100, 150, 200, 300, 400, 500]) {
    it(`a late ✕ click does not close the card opened ${gap} ms after the ✕ press`, async () => {
      const { PipeCardSheet } = await import('../PipeCard')
      usePipeSelection.getState().select(coldSel)
      render(<PipeCardSheet />)
      const x = screen.getByRole('button', { name: 'Yopish' })
      fireEvent.pointerDown(x); fireEvent.pointerUp(x)
      act(() => { vi.advanceTimersByTime(gap) })
      act(() => { usePipeSelection.getState().select(hotSel) })   // the next pipe's tap
      act(() => { vi.advanceTimersByTime(Math.max(0, 350 - gap)) })
      fireEvent.click(screen.getByRole('button', { name: 'Yopish' })) // iOS hands the ✕ its click now
      expect(usePipeSelection.getState().sel).toBe(hotSel)
      expect(screen.getByText(/Issiq suv quvuri/)).toBeInTheDocument()
    })
  }

  it('a ✕ tap with nothing after it still closes', async () => {
    const { PipeCardSheet } = await import('../PipeCard')
    usePipeSelection.getState().select(coldSel)
    render(<PipeCardSheet />)
    const x = screen.getByRole('button', { name: 'Yopish' })
    fireEvent.pointerDown(x); fireEvent.pointerUp(x); fireEvent.click(x)
    expect(usePipeSelection.getState().sel).toBeNull()
  })

  it('the card takes its taps at once: no double-tap wait in its scroll box', async () => {
    const { PipeCardSheet } = await import('../PipeCard')
    usePipeSelection.getState().select(coldSel)
    render(<PipeCardSheet />)
    // touch-action stops at a scroll container: the body's «manipulation» does not reach inside the card.
    expect(screen.getByRole('dialog').style.touchAction).toBe('manipulation')
  })
})

describe('PipeCardSheet', () => {
  const layerOn = { viewStage: 'quvurlar' as const, plumbingStage: true }
  afterEach(() => { useRoomStore.getState().resetRoom(); usePipeSelection.getState().select(null) })

  it('renders nothing and clears the selection when the runs are off (layer on)', async () => {
    const { PipeCardSheet } = await import('../PipeCard')
    useRoomStore.setState({ ...layerOn, showPipeRuns: false })
    usePipeSelection.getState().select(coldSel)
    const { container } = render(<PipeCardSheet />)
    expect(container.innerHTML).toBe('')
    expect(usePipeSelection.getState().sel).toBeNull()
  })

  it('renders the card when the layer and the runs are both on', async () => {
    const { PipeCardSheet } = await import('../PipeCard')
    useRoomStore.setState({ ...layerOn, showPipeRuns: true })
    usePipeSelection.getState().select(coldSel)
    render(<PipeCardSheet />)
    expect(screen.getByText(/Sovuq suv quvuri/)).toBeInTheDocument()
    expect(usePipeSelection.getState().sel).toBe(coldSel)
  })

  it('is docked, under the open stage list (z 90) and over the 3D buttons (z 83)', async () => {
    const { PipeCardSheet, PIPE_SHEET_Z } = await import('../PipeCard')
    useRoomStore.setState({ ...layerOn, showPipeRuns: true })
    usePipeSelection.getState().select(coldSel)
    render(<PipeCardSheet />)
    const sheet = screen.getByRole('dialog').parentElement!
    expect(sheet.className).toMatch(/\bbottom-3\b/)
    expect(Number(sheet.style.zIndex)).toBe(PIPE_SHEET_Z)
    expect(PIPE_SHEET_Z).toBeGreaterThan(83)
    expect(PIPE_SHEET_Z).toBeLessThan(90)
  })
})

describe('pipeDeltaText without prices', () => {
  it('0 m is still metres, never «unchanged» (a join can cost money at 0 m)', () => {
    expect(pipeDeltaText({ m: 0, uzs: null }, i18n.t.bind(i18n) as any)).toBe('0.0 m quvur')
  })
})

describe('the floor note once «Polda» is picked', () => {
  beforeEach(() => {
    useRoomStore.getState().resetRoom()
    useRoomStore.setState({ geometry, roomType: 'hammom', plumbing: points, plumbingRiser: { wallId: 'D', positionMm: 0 }, plumbingPrices: prices })
  })
  afterEach(() => cleanup())
  // Phone QA 2026-11-29 (rasm 10): the note sat by the choice and went with the pick, so it was gone once it mattered.
  it('stays under the picked «Polda», pipes in the wall', () => {
    useRoomStore.getState().setDesignState({ waterTrunk: 'floor' })
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.getByTestId('note-height-floor')).toHaveTextContent("devor o'yilmaydi")
  })
  it('is not said with the pipes on the wall surface', () => {
    useRoomStore.getState().setDesignState({ waterTrunk: 'floor', pipesInWall: false })
    render(<PipeCardBody sel={coldSel} />)
    expect(screen.queryByTestId('note-height-floor')).toBeNull()
  })
})

describe('floorSavesChase', () => {
  // «Polda» +0.9 m yet −291 000 so'm on the phone: the floor trunk drops its wall chase. The card says so.
  it('only for more pipe at a lower price', () => {
    expect(floorSavesChase({ m: 0.9, uzs: -291000 })).toBe(true)
    expect(floorSavesChase({ m: -0.7, uzs: -202210 })).toBe(false)
    expect(floorSavesChase({ m: 0.9, uzs: 5000 })).toBe(false)
    expect(floorSavesChase({ m: 0.9, uzs: null })).toBe(false)
    expect(floorSavesChase('current')).toBe(false)
  })
})

describe('shortSum', () => {
  afterEach(async () => { await i18n.changeLanguage('uz') })
  it('uz: ming and mln, signed, nothing under 1 000', async () => {
    await i18n.changeLanguage('uz')
    expect(shortSum(282460)).toBe('+282 ming')
    expect(shortSum(-128000)).toBe('−128 ming')
    expect(shortSum(1249000)).toBe('+1.2 mln')
    expect(shortSum(2000000)).toBe('+2 mln')
    expect(shortSum(999600)).toBe('+1 mln')
    expect(shortSum(-1500)).toBe('−2 ming')
    expect(shortSum(999)).toBeNull()
    expect(shortSum(0)).toBeNull()
    expect(shortSum(null)).toBeNull()
  })
  it('ru: тыс. and млн with a comma; en: k and M', async () => {
    await i18n.changeLanguage('ru')
    expect(shortSum(282460)).toBe('+282 тыс.')
    expect(shortSum(-1249000)).toBe('−1,2 млн')
    await i18n.changeLanguage('en')
    expect(shortSum(282460)).toBe('+282k')
    expect(shortSum(1249000)).toBe('+1.2M')
  })
})
