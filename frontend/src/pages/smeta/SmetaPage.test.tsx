import * as React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SmetaPage from './SmetaPage'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import { formatUZS } from '@/lib/utils'
import { getRoom, getEstimatePDF } from '@/lib/api'
import { applyLanguage } from '@/i18n'
import en from '@/i18n/locales/en.json'
import ru from '@/i18n/locales/ru.json'
import uz from '@/i18n/locales/uz.json'
import { asGuest, asRegistered, inAppWithChannel, resetGuestMode } from '@/lib/__tests__/guestTestUtils'

// ─── Mocks ────────────────────────────────────────────────────────────────
//
// Fix 7: opening this page (and "Qayta hisoblash") must hit the transient
// preview route, never the persisting create route — only an explicit
// "Saqlash" click may persist an Estimate row.

const ESTIMATE_RESPONSE = {
  id: 'transient-id',
  room_id: 'room-1',
  lines: [],
  total_uzs: 100_000,
  total_exact_uzs: 100_000,
  total_approx_uzs: 0,
  total_min: 90_000,
  total_max: 110_000,
  currency: 'UZS',
  status: 'draft',
  created_at: new Date().toISOString(),
  has_electrical: true,
  electrical_confirmed: true,
  usd_rate: 12_700,
  total_usd: 8,
}

const previewEstimate = vi.fn().mockResolvedValue(ESTIMATE_RESPONSE)
const createEstimate = vi.fn().mockResolvedValue({ ...ESTIMATE_RESPONSE, id: 'persisted-id', status: 'final' })

// Hoisted with the mock below, which runs before this module's own consts.
const ROOM = vi.hoisted(() => ({
  id: 'room-1',
  apartment_id: 'apt-1',
  name: 'Mehmonxona',
  room_type: 'mehmonxona',
  area: 12,
  ceiling_height: 2.7,
  width: 3,
  length: 4,
  num_doors: 0,
  num_windows: 0,
  has_balcony: false,
  renovation_level: 'orta',
  design_state: {},
  created_at: '',
  }))

vi.mock('@/lib/api', () => ({
  previewEstimate: (...args: unknown[]) => previewEstimate(...args),
  createEstimate: (...args: unknown[]) => createEstimate(...args),
  getEstimatePDF: vi.fn(),
  getRoom: vi.fn().mockResolvedValue(ROOM),
  smetaAsk: vi.fn(),
}))

// Leaflet needs a real layout engine: the map is stood in for by one button per shop.
vi.mock('@/components/maps/lazyMaps', () => ({
  LazyShopsMap: ({ shops, onPick }: { shops: Array<{ id: string; name: string }>; onPick: (id: string) => void }) => (
    <div data-testid="shops-map">
      {shops.map((s) => <button key={s.id} type="button" onClick={() => onPick(s.id)}>{`marker ${s.name}`}</button>)}
    </div>
  ),
  LazyPointPicker: () => null,
}))

function renderSmetaPage(url = '/smeta/room-1') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/smeta/:roomId" element={<SmetaPage />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  )
}

afterEach(() => act(() => applyLanguage('uz')))

// Each test starts from the default answers. mockClear alone kept what a test
// changed — a never-settling preview, an unused *Once answer — and handed it to
// whichever test ran next, so the suite passed only in file order.
beforeEach(() => {
  sessionStorage.clear()
  previewEstimate.mockReset().mockResolvedValue(ESTIMATE_RESPONSE)
  createEstimate.mockReset().mockResolvedValue({ ...ESTIMATE_RESPONSE, id: 'persisted-id', status: 'final' })
  vi.mocked(getRoom).mockReset().mockResolvedValue(ROOM as never)
})

describe('SmetaPage (inside the native app)', () => {
  it('shows the web back link and the 3D/Smeta toggle in a normal browser', () => {
    renderSmetaPage()
    expect(screen.getByText(/Orqaga/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '3D' })).toBeTruthy()
  })

  it('drops the header row with app=1 — the 3D/Smeta toggle names the page and leads back', () => {
    renderSmetaPage('/smeta/room-1?app=1')
    expect(screen.queryByText(/Orqaga/)).toBeNull()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.getByRole('button', { name: '3D' })).toBeTruthy()
  })
})

