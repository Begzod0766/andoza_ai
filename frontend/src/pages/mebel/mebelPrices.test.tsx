import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { ToastProvider } from '@/components/ui/Toast'
import { EMPTY_PRICE_BOOK, newProject, type FurnitureProject, type PriceBook } from '@/features/mebel/engine'
import * as api from '@/lib/api'
import i18n, { type TKey } from '@/i18n'
import MebelProjectPage from './MebelProjectPage'

/** The price book, the price tab, the summary bar and the PDF's prices. */
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof api>('@/lib/api')
  return { ...actual, getMebelProject: vi.fn(), saveMebelProject: vi.fn(), getPriceBook: vi.fn(), savePriceBook: vi.fn(), getMaterials: vi.fn(), listOffcuts: vi.fn() }
})
vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

const t = (k: string, o?: Record<string, unknown>) => String(i18n.t(k as TKey, o))
const item = (id: string, name_uz: string, price_uzs: number) => ({ id, name_uz, store_name: null, price_uzs }) as unknown as api.Material
const SHOP: Record<string, api.Material[]> = {
  ldsp: [item('b', 'ЛДСП 18x2070x2800 Egger W1000 Белый премиум, матовый', 600000)],
  mdf: [item('m', 'МДФ 18x1220x2800', 900000)],
  hdf: [item('h', 'ХДФ 3x2070x2800', 150000)],
}
const FULL: PriceBook = {
  ...EMPTY_PRICE_BOOK, cutPerSheet: 40000, markupPercent: 10,
  sheets: { board16: 480000, board18: 556000, back: 120000, mdfM2: 350000 },
  bandingPerMeter: { '0.4': 1500, '0.8': 2000, '1': 2500, '2': 3000 },
  bandPerMeter: { '0.4': 900, '0.8': 1400, '1': 1600, '2': 2500 },
  hardware: { leg: 2000, confirmat: 300, shelfPin: 200, nail: 50, hinge: 9000, handle: 12000, hanger: 8000, slide: 45000 },
}

function mount(change: (p: FurnitureProject) => void = () => {}) {
  const project = newProject('Oshxona')
  change(project)
  const row = { id: 'p1', name: 'Oshxona', data: project }
  vi.mocked(api.getMebelProject).mockResolvedValue(row)
  vi.mocked(api.saveMebelProject).mockResolvedValue(row)
  const router = createMemoryRouter([{ path: '/mebel/:id', element: <MebelProjectPage /> }], { initialEntries: ['/mebel/p1'] })
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider><ConfirmProvider><RouterProvider router={router} /></ConfirmProvider></ToastProvider>
    </QueryClientProvider>,
  )
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.getPriceBook).mockResolvedValue(FULL)
  vi.mocked(api.savePriceBook).mockImplementation(async (pb) => pb)
  vi.mocked(api.listOffcuts).mockResolvedValue([])
  vi.mocked(api.getMaterials).mockImplementation(async ({ category = '' } = {}) => SHOP[category] ?? [])
})
afterEach(() => vi.restoreAllMocks())

const bar = async () => within(await screen.findByRole('group', { name: t('mebel.summary.label') })).getByRole('button', { name: new RegExp(`^${t('mebel.summary.price_label')}`) })
/** The price tab on the page. */
const priceTab = async () => {
  fireEvent.click(await screen.findByRole('tab', { name: t('mebel.tab.bom') }))
  return within(screen.getByTestId('mebel-result'))
}
const dialog = async () => {
  fireEvent.click(await screen.findByRole('button', { name: t('mebel.price_book') }))
  return within(await screen.findByRole('dialog'))
}
const save = async (d: Awaited<ReturnType<typeof dialog>>) => {
  fireEvent.click(d.getByRole('button', { name: t('mebel.save') }))
  await waitFor(() => expect(api.savePriceBook).toHaveBeenCalled())
  return vi.mocked(api.savePriceBook).mock.calls[0][0]
}
/** What the PDF holds of the price: opens the menu, prints. */
const pdf = async () => {
  let held = ''
  const print = vi.spyOn(window, 'print').mockImplementation(() => { held = screen.getByTestId('mebel-print').textContent! })
  fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.export') }))
  await waitFor(() => expect(screen.getByRole('menuitem', { name: t('mebel.export_pdf') })).not.toHaveAttribute('aria-disabled'))
  fireEvent.click(screen.getByRole('menuitem', { name: t('mebel.export_pdf') }))
  await waitFor(() => expect(print).toHaveBeenCalled())
  return held
}
const MONEY = /\d{1,3}(\s\d{3})+/

