import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { ToastProvider } from '@/components/ui/Toast'
import { EMPTY_PRICE_BOOK, newProject, type FurnitureProject } from '@/features/mebel/engine'
import * as api from '@/lib/api'
import i18n, { type TKey } from '@/i18n'
import MebelProjectPage from './MebelProjectPage'

/** A sheet's real size is in its catalogue name: what is cut, or printed to be cut, waits for it. */
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof api>('@/lib/api')
  return { ...actual, getMebelProject: vi.fn(), saveMebelProject: vi.fn(), getPriceBook: vi.fn(), getMaterials: vi.fn(), listOffcuts: vi.fn(), cutMebelProject: vi.fn() }
})
vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

const t = (k: string, o?: Record<string, unknown>) => String(i18n.t(k as TKey, o))
const item = (id: string, name_uz: string) => ({ id, name_uz, store_name: null, price_uzs: 1000 }) as unknown as api.Material
const LISTS: Record<string, api.Material[]> = {
  hdf: [item('h', 'ХДФ лакированная 2500х2070х3мм Белый')],
  ldsp: [item('b', 'ЛДСП 16x2070x2800')],
}
/** Each list by its category; the rest of the shop answers at once. */
const catalog = (answers: Record<string, () => Promise<api.Material[]>>) =>
  vi.mocked(api.getMaterials).mockImplementation(({ category: c = '' } = {}) => answers[c]?.() ?? Promise.resolve(LISTS[c] ?? []))

let client: QueryClient
function mount(change: (p: FurnitureProject) => void = (p) => { p.defaults.back.materialId = 'h' }) {
  const project = newProject('Oshxona')
  project.cabinets = Array.from({ length: 6 }, (_, i) => ({ ...project.cabinets[0], id: `c${i}`, label: `M${i + 1}`, position: { x: i * 600, z: 0 } }))
  change(project)
  const row = { id: 'p1', name: 'Oshxona', data: project }
  vi.mocked(api.getMebelProject).mockResolvedValue(row)
  vi.mocked(api.saveMebelProject).mockResolvedValue(row)
  vi.mocked(api.cutMebelProject).mockResolvedValue({ ...row, cut_at: '2026-12-31T10:00:00Z' })
  const router = createMemoryRouter([{ path: '/mebel/:id', element: <MebelProjectPage /> }], { initialEntries: ['/mebel/p1'] })
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider><ConfirmProvider><RouterProvider router={router} /></ConfirmProvider></ToastProvider>
    </QueryClientProvider>,
  )
}
const cutButton = () => screen.findByRole('button', { name: t('mebel.offcuts.cut') })
const pdf = async () => {
  if (!screen.queryByRole('menu')) fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.export') }))
  return screen.getByRole('menuitem', { name: t('mebel.export_pdf') })
}
const print = vi.spyOn(window, 'print').mockImplementation(() => {})

beforeEach(() => {
  vi.clearAllMocks()
  onlineManager.setOnline(true)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.mocked(api.getPriceBook).mockResolvedValue(EMPTY_PRICE_BOOK)
  vi.mocked(api.listOffcuts).mockResolvedValue([])
})