describe('SmetaPage (Fix 7 — preview vs. persisted save)', () => {
  it('calls previewEstimate (not createEstimate) on mount', async () => {
    renderSmetaPage()

    await waitFor(() => expect(previewEstimate).toHaveBeenCalledTimes(1))
    expect(previewEstimate).toHaveBeenCalledWith('room-1')
    expect(createEstimate).not.toHaveBeenCalled()
  })

  it('"Qayta hisoblash" calls previewEstimate again, still never createEstimate', async () => {
    renderSmetaPage()
    await waitFor(() => expect(previewEstimate).toHaveBeenCalledTimes(1))

    fireEvent.click(await screen.findByText('Qayta hisoblash'))

    await waitFor(() => expect(previewEstimate).toHaveBeenCalledTimes(2))
    expect(createEstimate).not.toHaveBeenCalled()
  })

  it('"Saqlash" calls createEstimate — the only action that persists a snapshot', async () => {
    renderSmetaPage()
    await waitFor(() => expect(previewEstimate).toHaveBeenCalledTimes(1))

    fireEvent.click(await screen.findByText('Saqlash'))

    await waitFor(() => expect(createEstimate).toHaveBeenCalledTimes(1))
    expect(createEstimate).toHaveBeenCalledWith('room-1', { calculationId: undefined, market: false })
  })

  it('"Saqlash" saves the preview on screen by its calculation id', async () => {
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, calculation_id: 'calc-1' })
    renderSmetaPage()
    fireEvent.click(await screen.findByText('Saqlash'))
    await waitFor(() => expect(createEstimate).toHaveBeenCalledWith('room-1', { calculationId: 'calc-1', market: false }))
  })

  it('the PDF is of the preview on screen, then of the saved estimate', async () => {
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, calculation_id: 'calc-1' })
    vi.mocked(getEstimatePDF).mockReset().mockResolvedValue(new Blob(['%PDF']))
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    renderSmetaPage()
    fireEvent.click(await screen.findByText('PDF yuklab olish'))
    await waitFor(() => expect(getEstimatePDF).toHaveBeenCalledWith('room-1', { calculationId: 'calc-1', market: false }))

    createEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, id: 'saved-1', calculation_id: null, status: 'final' })
    fireEvent.click(screen.getByText('Saqlash'))
    await screen.findByText(/Saqlandi/)
    fireEvent.click(screen.getByText('PDF yuklab olish'))
    await waitFor(() => expect(getEstimatePDF).toHaveBeenLastCalledWith('room-1', { estimateId: 'saved-1' }))
  })

  it('a failed "Saqlash" tells the user instead of quietly resetting', async () => {
    createEstimate.mockRejectedValueOnce(new Error('Failed to fetch'))
    renderSmetaPage()
    await waitFor(() => expect(previewEstimate).toHaveBeenCalledTimes(1))

    fireEvent.click(await screen.findByText('Saqlash'))

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/saqlanmadi|Failed/))
  })
})


describe('SmetaPage (lines grouped by category)', () => {
  const lines = [
    { label: 'Suvoq (gips) 30 kg qop', formula: '50.2 m² × 8.5 kg/m² = 426.7 kg, qopga 30 kg', quantity: 15, unit: 'qop', unit_price: 65_000, total_uzs: 975_000, is_approximate: true, store_id: null, category: 'suvoq', warning: 'Aniq norma topilmadi' },
    { label: 'Grunt 5 kg qop', formula: '', quantity: 2, unit: 'qop', unit_price: 45_000, total_uzs: 90_000, is_approximate: false, store_id: null, category: 'grunt' },
    { label: "Bo'yoq: oq", formula: '', quantity: 4, unit: 'litr', unit_price: 28_000, total_uzs: 112_000, is_approximate: false, store_id: null, category: 'boyoq' },
    { label: 'Laminat', formula: '', quantity: 12.5, unit: 'm²', unit_price: 100_000, total_uzs: 1_250_000, is_approximate: false, store_id: null, category: 'laminat' },
    { label: 'Elektr kabel', formula: '', quantity: 1, unit: 'to‘plam', unit_price: 300_000, total_uzs: 300_000, is_approximate: false, store_id: null, category: 'elektr' },
    { label: 'Noma\'lum ish', formula: '', quantity: 1, unit: 'dona', unit_price: 50_000, total_uzs: 50_000, is_approximate: false, store_id: null, category: 'mebel' },
  ]

  async function renderWithLines() {
    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, lines, total_uzs: 2_777_000 })
    const view = renderSmetaPage()
    await screen.findAllByText('Devorni tayyorlash') // once in the breakdown, once as the section heading
    return view
  }

  it('shows a section per category that has lines, and none for the rest', async () => {
    await renderWithLines()
    for (const heading of ['Devorni tayyorlash', 'Devor pardozi', 'Pol va plintus', 'Elektr va yoritish', 'Boshqa xarajatlar']) {
      expect(screen.getAllByText(heading).length).toBeGreaterThan(0)
    }
    expect(screen.queryByText('Shift')).toBeNull()
    expect(screen.queryByText('Mebel va jihozlar')).toBeNull()
  })

  it("puts each line under its own category and totals it", async () => {
    const { container } = await renderWithLines()
    const prep = container.querySelector('[data-group="tayyorlash"]') as HTMLElement
    expect(prep.textContent).toContain('Suvoq (gips) 30 kg qop')
    expect(prep.textContent).toContain('Grunt 5 kg qop')
    expect(prep.textContent).not.toContain("Bo'yoq")
    expect(prep.textContent).toContain(formatUZS(1_065_000)) // 975 000 + 90 000
    expect(prep.textContent).toContain('2 ta qator')
    const other = container.querySelector('[data-group="boshqa"]') as HTMLElement
    expect(other.textContent).toContain("Noma'lum ish") // an unknown category is not lost
  })

  it('shows the whole formula and the warning, not a cut-off', async () => {
    await renderWithLines()
    expect(screen.getByText('50.2 m² × 8.5 kg/m² = 426.7 kg, qopga 30 kg')).toBeInTheDocument()
    expect(screen.getByText('Aniq norma topilmadi')).toBeInTheDocument()
    expect(screen.getByText('taxminiy')).toBeInTheDocument()
  })

  it('folds a section away and opens it again', async () => {
    const { container } = await renderWithLines()
    const prep = container.querySelector('[data-group="tayyorlash"]') as HTMLElement
    const header = prep.querySelector('button') as HTMLButtonElement
    expect(header).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(prep.textContent).not.toContain('Grunt 5 kg qop')
    expect(prep.textContent).toContain(formatUZS(1_065_000)) // the subtotal stays on the folded header

    fireEvent.click(header)
    expect(prep.textContent).toContain('Grunt 5 kg qop')
  })

  it('"Hammasini yig\'ish" folds every section and then offers to open them all', async () => {
    const { container } = await renderWithLines()
    fireEvent.click(screen.getByText("Hammasini yig'ish"))
    expect(container.querySelectorAll('[data-group] [aria-expanded="true"]').length).toBe(0)
    expect(container.querySelector('[data-line-index]')).toBeNull()

    fireEvent.click(screen.getByText('Hammasini yoyish'))
    expect(container.querySelectorAll('[data-group] [aria-expanded="true"]').length).toBe(5)
  })

  it('has a cost breakdown whose shares add up to the lines', async () => {
    await renderWithLines()
    expect(screen.getByText('Xarajat taqsimoti')).toBeInTheDocument()
    // laminat 1 250 000 of 2 777 000 = 45%
    expect(screen.getAllByText('45%').length).toBeGreaterThan(0)
  })

  it('shows no sections and no breakdown when the estimate has no lines', async () => {
    const { container } = renderSmetaPage()
    await screen.findByText('Jami xarajat')
    expect(container.querySelector('[data-group]')).toBeNull()
    expect(screen.queryByText('Xarajat taqsimoti')).toBeNull()
  })
})

