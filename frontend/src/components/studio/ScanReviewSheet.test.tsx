/**
 * The scan review sheet (spec 2026-12-09, «Sizniki»): on the first Studio visit after a scan it lists
 * what the scan found with the proposed catalog model; «Xonaga qo'shish» adds the ticked ones as owned
 * pieces, «Keyinroq» only records the answer. Owned pieces get their three choices in «Sizniki».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { useRoomStore } from '@/store/roomStore'
import type { FinishAnalysis, RoomScan, ScanMatchItem, ScanCatalogPick } from '@/lib/api/rooms'
import { ScanReviewSheet } from './ScanReviewSheet'
import { fromAnalysis } from '@/lib/existingFinish'

const getScanMatches = vi.fn()
const markScanReviewed = vi.fn()
const markFinishReviewed = vi.fn()

vi.mock('@/lib/api/rooms', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/rooms')>()),
  getScanMatches: (...a: unknown[]) => getScanMatches(...a),
  markScanReviewed: (...a: unknown[]) => markScanReviewed(...a),
  markFinishReviewed: (...a: unknown[]) => markFinishReviewed(...a),
}))

const pick = (id: string, name: string, extra: Partial<ScanCatalogPick> = {}): ScanCatalogPick => ({
  furniture_id: id, name, category: 'divan', placement: 'pol', footprint_w: 2.1, footprint_d: 0.9,
  height_cm: 80, price_uzs: 1000, thumbnail_url: null, ...extra,
})

const item = (over: Partial<ScanMatchItem>): ScanMatchItem => ({
  index: 0, category: 'sofa', kind: 'furniture', label: 'Divan', size_m: { width: 2.1, depth: 0.9, height: 0.8 },
  confidence: 'high', default_checked: true, size_differs: false, x_mm: 1000, y_mm: 1500, rotation: 0,
  scale: null, wall_id: null, position_mm: null, match: pick('sofa-a', 'Divan A'), alternatives: [], ...over,
})

const ITEMS: ScanMatchItem[] = [
  item({ index: 0, alternatives: [pick('sofa-b', 'Divan B', { thumbnail_url: 'https://x/b.png' })] }),
  item({ index: 1, category: 'chair', label: 'Stul', size_m: { width: 0.5, depth: 0.5, height: 0.9 },
    confidence: 'low', default_checked: false, match: pick('chair-a', 'Stul A') }),
  item({ index: 2, category: 'other', kind: 'unrecognised', label: 'Noma\'lum', default_checked: false, match: null }),
]

const scan = (over: Partial<RoomScan> = {}): RoomScan => ({
  source: 'lidar', roomplan_version: '1', scanned_at: '2026-12-09', usdz_path: 'x', glb_path: null,
  object_count: 3, objects: [{ category: 'sofa', x: 1, y: 1, width: 2, depth: 1, height: 1, rotation: 0, confidence: 'high' }],
  ...over,
})

function Harness({ s = scan(), onReplace = () => {} }: { s?: RoomScan; onReplace?: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>menu-row</button>
      <ScanReviewSheet roomId="r1" scan={s} open={open} onOpenChange={setOpen} canAutoOpen onReplaceFurniture={onReplace} />
    </>
  )
}

function renderSheet(props: Parameters<typeof Harness>[0] = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><Harness {...props} /></QueryClientProvider>)
}

const sheet = () => screen.getByTestId('scan-review-sheet')

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  getScanMatches.mockReset().mockResolvedValue({ review_done: false, items: ITEMS })
  markScanReviewed.mockReset().mockResolvedValue({ review_done: true, stage: 'tayyor' })
  markFinishReviewed.mockReset().mockResolvedValue({ finish_review_done: true })
})

const ANALYSIS: FinishAnalysis = {
  source: 'photos', analyzed_at: '2026-12-10T10:00:00Z',
  walls: { ALL: { kind: 'paint', color: '#EEEEEE', confidence: 0.9 } },
  floor: { type: 'laminate', color: '#A07850', confidence: 0.8 },
}
const noObjects = { object_count: 0, objects: [] }

describe('ScanReviewSheet', () => {
  it('opens with the found items, low confidence unticked', async () => {
    renderSheet()
    await screen.findByText('Divan · 2.1 m')
    expect(sheet().className).toContain('translate-y-0')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Skanerda topildi')
    expect(getScanMatches).toHaveBeenCalledWith('r1')
    expect((screen.getByRole('checkbox', { name: 'Divan' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('checkbox', { name: 'Stul' }) as HTMLInputElement).checked).toBe(false)
    expect(screen.getByRole('button', { name: "Xonaga qo'shish (1)" })).toBeTruthy()
  })

  it("Xonaga qo'shish imports ticked items and marks reviewed (imported=true)", async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Stul' }))
    fireEvent.click(screen.getByRole('button', { name: "Xonaga qo'shish (2)" }))
    const f = useRoomStore.getState().furniture
    expect(f.map((x) => x.furniture_id).sort()).toEqual(['chair-a', 'sofa-a'])
    expect(f.every((x) => x.owned === true)).toBe(true)
    await waitFor(() => expect(markScanReviewed).toHaveBeenCalledWith('r1', true))
    await waitFor(() => expect(sheet().className).toContain('translate-y-full'))
  })

  it('Keyinroq marks reviewed with imported=false and imports nothing', async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Keyinroq' }))
    await waitFor(() => expect(markScanReviewed).toHaveBeenCalledWith('r1', false))
    expect(useRoomStore.getState().furniture).toHaveLength(0)
    await waitFor(() => expect(sheet().className).toContain('translate-y-full'))
  })

  it('a scanned washer can be marked a dishwasher before it is added (M-e)', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [
      item({ index: 4, category: 'washer', kind: 'washer', label: 'Kir yuvish mashinasi', match: null, wall_id: 'A', position_mm: 800,
        size_m: { width: 0.6, depth: 0.6, height: 0.85 } }),
    ] })
    renderSheet()
    const line = (await screen.findByRole('checkbox')).closest('li')!
    const laundry = within(line).getByRole('button', { name: 'Kir yuvish' })
    const dishes = within(line).getByRole('button', { name: 'Idish yuvish' })
    expect(laundry.getAttribute('aria-pressed')).toBe('true')
    expect(dishes.className).toContain('h-11')
    fireEvent.click(dishes)
    expect(dishes.getAttribute('aria-pressed')).toBe('true')
    expect(within(line).getByText(/Idish yuvish mashinasi/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: "Xonaga qo'shish (1)" }))
    expect(useRoomStore.getState().washers).toEqual([
      { id: expect.any(String), wallId: 'A', positionMm: 800, owned: true, scanIndex: 4, kind: 'dishwasher', widthMm: 600 },
    ])
  })

  it('unrecognised line has no checkbox', async () => {
    renderSheet()
    const line = (await screen.findByText('tanilmadi')).closest('li')!
    expect(within(line).queryByRole('checkbox')).toBeNull()
    expect(within(line).queryByRole('button')).toBeNull()
  })

  it('tapping the model name opens the other models inline and swaps the pick', async () => {
    renderSheet()
    const line = (await screen.findByText('Divan · 2.1 m')).closest('li')!
    const toggle = within(line).getByRole('button', { name: 'Modelni almashtirish: Divan A' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(within(line).getByRole('button', { name: 'Divan B' }))
    fireEvent.click(screen.getByRole('button', { name: "Xonaga qo'shish (1)" }))
    expect(useRoomStore.getState().furniture.map((x) => x.furniture_id)).toEqual(['sofa-b'])
  })

  it('names a scanned piece by the subtype RoomPlan saw (round table, corner sofa)', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [
      item({ index: 0, subtype: 'corner_sofa', label: 'Burchakli divan' }),
      item({ index: 1, category: 'table', subtype: 'round_table', label: 'Dumaloq stol',
        size_m: { width: 1.1, depth: 1.1, height: 0.75 }, match: pick('t', 'Stol T') }),
      item({ index: 2, category: 'chair', subtype: 'no_such_kind', label: 'Stul',
        size_m: { width: 0.5, depth: 0.5, height: 0.9 }, match: pick('c', 'Stul C') }),
    ] })
    renderSheet()
    await screen.findByText('Burchakli divan · 2.1 m')
    expect(screen.getByText('Dumaloq stol · 1.1 m')).toBeTruthy()
    // An unknown subtype from a newer server falls back to the category name.
    expect(screen.getByText('Stul · 0.5 m')).toBeTruthy()
  })

  it('unticking a line leaves it out and greys it (no separate remove button)', async () => {
    renderSheet()
    const line = (await screen.findByText('Divan · 2.1 m')).closest('li')!
    expect(within(line).queryByRole('button', { name: "O'chirish" })).toBeNull()
    fireEvent.click(within(line).getByRole('checkbox', { name: 'Divan' }))
    expect((within(line).getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
    expect(line.className).toContain('opacity-60')
    expect(screen.getByRole('button', { name: "Xonaga qo'shish (0)" })).toHaveProperty('disabled', true)
  })

  it('does not auto-open when review_done', () => {
    renderSheet({ s: scan({ review_done: true }) })
    expect(sheet().className).toContain('translate-y-full')
    expect(getScanMatches).not.toHaveBeenCalled()
  })

  it('already-imported scan indices are not offered again', async () => {
    useRoomStore.setState({ furniture: [{ id: 'f0', furniture_id: 'sofa-a', x: 1, y: 1, rotation: 0, owned: true, scanIndex: 0 }] })
    renderSheet()
    await screen.findByText('Stul · 0.5 m')
    expect(screen.queryByText('Divan · 2.1 m')).toBeNull()
  })

  it('✕ on the first-visit sheet marks it reviewed, even with everything already imported', async () => {
    useRoomStore.setState({ furniture: [0, 1, 2].map((i) => ({ id: `f${i}`, furniture_id: 'x', x: 1, y: 1, rotation: 0, owned: true as const, scanIndex: i })) })
    renderSheet()
    await screen.findByRole('region', { name: 'Sizniki' })
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }))
    await waitFor(() => expect(markScanReviewed).toHaveBeenCalledWith('r1', false))
    expect(sheet().className).toContain('translate-y-full')
  })

  it('✕ on a sheet opened from the ⋮ row only closes it', async () => {
    renderSheet({ s: scan({ review_done: true }) })
    fireEvent.click(screen.getByRole('button', { name: 'menu-row' }))
    await screen.findByText('Divan · 2.1 m')
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }))
    expect(sheet().className).toContain('translate-y-full')
    expect(markScanReviewed).not.toHaveBeenCalled()
  })

  it('owned section lists items with three choices', async () => {
    const onReplace = vi.fn()
    useRoomStore.setState({
      furniture: [{ id: 'f0', furniture_id: 'sofa-a', x: 1, y: 1, rotation: 0, owned: true, scanIndex: 0, name: 'Divan A' }],
      washers: [{ id: 'w0', wallId: 'A', positionMm: 500, owned: true, scanIndex: 5 }],
    })
    renderSheet({ onReplace })
    const owned = await screen.findByRole('region', { name: 'Sizniki' })
    const sofa = within(owned).getByText('Divan A').closest('li')!
    for (const n of ['Qoladi', 'Almashtiriladi', 'Olib tashlanadi']) within(sofa).getByRole('button', { name: n })
    expect(within(sofa).getByRole('button', { name: 'Qoladi' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(within(sofa).getByRole('button', { name: 'Olib tashlanadi' }))
    expect(useRoomStore.getState().furniture[0].removed).toBe(true)
    fireEvent.click(within(sofa).getByRole('button', { name: 'Qoladi' }))
    expect(useRoomStore.getState().furniture[0].removed).toBeUndefined()
    fireEvent.click(within(sofa).getByRole('button', { name: 'Almashtiriladi' }))
    expect(onReplace).toHaveBeenCalledWith('f0')

    const washer = within(owned).getByText('Kir yuvish mashinasi').closest('li')!
    fireEvent.click(within(washer).getByRole('button', { name: 'Almashtiriladi' }))
    expect(useRoomStore.getState().washers.find((w) => w.id === 'w0')!.replacedBy).toBeTruthy()
  })

  it('opens by itself with an analysis and no objects', async () => {
    renderSheet({ s: scan({ ...noObjects, finish_analysis: ANALYSIS }) })
    await screen.findByRole('heading', { name: 'Devor, pol va ship' })
    expect(sheet().className).toContain('translate-y-0')
    expect(getScanMatches).not.toHaveBeenCalled()
  })

  it('does not open by itself once the finish is reviewed', () => {
    renderSheet({ s: scan({ ...noObjects, finish_analysis: ANALYSIS, finish_review_done: true }) })
    expect(sheet().className).toContain('translate-y-full')
  })

  it('opens again when an analysis arrives after the furniture review', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ui = (s: RoomScan) => <QueryClientProvider client={qc}><Harness s={s} /></QueryClientProvider>
    const { rerender } = render(ui(scan({ review_done: true })))
    expect(sheet().className).toContain('translate-y-full')
    rerender(ui(scan({ review_done: true, finish_analysis: ANALYSIS })))
    await screen.findByRole('heading', { name: 'Devor, pol va ship' })
    expect(sheet().className).toContain('translate-y-0')
  })

  it('✕ on a self-opened finish sheet marks the finish reviewed (not the furniture)', async () => {
    renderSheet({ s: scan({ ...noObjects, finish_analysis: ANALYSIS }) })
    await screen.findByRole('heading', { name: 'Devor, pol va ship' })
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }))
    await waitFor(() => expect(markFinishReviewed).toHaveBeenCalledWith('r1'))
    expect(markScanReviewed).not.toHaveBeenCalled()
    expect(sheet().className).toContain('translate-y-full')
  })

  it("Xonaga qo'shish marks both reviews", async () => {
    renderSheet({ s: scan({ finish_analysis: ANALYSIS }) })
    fireEvent.click(await screen.findByRole('button', { name: "Xonaga qo'shish (1)" }))
    await waitFor(() => expect(markScanReviewed).toHaveBeenCalledWith('r1', true))
    await waitFor(() => expect(markFinishReviewed).toHaveBeenCalledWith('r1'))
  })

  it('sends the finish answer only after the objects answer is saved (no lost flag)', async () => {
    let saveObjects: (v: unknown) => void = () => {}
    markScanReviewed.mockReturnValue(new Promise((res) => { saveObjects = res }))
    renderSheet({ s: scan({ finish_analysis: ANALYSIS }) })
    fireEvent.click(await screen.findByRole('button', { name: "Xonaga qo'shish (1)" }))
    await waitFor(() => expect(markScanReviewed).toHaveBeenCalledWith('r1', true))
    expect(markFinishReviewed).not.toHaveBeenCalled()
    saveObjects({ review_done: true, stage: 'tayyor' })
    await waitFor(() => expect(markFinishReviewed).toHaveBeenCalledWith('r1'))
  })

  it("with only the finish part, Xonaga qo'shish confirms it", async () => {
    renderSheet({ s: scan({ ...noObjects, finish_analysis: ANALYSIS }) })
    fireEvent.click(await screen.findByRole('button', { name: "Xonaga qo'shish" }))
    await waitFor(() => expect(markFinishReviewed).toHaveBeenCalledWith('r1'))
    expect(markScanReviewed).not.toHaveBeenCalled()
    await waitFor(() => expect(sheet().className).toContain('translate-y-full'))
  })

  it('from the ⋮ row a scan without objects or analysis offers the photo step', async () => {
    renderSheet({ s: scan(noObjects) })
    fireEvent.click(screen.getByRole('button', { name: 'menu-row' }))
    await screen.findByRole('button', { name: 'Tahlil qilish' })
    expect(sheet().className).toContain('translate-y-0')
  })

  it("finish confirmed with no furniture ticked answers the objects with imported=false", async () => {
    useRoomStore.getState().setExistingFinish(fromAnalysis(ANALYSIS))
    renderSheet({ s: scan({ finish_analysis: ANALYSIS }) })
    const line = (await screen.findByText('Divan · 2.1 m')).closest('li')!
    fireEvent.click(within(line).getByRole('checkbox', { name: 'Divan' }))
    // the ticked wall and floor rows count: the button never reads «(0)» while something is kept
    const add = screen.getByRole('button', { name: "Xonaga qo'shish (2)" })
    expect(add).toHaveProperty('disabled', false)
    fireEvent.click(add)
    await waitFor(() => expect(markScanReviewed).toHaveBeenCalledWith('r1', false))
    await waitFor(() => expect(markFinishReviewed).toHaveBeenCalledWith('r1'))
    expect(useRoomStore.getState().furniture).toHaveLength(0)
  })

  it('the button counts ticked furniture plus ticked wall and floor rows', async () => {
    useRoomStore.getState().setExistingFinish(fromAnalysis(ANALYSIS))
    renderSheet({ s: scan({ finish_analysis: ANALYSIS }) })
    await screen.findByRole('button', { name: "Xonaga qo'shish (3)" })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pol' }))
    expect(screen.getByRole('button', { name: "Xonaga qo'shish (2)" })).toBeTruthy()
  })

  it('with nothing ticked at all the button is disabled', async () => {
    renderSheet({ s: scan({ finish_analysis: ANALYSIS }) })
    const line = (await screen.findByText('Divan · 2.1 m')).closest('li')!
    fireEvent.click(within(line).getByRole('checkbox', { name: 'Divan' }))
    expect(screen.getByRole('button', { name: "Xonaga qo'shish (0)" })).toHaveProperty('disabled', true)
  })

  it('no footer action while the found objects are still loading', async () => {
    getScanMatches.mockReturnValue(new Promise(() => {}))
    renderSheet({ s: scan({ finish_analysis: ANALYSIS }) })
    await screen.findByRole('heading', { name: 'Devor, pol va ship' })
    expect(screen.queryByRole('button', { name: /Xonaga qo'shish/ })).toBeNull()
  })

  it('a line with no fitting model shows a neutral placeholder and lets the owner choose one', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [
      item({ index: 0, category: 'chair', subtype: 'office_chair', label: 'Ofis stuli', default_checked: false,
        size_m: { width: 0.6, depth: 0.6, height: 1.1 }, match: null,
        alternatives: [pick('jardin', 'Ovqatlanish stuli ERGO Jardin', { category: 'stul' })] }),
    ] })
    renderSheet()
    const line = (await screen.findByText('Ofis stuli · 0.6 m')).closest('li')!
    expect(within(line).getByText('Mos model topilmadi')).toBeTruthy()
    expect(within(line).getByTestId('scan-thumb-empty')).toBeTruthy()
    expect(within(line).queryByText(/Jardin/)).toBeNull()
    const box = within(line).getByRole('checkbox', { name: 'Ofis stuli' }) as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(box.disabled).toBe(true)
    // not greyed: the «Tanlash» choice must read
    expect(line.className).not.toContain('opacity-60')
    expect(screen.getByRole('button', { name: "Xonaga qo'shish (0)" })).toHaveProperty('disabled', true)
    fireEvent.click(within(line).getByRole('button', { name: 'Katalogdan model tanlash' }))
    fireEvent.click(within(line).getByRole('button', { name: 'Ovqatlanish stuli ERGO Jardin' }))
    expect(box.checked).toBe(true)
    expect(within(line).queryByTestId('scan-thumb-empty')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: "Xonaga qo'shish (1)" }))
    expect(useRoomStore.getState().furniture.map((x) => x.furniture_id)).toEqual(['jardin'])
  })

  it('a line with no model and nothing to choose has no button', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [
      item({ index: 0, match: null, alternatives: [], default_checked: false }),
    ] })
    renderSheet()
    const line = (await screen.findByText('Divan · 2.1 m')).closest('li')!
    expect(within(line).getByText('Mos model topilmadi')).toBeTruthy()
    expect(within(line).queryByRole('button')).toBeNull()
  })

  it('groups the found lines by category with a count', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [
      item({ index: 0, category: 'table', label: 'Stol', size_m: { width: 1.6, depth: 0.8, height: 0.75 } }),
      item({ index: 1 }),
      item({ index: 2, category: 'table', label: 'Stol', size_m: { width: 1.9, depth: 0.8, height: 0.75 } }),
      item({ index: 3, category: 'other', kind: 'unrecognised', label: 'Boshqa narsa', match: null, default_checked: false }),
    ] })
    renderSheet()
    const tables = await screen.findByRole('region', { name: 'Stol 2' })
    expect(within(tables).getByText('Stol · 1.6 m')).toBeTruthy()
    expect(within(tables).getByText('Stol · 1.9 m')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Divan 1' })).getByText('Divan · 2.1 m')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Tanilmagan narsalar 1' })).toBeTruthy()
  })

  it('lists what the vision call saw beyond RoomPlan, as the owner\'s own and unpriced', async () => {
    const eq = (type: 'monitor' | 'ac', label: string) => ({
      type, label, x: 1, y: 1, width: 0.5, depth: 0.2, height: 0.4, elevation: 0.8, rotation: 0, wall_id: null,
    })
    renderSheet({ s: scan({ finish_analysis: { ...ANALYSIS, equipment: [eq('monitor', 'Monitor'), eq('monitor', 'Monitor'), eq('ac', 'Konditsioner')] } }) })
    const box = await screen.findByTestId('scan-review-equipment')
    expect(box.textContent).toContain('Monitor × 2 · Konditsioner × 1')
    expect(box.textContent).toContain('smetaga kirmaydi')
  })

  it('a desk row joined from several tables is not offered once one of them is in the room', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [
      item({ index: 3, category: 'table', label: 'Stol', merged_from: [3, 5] }), ITEMS[0],
    ] })
    useRoomStore.setState({ furniture: [{ id: 'f0', furniture_id: 'desk', x: 1, y: 1, rotation: 0, owned: true, scanIndex: 5 }] })
    renderSheet()
    await screen.findByText('Divan · 2.1 m')
    expect(screen.queryByText(/Stol · /)).toBeNull()
  })
})