describe('the band\'s own price (cutting-6)', () => {
  it('is typed in the price book beside the rate for the work, each named for what it is', async () => {
    vi.mocked(api.getPriceBook).mockResolvedValue({ ...FULL, bandPerMeter: EMPTY_PRICE_BOOK.bandPerMeter })
    mount()
    expect(await bar()).toHaveTextContent(t('mebel.summary.unpriced', { count: 2 }))
    const d = await dialog()
    for (const [k, v] of [['0.4', '900'], ['0.8', '1400'], ['1', '1600'], ['2', '2500']]) {
      const [band, work] = [t('mebel.pb.band', { t: k }), t('mebel.pb.banding', { t: k })]
      expect(band).not.toBe(work)
      fireEvent.change(d.getByLabelText(band), { target: { value: v } })
      expect(d.getByLabelText<HTMLInputElement>(work).value).not.toBe('')
    }
    const saved = await save(d)
    expect(saved.bandPerMeter).toEqual(FULL.bandPerMeter)
    expect(saved.bandingPerMeter).toEqual(FULL.bandingPerMeter)
    await waitFor(async () => expect(await bar()).not.toHaveTextContent(/narxsiz/))
    const tab = await priceTab()
    expect(tab.queryByText(t('mebel.unpriced'))).toBeNull()
    expect(tab.getByText(t('mebel.total'))).toBeInTheDocument()
  })

  it.each(['uz', 'ru', 'en'])('the two are told apart in %s', async (lng) => {
    await i18n.changeLanguage(lng)
    try {
      const names = ['0.4', '0.8', '1', '2'].flatMap((k) => [t('mebel.pb.band', { t: k }), t('mebel.pb.banding', { t: k })])
      expect(new Set(names).size).toBe(8)
      expect(t('mebel.pb.banding', { t: '1' })).toMatch(/ishi|Работа|work/)
      expect(t('mebel.pb.band', { t: '1' })).not.toMatch(/ishi|абот|work/)
    } finally {
      await i18n.changeLanguage('uz')
    }
  })
})

describe('a total that leaves lines out (cutting-7)', () => {
  it('says so in the summary bar and under the price tab, with the number of lines', async () => {
    vi.mocked(api.getPriceBook).mockResolvedValue({ ...FULL, hardware: { ...FULL.hardware, hinge: null, handle: null, nail: null } })
    mount()
    await waitFor(async () => expect(await bar()).toHaveTextContent(t('mebel.summary.unpriced', { count: 3 })))
    expect(await bar()).toHaveAccessibleName(expect.stringContaining(t('mebel.summary.unpriced', { count: 3 })))
    const tab = await priceTab()
    expect(tab.getByText(t('mebel.total_unpriced', { count: 3 }))).toBeInTheDocument()
    expect(await pdf()).toContain(t('mebel.total_unpriced', { count: 3 }))
  })
})