describe('SmetaPage (dollar rate)', () => {
  it('a fallback rate hides the dollar toggle and says why', async () => {
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, usd_rate_is_fallback: true, usd_rate_source: 'fallback' })
    renderSmetaPage()
    expect(await screen.findByTestId('smeta-rate-fallback')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'USD' })).toBeNull()
    expect(screen.queryByText(/1\$ =/)).toBeNull()
  })

  it('a stale rate is shown with a note', async () => {
    previewEstimate.mockResolvedValue({
      ...ESTIMATE_RESPONSE, usd_rate_is_stale: true, usd_rate_fetched_at: '2026-12-18T09:00:00Z',
    })
    renderSmetaPage()
    expect(await screen.findByTestId('smeta-rate-stale')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'USD' })).toBeInTheDocument()
  })
})

describe('SmetaPage (market prices)', () => {
  const marketLine = {
    label: 'Suvoq (gips) 30 kg qop', formula: '', quantity: 2, unit: 'qop', unit_price: 70_000, total_uzs: 140_000,
    is_approximate: false, store_id: null, category: 'suvoq', price_source: 'market', store_name: 'Stroy Master',
    source_url: 'https://shop.uz/p/1', price_checked_at: '2026-10-05',
  }

  it('offers no market button when the server cannot look prices up', async () => {
    renderSmetaPage()
    await screen.findByText('Jami xarajat')
    expect(screen.queryByText('Bozor narxlarini yangilash')).toBeNull()
  })

  it('reprices on click, labels the line with its shop and a source link, and offers to go back', async () => {
    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, market_prices_available: true })
    renderSmetaPage()
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE, lines: [marketLine], total_uzs: 140_000, market_prices_available: true, market_checked: 1, market_updated: 1,
    })

    fireEvent.click(await screen.findByText('Bozor narxlarini yangilash'))

    await waitFor(() => expect(previewEstimate).toHaveBeenCalledWith('room-1', { market: true }))
    expect(await screen.findByText('1 ta qator do\'kon narxi bilan yangilandi')).toBeInTheDocument()
    expect(screen.getByText('bozor narxi')).toBeInTheDocument()
    const source = screen.getByText('manba') as HTMLAnchorElement
    expect(source.getAttribute('href')).toBe('https://shop.uz/p/1')
    expect(source.getAttribute('rel')).toContain('noopener')
    expect(screen.getAllByText(/Stroy Master/).length).toBeGreaterThan(0)

    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, market_prices_available: true })
    fireEvent.click(screen.getByText('Katalog narxlariga qaytish'))
    await waitFor(() => expect(screen.queryByText('bozor narxi')).toBeNull())
  })

  it('says so when nothing trustworthy was found, and keeps the catalog estimate', async () => {
    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, market_prices_available: true })
    renderSmetaPage()
    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, market_prices_available: true, market_checked: 3, market_updated: 0 })
    fireEvent.click(await screen.findByText('Bozor narxlarini yangilash'))
    expect(await screen.findByText(/Ishonchli bozor narxi topilmadi/)).toBeInTheDocument()
    expect(screen.queryByText('Katalog narxlariga qaytish')).toBeNull()
  })

  it('a search service that failed is not reported as "nothing found"', async () => {
    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, market_prices_available: true })
    renderSmetaPage()
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE, market_prices_available: true, market_checked: 2, market_updated: 0,
      market_summary: { service_error: 2 },
    })
    fireEvent.click(await screen.findByText('Bozor narxlarini yangilash'))
    expect(await screen.findByText(/xizmati hozir javob bermadi/)).toBeInTheDocument()
    expect(screen.queryByText(/Ishonchli bozor narxi topilmadi/)).toBeNull()
  })

  it("shows the server's own message when the lookup is refused", async () => {
    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, market_prices_available: true })
    renderSmetaPage()
    previewEstimate.mockRejectedValueOnce(new Error(JSON.stringify({ detail: 'Bugun AI so\'rovlar limiti tugadi.' })))
    fireEvent.click(await screen.findByText('Bozor narxlarini yangilash'))
    expect(await screen.findByText('Bugun AI so\'rovlar limiti tugadi.')).toBeInTheDocument()
    expect(screen.getByText('Jami xarajat')).toBeInTheDocument() // the estimate stays
  })

  it('does not render a source link for a non-web URL', async () => {
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE, lines: [{ ...marketLine, source_url: 'javascript:alert(1)' }], total_uzs: 140_000,
    })
    renderSmetaPage()
    await screen.findByText('bozor narxi')
    expect(screen.queryByText('manba')).toBeNull()
  })
})

