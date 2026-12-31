import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MebelOffcutsPage from './MebelOffcutsPage'
import * as api from '@/lib/api'
import i18n from '@/i18n'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { ToastProvider } from '@/components/ui/Toast'

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof api>('@/lib/api')
  return { ...actual, listOffcuts: vi.fn(), addOffcut: vi.fn(), deleteOffcut: vi.fn(), listMebelProjects: vi.fn(), getMaterials: vi.fn() }
})

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)
const off = (o: Partial<api.MebelOffcut>): api.MebelOffcut => ({
  id: 'o1', material: 'board', materialId: null, thickness: 18, length: 800, width: 600, source_project_id: null, created_at: '2026-11-01T10:00:00Z', ...o,
})

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider><ConfirmProvider>
        <MemoryRouter><MebelOffcutsPage /></MemoryRouter>
      </ConfirmProvider></ToastProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.listMebelProjects).mockResolvedValue([{ id: 'p1', name: 'Oshxona', updated_at: '2026-11-01T10:00:00Z' }])
  vi.mocked(api.getMaterials).mockResolvedValue([])
})

describe('MebelOffcutsPage', () => {
  it('lists offcuts grouped by material and thickness, with where they came from', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([
      off({ id: 'a', source_project_id: 'p1' }),
      off({ id: 'b', length: 1200, width: 400 }),
      off({ id: 'c', material: 'back', thickness: 4, length: 900, width: 500 }),
    ])
    mount()
    const board = (await screen.findByRole('heading', { name: t('mebel.offcuts.group', { m: t('mebel.material.board'), t: 18 }) })).closest('section')!
    expect(within(board).getAllByRole('listitem')).toHaveLength(2)
    expect(within(board).getByText(/Oshxona/)).toBeInTheDocument()
    expect(within(board).getByText(new RegExp(t('mebel.offcuts.by_hand')))).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: t('mebel.offcuts.group', { m: t('mebel.material.back'), t: 4 }) })).toBeInTheDocument()
  })

  it('says when the store is empty', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    mount()
    expect(await screen.findByText(t('mebel.offcuts.empty'))).toBeInTheDocument()
  })

  it('adds an offcut by hand', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    vi.mocked(api.addOffcut).mockResolvedValue(off({}))
    mount()
    await screen.findByText(t('mebel.offcuts.empty'))
    fireEvent.change(screen.getByLabelText(t('mebel.offcuts.length_grain')), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText(t('mebel.free.width')), { target: { value: '450' } })
    fireEvent.click(screen.getByRole('button', { name: t('mebel.offcuts.add') }))
    await waitFor(() => expect(api.addOffcut).toHaveBeenCalledWith({ material: 'board', materialId: null, thickness: 18, length: 1000, width: 450 }))
  })

  // The workshop buys sheets of 5600 mm; the store took no side over 5000 (review 2026-12-31, server-8).
  it.each([[5580, 640, true], [10000, 200, true], [10001, 640, false], [5580, 199, false]])('a piece of %s × %s typed by hand: taken %s', async (length, w, taken) => {
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    vi.mocked(api.addOffcut).mockResolvedValue(off({}))
    mount()
    await screen.findByText(t('mebel.offcuts.empty'))
    fireEvent.change(screen.getByLabelText(t('mebel.offcuts.length_grain')), { target: { value: String(length) } })
    fireEvent.change(screen.getByLabelText(t('mebel.free.width')), { target: { value: String(w) } })
    const add = screen.getByRole('button', { name: t('mebel.offcuts.add') })
    if (!taken) return expect(add).toBeDisabled()
    fireEvent.click(add)
    await waitFor(() => expect(api.addOffcut).toHaveBeenCalledWith(expect.objectContaining({ length, width: w })))
  })

  it('what the server\'s checks refuse is said in a sentence', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    vi.mocked(api.addOffcut).mockRejectedValue(new Error('{"detail":[{"type":"less_than_equal","loc":["body","length"],"msg":"Input should be less than or equal to 5000"}]}'))
    mount()
    await screen.findByText(t('mebel.offcuts.empty'))
    fireEvent.change(screen.getByLabelText(t('mebel.offcuts.length_grain')), { target: { value: '5580' } })
    fireEvent.change(screen.getByLabelText(t('mebel.free.width')), { target: { value: '640' } })
    fireEvent.click(screen.getByRole('button', { name: t('mebel.offcuts.add') }))
    expect(await screen.findByText(t('errors.refused'))).toBeInTheDocument()
  })

  it('deleting asks first', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([off({})])
    vi.mocked(api.deleteOffcut).mockResolvedValue()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.delete') }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: t('mebel.delete') }))
    await waitFor(() => expect(api.deleteOffcut).toHaveBeenCalledWith('o1'))
  })

  it('thickness is picked from the board sizes, and a fraction is not accepted', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    mount()
    await screen.findByText(t('mebel.offcuts.empty'))
    const thick = screen.getByLabelText(t('mebel.offcuts.thickness')) as HTMLSelectElement
    expect([...thick.options].map(o => o.value)).toEqual(['16', '18'])
    fireEvent.change(screen.getByLabelText(t('mebel.offcuts.length_grain')), { target: { value: '719.6' } })
    fireEvent.change(screen.getByLabelText(t('mebel.free.width')), { target: { value: '450' } })
    expect(screen.getByRole('button', { name: t('mebel.offcuts.add') })).toBeDisabled()
  })

  it('a store that did not load says so and can be tried again; it is not called empty', async () => {
    vi.mocked(api.listOffcuts).mockRejectedValueOnce(new Error('x')).mockResolvedValue([off({})])
    mount()
    expect(await screen.findByText(t('mebel.sync.offcuts_load_failed'))).toBeInTheDocument()
    expect(screen.queryByText(t('mebel.offcuts.empty'))).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t('mebel.retry') }))
    expect(await screen.findByText('800 × 600')).toBeInTheDocument()
  })

  it('an offcut that could not be deleted says so', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([off({})])
    vi.mocked(api.deleteOffcut).mockRejectedValue(new Error('x'))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.delete') }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.delete') }))
    expect(await screen.findByText(t('mebel.sync.offcut_delete_failed'))).toBeInTheDocument()
  })

  // A focused number field steps with the wheel in a browser; jsdom does not, so this checks that
  // the field lets go of the focus (e2e/mebel.spec.ts turns a real wheel).
  it('turning the wheel over a size lets go of the field', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    mount()
    const length = await screen.findByLabelText(t('mebel.offcuts.length_grain'))
    length.focus()
    fireEvent.wheel(length, { deltaY: 100 })
    expect(length).not.toHaveFocus()
  })

  it('an HDF piece has its own thicknesses to pick from, and is sent with the one picked', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    vi.mocked(api.addOffcut).mockResolvedValue(off({}))
    mount()
    fireEvent.change(await screen.findByLabelText(t('mebel.free.material')), { target: { value: 'back' } })
    const thick = screen.getByLabelText<HTMLSelectElement>(t('mebel.offcuts.thickness'))
    expect([...thick.options].map(o => o.value)).toEqual(['2.5', '3', '4'])
    expect(thick).toHaveValue('3') // as in a new project
    fireEvent.change(thick, { target: { value: '2.5' } })
    fireEvent.change(screen.getByLabelText(t('mebel.offcuts.length_grain')), { target: { value: '1200' } })
    fireEvent.change(screen.getByLabelText(t('mebel.free.width')), { target: { value: '900' } })
    fireEvent.click(screen.getByRole('button', { name: t('mebel.offcuts.add') }))
    await waitFor(() => expect(api.addOffcut).toHaveBeenCalledWith({ material: 'back', materialId: null, thickness: 2.5, length: 1200, width: 900 }))
  })

  it('a 2.5 mm piece is listed with its thickness, in the language\'s own decimals', async () => {
    vi.mocked(api.listOffcuts).mockResolvedValue([off({ material: 'back', thickness: 2.5, length: 1200, width: 900 }), off({ id: 'o2', material: 'back', thickness: 3 })])
    await i18n.changeLanguage('ru')
    try {
      mount()
      const group = (await screen.findByRole('heading', { name: 'ХДФ 2,5 мм' })).closest('section')!
      expect(within(group).getAllByRole('listitem').map(li => li.textContent)).toEqual([expect.stringContaining('1200 × 900')])
      fireEvent.change(screen.getByLabelText(t('mebel.free.material')), { target: { value: 'back' } })
      expect([...screen.getByLabelText<HTMLSelectElement>(t('mebel.offcuts.thickness')).options].map(o => o.text)).toEqual(['2,5', '3', '4'])
    } finally {
      await i18n.changeLanguage('uz')
    }
  })

  it('choosing a sheet sets the thickness its name gives', async () => {
    const item = (id: string, name_uz: string) => ({ id, name_uz, store_name: null, price_uzs: 1 }) as unknown as api.Material
    vi.mocked(api.listOffcuts).mockResolvedValue([])
    vi.mocked(api.getMaterials).mockImplementation(async ({ category: c } = {}) => (c === 'hdf'
      ? [item('h4', 'ХДФ 2500х2070х4мм'), item('h', 'ХДФ белый')]
      : [item('b16', 'ЛДСП 16x2070x2800')]))
    mount()
    const pick = async (id: string) => {
      await waitFor(() => expect([...screen.getByLabelText<HTMLSelectElement>(t('mebel.board_material')).options].map(o => o.value)).toContain(id))
      fireEvent.change(screen.getByLabelText(t('mebel.board_material')), { target: { value: id } })
      return screen.getByLabelText(t('mebel.offcuts.thickness'))
    }
    expect(await pick('b16')).toHaveValue('16')
    fireEvent.change(screen.getByLabelText(t('mebel.free.material')), { target: { value: 'back' } })
    expect(await pick('h4')).toHaveValue('4')
    // a name that gives none changes nothing
    fireEvent.change(screen.getByLabelText(t('mebel.offcuts.thickness')), { target: { value: '2.5' } })
    expect(await pick('h')).toHaveValue('2.5')
  })
})