describe('a project with a chosen sheet', () => {
  it('waits for the sheet\'s data to load, says so, and then cuts on its real size', async () => {
    let arrive = () => {}
    catalog({ hdf: () => new Promise((r) => { arrive = () => r(LISTS.hdf) }) })
    mount()
    await waitFor(() => expect(screen.getByRole('banner')).toHaveTextContent(t('mebel.sync.catalog_loading')))
    expect(await cutButton()).toBeDisabled()
    fireEvent.click(await pdf())
    expect(await pdf()).toHaveAttribute('aria-disabled', 'true')
    expect(print).not.toHaveBeenCalled()

    await act(async () => { arrive() })
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
    expect(screen.getByRole('banner')).not.toHaveTextContent(t('mebel.sync.catalog_loading'))
    expect(await pdf()).not.toHaveAttribute('aria-disabled')
    fireEvent.click(await pdf())
    expect(print).toHaveBeenCalledTimes(1)

    fireEvent.click(await cutButton())
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.offcuts.cut') }))
    await waitFor(() => expect(api.cutMebelProject).toHaveBeenCalled())
    // the largest piece left of a 2500 sheet; on the 2800 of the settings it would be 1576 long
    const hdf = vi.mocked(api.cutMebelProject).mock.calls[0][1].produced.filter((o) => o.material === 'back')
    expect(Math.max(...hdf.map((o) => o.length * o.width))).toBe(1276 * 1448)
  })

  it('says when the data did not load, and can be tried again', async () => {
    catalog({ hdf: () => Promise.reject(new Error('x')) })
    mount()
    const why = await screen.findByText(t('mebel.sync.catalog_failed'), { exact: false })
    expect(why).toHaveAttribute('role', 'alert')
    expect(await cutButton()).toBeDisabled()
    expect(await pdf()).toHaveAttribute('aria-disabled', 'true')
    catalog({})
    fireEvent.click(within(why).getByRole('button', { name: t('mebel.retry') }))
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
    expect(screen.queryByText(t('mebel.sync.catalog_failed'), { exact: false })).toBeNull()
    expect(await pdf()).not.toHaveAttribute('aria-disabled')
  })

  it('without internet does not say the data is on its way', async () => {
    onlineManager.setOnline(false)
    // the project itself is read whatever the browser says of the network
    catalog({})
    mount()
    expect(await screen.findByText(t('mebel.sync.catalog_failed'), { exact: false })).toBeInTheDocument()
    await act(async () => { onlineManager.setOnline(true) })
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
  })

  it.each([['board', 'ldsp', (p: FurnitureProject) => { p.defaults.board.materialId = 'b' }],
    ['door', 'ldsp', (p: FurnitureProject) => { p.defaults.facade.materialId = 'b' }]])('a %s waits for the %s list', async (_, list, choose) => {
    catalog({ [list]: () => Promise.reject(new Error('x')) })
    mount(choose)
    expect(await screen.findByText(t('mebel.sync.catalog_failed'), { exact: false })).toBeInTheDocument()
    expect(await cutButton()).toBeDisabled()
  })
})

describe('a catalogue request that never gets an answer', () => {
  /** The categories whose requests are lost on the way, and every one asked for. */
  let lost: string[] = []
  let asked: string[] = []
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    // the app's own setting (lib/queryClient): one more try by itself
    client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
    asked = []
    vi.mocked(api.getMaterials).mockImplementation((await vi.importActual<typeof api>('@/lib/api')).getMaterials)
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const category = new URL(url).searchParams.get('category') ?? ''
      asked.push(category)
      return lost.includes(category) ? new Promise(() => {}) : Promise.resolve(Response.json({ items: LISTS[category] ?? [], total: 1 }))
    }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

  it('counts as failed after a while, and "Qayta urinish" asks again', async () => {
    lost = ['hdf']
    mount()
    await waitFor(() => expect(screen.getByRole('banner')).toHaveTextContent(t('mebel.sync.catalog_loading')))
    await pass(45_000)
    const why = screen.getByText(t('mebel.sync.catalog_failed'), { exact: false })
    expect(await cutButton()).toBeDisabled()
    lost = []
    fireEvent.click(within(why).getByRole('button', { name: t('mebel.retry') }))
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
    expect(await pdf()).not.toHaveAttribute('aria-disabled')
  })

  it('is asked again by itself once, so a connection that came back needs no click', async () => {
    lost = ['hdf']
    mount()
    await waitFor(() => expect(asked).toContain('hdf'))
    lost = []
    await pass(22_000)
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
    expect(asked.filter((c) => c === 'hdf')).toHaveLength(2)
  })
})