describe('SmetaPage (shop on each line)', () => {
  it('names the shop a catalog-priced line came from', async () => {
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE, total_uzs: 792_000,
      lines: [{ label: 'Suvoq: Rotband (30 kg qop)', formula: '', quantity: 12, unit: 'qop', unit_price: 66_000, total_uzs: 792_000,
        is_approximate: false, store_id: null, category: 'suvoq', store_name: 'Leroy Merlin Tashkent' }],
    })
    renderSmetaPage()
    // By shop (the default once a line names a shop) the name heads the shop's group...
    expect(await screen.findByText('Leroy Merlin Tashkent')).toBeInTheDocument()
    expect(screen.queryByText("Do'kon: Leroy Merlin Tashkent")).toBeNull()
    // ...and by section it is under the line.
    fireEvent.click(screen.getByRole('button', { name: "Bo'limlar bo'yicha" }))
    expect(screen.getByText("Do'kon: Leroy Merlin Tashkent")).toBeInTheDocument()
  })

  it('shows no shop line when the price is a default', async () => {
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE,
      lines: [{ label: 'Suvoq (gips) 30 kg qop', formula: '', quantity: 12, unit: 'qop', unit_price: 65_000, total_uzs: 780_000,
        is_approximate: true, store_id: null, category: 'suvoq' }],
    })
    renderSmetaPage()
    await screen.findByText('Suvoq (gips) 30 kg qop')
    expect(screen.queryByText(/Do'kon:/)).toBeNull()
  })
})