describe('the materials in the price book (cutting-8)', () => {
  const labels = (d: Awaited<ReturnType<typeof dialog>>) => d.getAllByRole('textbox').map((x) => (x as HTMLInputElement).labels![0].textContent)

  it('the doors\' MDF has a row of its own for 1 m², with no sheet price in it', async () => {
    mount((p) => { p.defaults.board.materialId = 'b'; p.defaults.facade = { kind: 'mdf', materialId: 'm', thickness: 18, gap: 2 } })
    await waitFor(async () => expect(await bar()).toHaveTextContent(MONEY))
    const d = await dialog()
    const label = t('mebel.pb.door_m2', { name: SHOP.mdf[0].name_uz })
    expect(label).toContain('1 m²')
    const row = await waitFor(() => d.getByLabelText<HTMLInputElement>(label))
    expect(row.placeholder).toBe('')
    expect(d.getByRole('heading', { name: t('mebel.pb.doors') })).toBeInTheDocument()
    expect(labels(d).filter((l) => l!.includes('МДФ'))).toHaveLength(1)
    // the board's row still hints its catalogue price, which is a sheet's
    expect(d.getByLabelText<HTMLInputElement>(SHOP.ldsp[0].name_uz).placeholder).toMatch(/600.000/)
    fireEvent.change(row, { target: { value: '420000' } })
    expect((await save(d)).materials).toEqual({ m: 420000 })
  })

  it('a board used for the body and the doors is listed once', async () => {
    mount((p) => { p.defaults.board.materialId = 'b'; p.defaults.facade = { kind: 'ldsp', materialId: 'b', thickness: 18, gap: 2 } })
    await waitFor(async () => expect(await bar()).toHaveTextContent(MONEY))
    const d = await dialog()
    await waitFor(() => expect(labels(d).filter((l) => l === SHOP.ldsp[0].name_uz)).toHaveLength(1))
    expect(d.queryByRole('heading', { name: t('mebel.pb.doors') })).toBeNull()
  })
})

describe('without the price book (cutting-17)', () => {
  /** A board with a price in the shop: a total could be made of it alone. */
  const chosen = (p: FurnitureProject) => { p.defaults.board.materialId = 'b' }
  const nothingPriced = (tab: Awaited<ReturnType<typeof priceTab>>) => {
    const [head, ...lines] = tab.getAllByRole('row')
    expect(head).toBeInTheDocument()
    expect(lines.length).toBeGreaterThan(5)
    for (const line of lines) {
      expect(line.lastElementChild).toHaveTextContent(/^—$/)
      expect(line).not.toHaveTextContent(t('mebel.unpriced'))
    }
    expect(tab.queryByText(MONEY)).toBeNull()
  }

  it('while it loads the price tab shows — and says why; the prices come with it', async () => {
    let arrive = (_: PriceBook) => {}
    vi.mocked(api.getPriceBook).mockReturnValue(new Promise((r) => { arrive = r }))
    mount(chosen)
    await screen.findAllByText(/Egger/)
    const tab = await priceTab()
    nothingPriced(tab)
    expect(tab.getByTestId('prices-missing')).toHaveTextContent(t('mebel.sync.prices_loading'))
    expect(tab.queryByRole('button', { name: t('mebel.retry') })).toBeNull()
    expect(await bar()).toHaveTextContent(/^—$/)
    await act(async () => { arrive(FULL) })
    await waitFor(async () => expect(await bar()).toHaveTextContent(MONEY))
    expect(tab.queryByTestId('prices-missing')).toBeNull()
    expect(tab.getAllByText(MONEY).length).toBeGreaterThan(3)
  })

  it('when it failed: —, a message and a retry that brings the prices', async () => {
    vi.mocked(api.getPriceBook).mockRejectedValueOnce(new Error('x'))
    mount(chosen)
    await screen.findAllByText(/Egger/)
    const tab = await priceTab()
    const why = await tab.findByRole('alert')
    expect(why).toHaveTextContent(t('mebel.sync.prices_failed'))
    nothingPriced(tab)
    expect(screen.queryByText(t('mebel.warning.unpriced'))).toBeNull()
    fireEvent.click(within(why).getByRole('button', { name: t('mebel.retry') }))
    await waitFor(() => expect(tab.getAllByText(MONEY).length).toBeGreaterThan(3))
    expect(tab.queryByRole('alert')).toBeNull()
    expect(api.getPriceBook).toHaveBeenCalledTimes(2)
  })

  it('the PDF then has no prices, says why, and has nothing to press', async () => {
    vi.mocked(api.getPriceBook).mockRejectedValue(new Error('x'))
    mount(chosen)
    await screen.findAllByText(/Egger/)
    const tab = await priceTab()
    await tab.findByRole('alert')
    const held = await pdf()
    expect(held).toContain(t('mebel.sync.prices_failed'))
    expect(held).not.toContain(t('mebel.retry'))
    expect(held).not.toMatch(/\d\s?so['ʻ’]m/)
    expect(held).not.toContain('600 000')
  })
})