describe('a slow connection that still works', () => {
  const PRODUCTS = Array.from({ length: 250 }, (_, i) => item(`b${i}`, `ЛДСП ${i} 16x2070x2800`))
  /** Answers for LDSP: how long each of its requests takes, by its page and by how many times that page was asked for. */
  let takes: (page: number, time: number) => number = () => 0
  let asked: number[] = []
  let products = PRODUCTS
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
    asked = []
    products = PRODUCTS
    vi.mocked(api.getMaterials).mockImplementation((await vi.importActual<typeof api>('@/lib/api')).getMaterials)
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const q = new URL(url).searchParams
      const page = Number(q.get('page'))
      if (q.get('category') !== 'ldsp') return Promise.resolve(Response.json({ items: [], total: 0 }))
      asked.push(page)
      const ms = takes(page, asked.filter((p) => p === page).length)
      return new Promise((r) => { if (ms < Infinity) setTimeout(() => r(Response.json({ items: products.slice((page - 1) * 100, page * 100), total: products.length })), ms) })
    }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const open = async () => {
    mount((p) => { p.defaults.board = { materialId: 'b249', thickness: 16 } })
    await waitFor(() => expect(asked).toEqual([1]))
  }
  const on = async () => {
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
    expect(await pdf()).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByText(t('mebel.sync.catalog_failed'), { exact: false })).toBeNull()
  }

  it('a list of three pages, 8 seconds each, comes by itself', async () => {
    takes = () => 8_000
    await open()
    await pass(21_000)
    expect(await cutButton()).toBeDisabled()
    await pass(4_000)
    await on()
    expect(asked).toEqual([1, 2, 3])
  })

  it('a page that comes after the time is up is kept: no press, no second message', async () => {
    products = PRODUCTS.slice(230)
    takes = (_, time) => (time === 1 ? 23_000 : Infinity)
    await open()
    await pass(24_000)
    await on()
    // the second request never comes: what is on the screen stays
    await pass(40_000)
    await on()
  })

  it('a page lost in the middle: the message and the retry', async () => {
    takes = (page) => (page === 2 ? Infinity : 1_000)
    await open()
    await pass(46_000)
    const why = screen.getByText(t('mebel.sync.catalog_failed'), { exact: false })
    expect(await cutButton()).toBeDisabled()
    takes = () => 1_000
    fireEvent.click(within(why).getByRole('button', { name: t('mebel.retry') }))
    await pass(4_000)
    await on()
  })
})

describe('what does not hold the cutting up', () => {
  const free = async () => {
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
    expect(await pdf()).not.toHaveAttribute('aria-disabled')
    for (const k of ['catalog_failed', 'catalog_loading']) expect(screen.getByRole('banner')).not.toHaveTextContent(t(`mebel.sync.${k}`))
  }

  it('a sheet that has left the catalogue: only the warning on its layout', async () => {
    catalog({ hdf: () => Promise.resolve([]) })
    mount()
    await free()
    fireEvent.click(screen.getByRole('tab', { name: t('mebel.tab.nesting') }))
    expect(within(screen.getByTestId('mebel-result')).getByRole('alert')).toHaveTextContent(t('mebel.nest.sheet_guessed', { l: 2800, w: 2070 }))
  })

  it('a list no chosen sheet is in', async () => {
    const fail = () => Promise.reject(new Error('x'))
    catalog({ ldsp: fail, mdf: fail, kromka: fail })
    mount()
    await free()
  })

  it('a project with no sheet chosen', async () => {
    catalog({ ldsp: () => new Promise(() => {}), hdf: () => Promise.reject(new Error('x')) })
    mount(() => {})
    await free()
  })

  it('a list read earlier that could not be read again', async () => {
    client.setQueryData(['mebel', 'catalog', 'hdf'], LISTS.hdf, { updatedAt: 1 })
    catalog({ hdf: () => Promise.reject(new Error('x')) })
    mount()
    await waitFor(() => expect(client.getQueryState(['mebel', 'catalog', 'hdf'])?.status).toBe('error'))
    await free()
  })
})