describe('SmetaPage (furniture toggle, sticky total, actions)', () => {
  const base = { is_approximate: false, store_id: null }
  const withFurniture = {
    ...ESTIMATE_RESPONSE, total_uzs: 1_000_000, total_min: 900_000, total_max: 1_100_000,
    lines: [
      { ...base, label: 'Suvoq', formula: '', quantity: 1, unit: 'qop', unit_price: 200_000, total_uzs: 200_000, category: 'suvoq' },
      { ...base, label: 'Jihoz: Divan', formula: "1 dona × 800 000 so'm", quantity: 1, unit: 'dona', unit_price: 800_000, total_uzs: 800_000, category: 'jihoz' },
    ],
  }

  it('has no toggle when there is no furniture', async () => {
    renderSmetaPage()
    await screen.findByText('Jami xarajat')
    expect(screen.queryByText("Faqat ta'mir")).toBeNull()
  })

  it('leaves furniture out of the total, the breakdown and the sections, and says how much it left out', async () => {
    previewEstimate.mockResolvedValueOnce(withFurniture)
    const { container } = renderSmetaPage()
    await screen.findByText('Jihoz: Divan')
    expect(container.textContent).toContain(formatUZS(1_000_000))

    fireEvent.click(screen.getByText("Faqat ta'mir"))
    expect(container.textContent).toContain(formatUZS(200_000))
    expect(screen.queryByText('Jihoz: Divan')).toBeNull()
    expect(container.querySelector('[data-group="jihoz"]')).toBeNull()
    expect(screen.getByText(`Mebel va jihozlar jamiga kirmagan: ${formatUZS(800_000)}`.replace(/\s/g, ' '))).toBeInTheDocument()

    fireEvent.click(screen.getByText('Mebel bilan'))
    expect(await screen.findByText('Jihoz: Divan')).toBeInTheDocument()
  })

  it('takes the furniture assembly work out with the furniture (2026-12-05)', async () => {
    previewEstimate.mockResolvedValueOnce({
      ...withFurniture, total_uzs: 1_150_000,
      lines: [
        ...withFurniture.lines,
        { ...base, is_approximate: true, label: "Ish: mebel yig'ish", formula: "1.00 dona × 150 000 so'm", quantity: 1, unit: 'dona', unit_price: 150_000, total_uzs: 150_000, category: 'jihoz' },
      ],
    })
    const { container } = renderSmetaPage()
    await screen.findByText("Ish: mebel yig'ish")

    fireEvent.click(screen.getByText("Faqat ta'mir"))
    expect(screen.queryByText("Ish: mebel yig'ish")).toBeNull()
    expect(container.textContent).toContain(formatUZS(200_000))
    expect(screen.getByText(`Mebel va jihozlar jamiga kirmagan: ${formatUZS(950_000)}`.replace(/\s/g, ' '))).toBeInTheDocument()
  })

  it('does not repeat the quantity line as a formula', async () => {
    previewEstimate.mockResolvedValueOnce(withFurniture)
    renderSmetaPage()
    await screen.findByText('Jihoz: Divan')
    expect(screen.queryByText("1 dona × 800 000 so'm")).toBeNull()
  })

  it('keeps a formula that says more than the quantity line', async () => {
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE,
      lines: [{ ...base, label: 'Suvoq', formula: '40 m² × 8.5 kg/m² = 340 kg → 12 qop', quantity: 12, unit: 'qop', unit_price: 66_000, total_uzs: 792_000, category: 'suvoq' }],
    })
    renderSmetaPage()
    expect(await screen.findByText('40 m² × 8.5 kg/m² = 340 kg → 12 qop')).toBeInTheDocument()
  })

  it('shows a slim total only once the big one has scrolled out of view', async () => {
    let notify: (visible: boolean) => void = () => {}
    class FakeObserver {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { notify = (v) => cb([{ isIntersecting: v }]) }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    try {
      renderSmetaPage()
      await screen.findByText('Jami xarajat')
      expect(screen.queryByLabelText('Tepaga')).toBeNull()

      act(() => notify(false))
      expect(screen.getByLabelText('Tepaga')).toBeInTheDocument()
      expect(screen.getAllByText(formatUZS(100_000).replace(/\s/g, ' ')).length).toBeGreaterThan(1) // the hero's and the slim one

      act(() => notify(true))
      expect(screen.queryByLabelText('Tepaga')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the room name and its floor area in the header', async () => {
    // The API sends floor_area; the header read `area`, which only the studio
    // fills in, and showed "Xona · m²".
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({ id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12 } as never)
    renderSmetaPage()
    expect(await screen.findByTestId('smeta-room')).toHaveTextContent('Xona')
    expect(screen.getByText(/· 12 m²/)).toBeInTheDocument()
  })

  it('says when the chosen floor is left out for lack of a product', async () => {
    // Pol → Parket → Herringbone picked, but no shop product: the estimate
    // used to drop the floor without a word, so the total looked complete.
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({
      id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12,
      surfaces: { ALL: 'm1', floor: '' },
      state: { designState: { floorType: 'parquet', floorConfigured: true } },
    } as never)
    renderSmetaPage()
    const note = await screen.findByRole('status', { name: 'Pol smetaga kirmadi' })
    expect(note.textContent).toContain("do'konda hali yo'q")
    expect(note.querySelector('a')!.getAttribute('href')).toBe('/studio/room-1/ichkarida?phase=pol')
  })

  it('when the floor is priced from the median shop product, it says the price is approximate', async () => {
    // The estimate now prices a floor chosen by type from the median shop product:
    // "left out" would be wrong, but the user should still pick their own.
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({
      id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12,
      surfaces: {}, state: { designState: { floorType: 'parquet', floorConfigured: true } },
    } as never)
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE,
      lines: [{ label: 'Parket: Massiv parket', formula: '', quantity: 12, unit: 'm²', unit_price: 210_000, total_uzs: 2_520_000, is_approximate: true, category: 'laminat' }],
    })
    renderSmetaPage()
    const note = await screen.findByRole('status', { name: 'Pol narxi taxminiy' })
    expect(note.textContent).toContain("o'rtacha")
    expect(note.querySelector('a')!.getAttribute('href')).toBe('/studio/room-1/ichkarida?phase=pol')
    expect(screen.queryByRole('status', { name: 'Pol smetaga kirmadi' })).toBeNull()
  })

  it('names the floor type the user chose in 3D, not "no product" (QA #12)', async () => {
    // Floor -> Parquet -> Chevron: to the user that is choosing the floor. The note used to
    // say no product was chosen and the price came from "the average floor"; it now says the
    // floor is priced at the shop's average parquet, because that is what the estimate does.
    act(() => applyLanguage('en'))
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({
      id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12,
      surfaces: {}, state: { designState: { floorType: 'parquet', floorConfigured: true } },
    } as never)
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE,
      lines: [{ label: 'Parket: Massiv parket', formula: '', quantity: 12, unit: 'm²', unit_price: 210_000, total_uzs: 2_520_000, is_approximate: true, category: 'laminat' }],
    })
    renderSmetaPage()
    const note = await screen.findByRole('status', { name: en.smeta.floor_stand_in_aria })
    expect(note.textContent).toContain("average parquet")
    expect(note.textContent).not.toContain('No product is chosen')
  })

  it('shows the line names and units in the UI language (QA #13)', async () => {
    act(() => applyLanguage('en'))
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE,
      lines: [{ label: 'Suvoq: VENTUM Гипсовая штукатурка', formula: '', quantity: 13, unit: 'qop', unit_price: 65_000, total_uzs: 845_000, is_approximate: false, category: 'suvoq' }],
    })
    const { container } = renderSmetaPage()
    await screen.findByText('Plaster: VENTUM Гипсовая штукатурка')
    expect(container.textContent).toContain('13 bags')
    expect(container.textContent).not.toContain('Suvoq')
    expect(container.textContent).not.toContain('qop')
  })

  it('shows the formula in the UI language too (QA re-check R10)', async () => {
    act(() => applyLanguage('en'))
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE,
      lines: [{ label: 'Suvoq (gips) 30 kg qop', formula: '34.7 m² × 8.5 kg/m² = 295.1 kg → 13 qop', quantity: 13, unit: 'qop', unit_price: 65_000, total_uzs: 845_000, is_approximate: false, category: 'suvoq' }],
    })
    renderSmetaPage()
    expect(await screen.findByText('34.7 m² × 8.5 kg/m² = 295.1 kg → 13 bags')).toBeInTheDocument()
  })

  it('shows no floor note until the estimate it depends on has loaded (QA re-check R11)', async () => {
    // The room arrived first and the note read "the floor is not in the estimate", then
    // switched to "priced at the shop's average" once the estimate came in.
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({
      id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12,
      surfaces: {}, state: { designState: { floorType: 'parquet', floorConfigured: true } },
    } as never)
    let resolve!: (value: unknown) => void
    previewEstimate.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    renderSmetaPage()
    expect(await screen.findByTestId('smeta-room')).toHaveTextContent('Xona')
    expect(screen.queryByRole('status', { name: 'Pol smetaga kirmadi' })).toBeNull()
    expect(screen.queryByRole('status', { name: 'Pol narxi taxminiy' })).toBeNull()
    await act(async () => {
      resolve({
        ...ESTIMATE_RESPONSE,
        lines: [{ label: 'Parket: Massiv parket', formula: '', quantity: 12, unit: 'm²', unit_price: 210_000, total_uzs: 2_520_000, is_approximate: true, category: 'laminat' }],
      })
    })
    expect(await screen.findByRole('status', { name: 'Pol narxi taxminiy' })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Pol smetaga kirmadi' })).toBeNull()
  })

  it('says the shop has no product for the chosen pattern and offers to choose a floor (QA re-check R12)', async () => {
    act(() => applyLanguage('en'))
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({
      id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12,
      surfaces: {}, state: { designState: { floorType: 'parquet', floorConfigured: true, floorPattern: { id: 'chevron', settings: {} } } },
    } as never)
    previewEstimate.mockResolvedValueOnce({
      ...ESTIMATE_RESPONSE,
      lines: [{ label: 'Parket: Massiv parket', formula: '', quantity: 12, unit: 'm²', unit_price: 210_000, total_uzs: 2_520_000, is_approximate: true, category: 'laminat' }],
    })
    renderSmetaPage()
    const note = await screen.findByRole('status', { name: en.smeta.floor_stand_in_aria })
    expect(note.textContent).toContain('no Chevron product')
    expect(note.textContent).toContain('average parquet')
    const link = note.querySelector('a')!
    expect(link.textContent).toBe(en.smeta.floor_pick)
    expect(link.getAttribute('href')).toBe('/studio/room-1/ichkarida?phase=pol')
  })

  it('says nothing about a bare concrete floor', async () => {
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({
      id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12,
      surfaces: {}, state: { designState: { floorType: 'concrete', floorConfigured: true } },
    } as never)
    renderSmetaPage()
    await screen.findByText('PDF yuklab olish')
    expect(screen.queryByRole('status', { name: 'Pol smetaga kirmadi' })).toBeNull()
  })

  it('says nothing about the floor when a floor product is chosen', async () => {
    const { getRoom } = await import('@/lib/api')
    vi.mocked(getRoom).mockResolvedValueOnce({
      id: 'room-1', apartment_id: 'apt-1', name: 'Xona', floor_area: 12,
      surfaces: { ALL: 'm1', floor: 'm2' },
      state: { designState: { floorType: 'parquet', floorConfigured: true } },
    } as never)
    renderSmetaPage()
    await screen.findByText('PDF yuklab olish')
    expect(screen.queryByRole('status', { name: 'Pol smetaga kirmadi' })).toBeNull()
  })

  it('calls an usta about this room, so the request carries the room and its estimate', async () => {
    renderSmetaPage()
    const link = (await screen.findByText('Usta chaqirish')).closest('a')!
    expect(link.getAttribute('href')).toBe('/ustalar?room=room-1')
  })

  it('offers the file and the save as the two main actions, and the rest as quiet ones', async () => {
    renderSmetaPage()
    const pdf = await screen.findByText('PDF yuklab olish')
    expect(pdf.className).toContain('bg-gradient-to-br') // the filled, glowing main action
    expect(screen.getByText('Saqlash').className).toContain('border-brand-light')
    for (const label of ['Qayta hisoblash', 'Usta chaqirish']) {
      expect(screen.getByText(label).className).toContain('border-line')
    }
  })
})

describe('SmetaPage in English', () => {
  it('shows the English total label, currency and electrical answer instead of the Uzbek ones', async () => {
    act(() => applyLanguage('en'))
    renderSmetaPage()
    await waitFor(() => expect(previewEstimate).toHaveBeenCalled())

    expect((await screen.findAllByText(en.smeta.jami)).length).toBeGreaterThan(0)
    expect(screen.queryByText('Jami xarajat')).toBeNull()
    expect(screen.getByText(en.smeta.qayta_hisoblash)).toBeTruthy()
    expect(screen.getByText(en.smeta.ha)).toBeTruthy()
    expect(screen.getAllByText(formatUZS(ESTIMATE_RESPONSE.total_uzs)).length).toBeGreaterThan(0)
    expect(formatUZS(ESTIMATE_RESPONSE.total_uzs)).toContain('UZS')
  })

  it('the 3D | Smeta control sits in the header with the room name, as on the 3D tab', async () => {
    renderSmetaPage()
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('button', { name: '3D' })).toBeInTheDocument()
    expect(await within(header).findByText(/.+/, { selector: '[data-testid="smeta-room"]' })).toBeInTheDocument()
  })

  it('the header carries the ⋮ menu, as on the 3D tab, with the PDF and a recalculation', async () => {
    act(() => applyLanguage('en'))
    renderSmetaPage()
    await waitFor(() => expect(previewEstimate).toHaveBeenCalled())
    const calls = previewEstimate.mock.calls.length
    const header = screen.getByRole('banner')
    fireEvent.click(within(header).getByRole('button', { name: en.studio.menu.more }))
    expect(within(header).getByRole('button', { name: en.smeta.pdf_yuklab })).toBeInTheDocument()
    fireEvent.click(within(header).getByRole('button', { name: en.smeta.qayta_hisoblash }))
    await waitFor(() => expect(previewEstimate.mock.calls.length).toBe(calls + 1))
    expect(within(header).queryByRole('button', { name: en.smeta.pdf_yuklab })).toBeNull()
  })

  it('while the estimate loads it shows placeholder rows, not a bare Loading line', async () => {
    previewEstimate.mockReturnValue(new Promise(() => {}))
    renderSmetaPage()
    expect(await screen.findByTestId('smeta-skeleton')).toBeInTheDocument()
  })

  it('the room name is the page\'s heading', async () => {
    renderSmetaPage()
    expect(await screen.findByRole('heading', { level: 1 })).toHaveAttribute('data-testid', 'smeta-room')
  })
})

describe('SmetaPage (by shop: photos, shop cards, map)', () => {
  const base = { formula: '', quantity: 1, unit: 'dona', is_approximate: false, category: 'boyoq' }
  const shopA = { id: 'a', name: "Bo'yoq Markazi", district: 'Chilonzor', address: '9-kvartal', lat: 41.285, lng: 69.204, phone: '+998901112233', telegram: '@boyoqmarkaz' }
  const shopB = { id: 'b', name: 'Mebel Plus', district: 'Yunusobod', address: null, lat: null, lng: null, phone: null, telegram: null }
  const estimate = {
    ...ESTIMATE_RESPONSE,
    total_uzs: 1_150_000,
    stores: [shopA, shopB],
    lines: [
      { ...base, label: "Bo'yoq", unit_price: 100_000, total_uzs: 100_000, store_id: 'a', store_name: shopA.name, image_url: 'https://cdn.example/paint.webp' },
      { ...base, label: 'Ish haqi', unit_price: 50_000, total_uzs: 50_000, store_id: null, category: 'ish', is_approximate: true },
      { ...base, label: 'Jihoz: Divan', unit_price: 1_000_000, total_uzs: 1_000_000, store_id: 'b', store_name: shopB.name, category: 'jihoz' },
    ],
  }

  it('groups lines under shop cards, biggest first, the no-shop group last, with totals', async () => {
    previewEstimate.mockResolvedValueOnce(estimate)
    renderSmetaPage()
    await screen.findByText('Mebel Plus')
    const sections = document.querySelectorAll('[data-shop]')
    expect([...sections].map((el) => el.getAttribute('data-shop'))).toEqual(['b', 'a', '__no_shop__'])
    expect(within(sections[1] as HTMLElement).getByRole('button', { expanded: true }).textContent).toContain(formatUZS(100_000))
    expect(within(sections[0] as HTMLElement).getByRole('button', { expanded: true }).textContent).toContain(formatUZS(1_000_000))
    expect(within(sections[2] as HTMLElement).getByText("Do'kon tanlanmagan / ishlar")).toBeInTheDocument()
  })

  it("a shop card has its address, contacts and both maps links; one with no point shows its district only", async () => {
    previewEstimate.mockResolvedValueOnce(estimate)
    renderSmetaPage()
    await screen.findByText('Mebel Plus')
    const a = document.querySelector('[data-shop="a"]') as HTMLElement
    expect(within(a).getByText('Chilonzor, 9-kvartal')).toBeInTheDocument()
    expect(within(a).getByRole('link', { name: /Yandex/ }).getAttribute('href')).toBe('https://yandex.uz/maps/?pt=69.204,41.285&z=16&l=map')
    expect(within(a).getByRole('link', { name: /Google/ }).getAttribute('href')).toBe('https://www.google.com/maps/search/?api=1&query=41.285%2C69.204')
    expect(within(a).getByText('Telegram').closest('a')?.getAttribute('href')).toBe('https://t.me/boyoqmarkaz')
    const b = document.querySelector('[data-shop="b"]') as HTMLElement
    expect(within(b).getByText('Yunusobod')).toBeInTheDocument()
    expect(within(b).getByText(/Xaritadagi joyi kiritilmagan/)).toBeInTheDocument()
    expect(within(b).queryByRole('link', { name: /Yandex|Google/ })).toBeNull()
  })

  it('a line priced from a product shows its photo; others show the section icon, also when the photo fails', async () => {
    previewEstimate.mockResolvedValueOnce(estimate)
    renderSmetaPage()
    await screen.findByText('Mebel Plus')
    const photo = screen.getByTestId('line-photo') as HTMLImageElement
    expect(photo.getAttribute('src')).toBe('https://cdn.example/paint.webp')
    expect(photo.getAttribute('loading')).toBe('lazy')
    expect(screen.getAllByTestId('line-icon')).toHaveLength(2)
    fireEvent.error(photo)
    expect(screen.queryByTestId('line-photo')).toBeNull()
    expect(screen.getAllByTestId('line-icon')).toHaveLength(3)
  })

  it('maps only the shops with a point, says some are missing, and a marker scrolls to its shop', async () => {
    const scrolled = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.id) } as typeof original
    previewEstimate.mockResolvedValueOnce(estimate)
    renderSmetaPage()
    const map = await screen.findByTestId('shops-map')
    expect(within(map).getAllByRole('button').map((b) => b.textContent)).toEqual(["marker Bo'yoq Markazi"])
    expect(screen.getByText(/Ba'zi do'konlar xaritada yo'q/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Bo'limlar bo'yicha/ }))
    fireEvent.click(within(map).getByRole('button'))
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith('smeta-shop-a'))
    expect(document.querySelector('[data-shop="a"]')).not.toBeNull()
    Element.prototype.scrollIntoView = original
  })

  it('an estimate with no shop at all (or from an older server) keeps the sections view and no map', async () => {
    previewEstimate.mockResolvedValueOnce({ ...ESTIMATE_RESPONSE, lines: [{ ...base, label: 'Ish haqi', unit_price: 1, total_uzs: 1, store_id: null }] })
    renderSmetaPage()
    await screen.findByText('Ish haqi')
    expect(screen.queryByTestId('shops-map')).toBeNull()
    expect(screen.queryByRole('button', { name: /Do'konlar bo'yicha/ })).toBeNull()
    expect(document.querySelector('[data-shop]')).toBeNull()
  })
})

describe('SmetaPage (guest estimate)', () => {
  const NOTE = "Narxlar taxminiy. Ro'yxatdan o'tsangiz, aniqlashtiriladi."
  afterEach(resetGuestMode)

  it('shows the note for a guest estimate', async () => {
    asGuest()
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, prices_approximate_for_guest: true })
    renderSmetaPage()
    expect(await screen.findByText(NOTE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Ro'yxatdan o'tish" })).toBeInTheDocument()
  })

  it('no note without the flag', async () => {
    asRegistered()
    previewEstimate.mockResolvedValue(ESTIMATE_RESPONSE)
    renderSmetaPage()
    await screen.findByText('Jami xarajat')
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.queryByRole('button', { name: "Ro'yxatdan o'tish" })).toBeNull()
  })

  it('a registered estimate says the catalog prices are approximate; a guest sees only the guest note', async () => {
    const CATALOG = "Narxlar taxminiy: do'kon katalogi narxlari asosida hisoblangan."
    asRegistered()
    previewEstimate.mockResolvedValue(ESTIMATE_RESPONSE)
    const { unmount } = renderSmetaPage()
    expect(await screen.findByText(CATALOG)).toBeInTheDocument()
    unmount()
    asGuest()
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, prices_approximate_for_guest: true })
    renderSmetaPage()
    await screen.findByText(NOTE)
    expect(screen.queryByText(CATALOG)).toBeNull()
  })

  it("the note's sign-up link asks for registration", async () => {
    const post = inAppWithChannel()
    asGuest()
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, prices_approximate_for_guest: true })
    renderSmetaPage()
    fireEvent.click(await screen.findByRole('button', { name: "Ro'yxatdan o'tish" }))
    expect(post).toHaveBeenCalledWith('{"feature":"market_prices"}')
  })

  it('guest market button asks for registration', async () => {
    const post = inAppWithChannel()
    asGuest()
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, market_prices_available: true, prices_approximate_for_guest: true })
    renderSmetaPage()
    fireEvent.click(await screen.findByText('Bozor narxlarini yangilash'))
    expect(post).toHaveBeenCalledWith('{"feature":"market_prices"}')
    expect(previewEstimate).not.toHaveBeenCalledWith(expect.anything(), { market: true })
  })

  it('registered market button unchanged', async () => {
    const post = inAppWithChannel()
    asRegistered()
    previewEstimate.mockResolvedValue({ ...ESTIMATE_RESPONSE, market_prices_available: true })
    renderSmetaPage()
    fireEvent.click(await screen.findByText('Bozor narxlarini yangilash'))
    await waitFor(() => expect(previewEstimate).toHaveBeenCalledWith('room-1', { market: true }))
    expect(post).not.toHaveBeenCalled()
  })

  it('locales carry the note', () => {
    expect(uz.smeta.guestPricesNote).toBe(NOTE)
    expect(ru.smeta.guestPricesNote).toBe('Цены ориентировочные. После регистрации они будут уточнены.')
    expect(en.smeta.guestPricesNote).toBe('Prices are approximate. Sign up to get them refined.')
    expect([uz.smeta.guestSignUp, ru.smeta.guestSignUp, en.smeta.guestSignUp]).toEqual(["Ro'yxatdan o'tish", 'Зарегистрироваться', 'Sign up'])
  })
})
