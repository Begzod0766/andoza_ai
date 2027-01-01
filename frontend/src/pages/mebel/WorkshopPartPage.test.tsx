import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import WorkshopPartPage from './WorkshopPartPage'
import * as api from '@/lib/api'
import { ApiError } from '@/lib/api/client'
import i18n from '@/i18n'
import { computeProject, EMPTY_PRICE_BOOK, newProject, type FurnitureProject, type Part } from '@/features/mebel/engine'
import { materialKey, partFingerprint, partLabels } from '@/features/mebel/export/labels'
import { formatMm } from '@/features/mebel/ui/format'

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof api>('@/lib/api')
  return { ...actual, getPublicMebelProject: vi.fn(), getMaterials: vi.fn() }
})
// The 3D view needs WebGL: a stand-in that shows what it was given.
vi.mock('@/features/mebel/three/CabinetView', () => ({
  CabinetView: ({ parts, selectedPartId }: { parts: Part[]; selectedPartId: string | null }) => (
    <div data-testid="cabinet-view" data-parts={parts.length} data-selected={selectedPartId ?? ''} />
  ),
}))

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)

function project(): FurnitureProject {
  const p = newProject('Oshxona')
  p.cabinets = [
    { ...p.cabinets[0], id: 'c1', label: 'M1' },
    { ...p.cabinets[0], id: 'c2', label: 'M2', position: { x: 600, z: 0 } },
  ]
  p.freeParts = [{ id: 'f1', label: 'D #1', name: 'Stoleshnitsa', length: 2400, width: 600, qty: 1, material: 'board', grain: 'length', edges: { L1: null, L2: null, W1: null, W2: null } }]
  return p
}
const parts = () => computeProject(project(), EMPTY_PRICE_BOOK, {}).parts
const drilled = () => parts().find(p => p.cabinetId === 'c1' && (p.holes?.length ?? 0) > 0)!
const fp = (p: Part) => partFingerprint(p, materialKey(p))

let location = ''
function Probe() {
  location = useLocation().search
  return null
}

function mount(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/d/:token" element={<><WorkshopPartPage /><Probe /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'Oshxona Karimov', data: project() })
  vi.mocked(api.getMaterials).mockResolvedValue([])
})

describe('WorkshopPartPage', () => {
  it('opens without signing in and shows the scanned part: size, material, holes', async () => {
    const part = drilled()
    mount(`/d/tok?p=${encodeURIComponent(part.id)}&v=${fp(part)}`)
    const card = await screen.findByTestId('workshop-part')
    expect(api.getPublicMebelProject).toHaveBeenCalledWith('tok')
    expect(screen.getByText('Oshxona Karimov')).toBeInTheDocument()
    expect(card).toHaveTextContent(t(`mebel.part.${part.role}`))
    expect(card).toHaveTextContent('M1')
    expect(card).toHaveTextContent(`${formatMm(part.finished.length)} × ${formatMm(part.finished.width)} × ${formatMm(part.thickness)}`)
    expect(card).toHaveTextContent(t('mebel.material.board'))
    const holes = screen.getByRole('table', { name: t('mebel.drill.holes') })
    expect(within(holes).getAllByRole('row')).toHaveLength(1 + part.holes!.length)
    expect(screen.queryByText(t('mebel.workshop.changed'))).toBeNull()
  })

  it('a cabinet with its back in a groove: the worker sees where to cut it, and the banded edges by name', async () => {
    const p = project()
    p.defaults.back.kind = 'hdf_groove'
    vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'Oshxona', data: p })
    const side = computeProject(p, EMPTY_PRICE_BOOK, {}).parts.find(x => x.role === 'side_left')!
    mount(`/d/tok?p=${encodeURIComponent(side.id)}&v=${fp(side)}`)
    const card = await screen.findByTestId('workshop-part')
    expect(card).toHaveTextContent(`${t('mebel.edge_side.front')} 2 · ${t('mebel.edge_side.top')} 0.4`)
    expect(screen.getByTestId('groove-row')).toHaveTextContent(t('mebel.drill.groove_line', { from: '16', w: '4', d: '8' }))
    expect(screen.queryByText(t('mebel.workshop.changed'))).toBeNull()
  })

  it('shows no price text', async () => {
    const part = drilled()
    mount(`/d/tok?p=${encodeURIComponent(part.id)}`)
    await screen.findByTestId('workshop-part')
    expect(document.body.textContent).not.toMatch(/UZS|so'm|сум/)
  })

  it('a 404 says the link no longer works', async () => {
    vi.mocked(api.getPublicMebelProject).mockRejectedValue(new ApiError('Not found', 404))
    mount('/d/bad?p=x')
    expect(await screen.findByText(t('mebel.workshop.gone'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('mebel.workshop.retry') })).toBeNull()
  })

  it.each([
    ['a 429', new ApiError('Juda ko\'p so\'rov', 429)],
    ['a network error', new TypeError('Failed to fetch')],
  ])('%s offers a retry, not "gone"', async (_, err) => {
    vi.mocked(api.getPublicMebelProject).mockRejectedValueOnce(err)
    const part = drilled()
    mount(`/d/tok?p=${encodeURIComponent(part.id)}`)
    expect(await screen.findByText(t('mebel.workshop.load_failed'))).toBeInTheDocument()
    expect(screen.queryByText(t('mebel.workshop.gone'))).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: t('mebel.workshop.retry') }))
    expect(await screen.findByTestId('workshop-part')).toBeInTheDocument()
    expect(api.getPublicMebelProject).toHaveBeenCalledTimes(2)
  })

  it('a part not in the project says so', async () => {
    mount('/d/tok?p=nope')
    expect(await screen.findByText(t('mebel.workshop.part_missing'))).toBeInTheDocument()
    expect(screen.queryByTestId('workshop-part')).toBeNull()
  })

  it('a changed part is flagged; an unchanged one is not', async () => {
    const part = drilled()
    mount(`/d/tok?p=${encodeURIComponent(part.id)}&v=zzzzzz`)
    expect(await screen.findByText(t('mebel.workshop.changed'))).toBeInTheDocument()
    expect(screen.getByTestId('workshop-part')).toBeInTheDocument()
  })

  describe('a label whose number went to another part', () => {
    const urlOf = (from: Part[], id: string) => partLabels(from, { token: 'tok', origin: '', labelOf: () => '', materialName: () => '' }).find(l => l.partId === id)!.url
    const shelfAdded = () => {
      const p = project()
      p.cabinets[0].shelves = 2
      vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'Oshxona', data: p })
      return computeProject(p, EMPTY_PRICE_BOOK, {}).parts
    }
    const back = (all: Part[]) => all.find(p => p.role === 'back' && p.cabinetId === 'c1')!

    it('says so, shows the part the label is for, and does not call the other one its new size', async () => {
      const was = back(parts())
      const now = shelfAdded()
      const other = now.find(p => p.id === was.id)!
      mount(urlOf(parts(), was.id))
      const card = await screen.findByTestId('workshop-part')
      const notice = screen.getByRole('status')
      expect(notice).toHaveTextContent(t('mebel.workshop.number_taken', { id: was.id }))
      expect(notice).toHaveTextContent(t('mebel.workshop.label_part_now', { name: t('mebel.part.back'), id: back(now).id }))
      expect(card).toHaveTextContent(t('mebel.part.back'))
      expect(card).not.toHaveTextContent(t(`mebel.part.${other.role}`))
      expect(screen.queryByText(t('mebel.workshop.changed'))).toBeNull()
      // what has the number now is one tap away, and has nothing to do with the label any more
      fireEvent.click(screen.getByRole('button', { name: t('mebel.workshop.show_number', { id: was.id }) }))
      expect(screen.getByTestId('workshop-part')).toHaveTextContent(t(`mebel.part.${other.role}`))
      expect(screen.queryByRole('status')).toBeNull()
      expect(location).toBe(`?p=${was.id}`)
    })

    it('with the label\'s part gone, names it and shows no other', async () => {
      const shelf = parts().find(p => p.role === 'shelf' && p.cabinetId === 'c1')!
      const p = project()
      p.cabinets[0].shelves = 0
      vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'Oshxona', data: p })
      mount(urlOf(parts(), shelf.id))
      expect(await screen.findByText(t('mebel.workshop.number_taken', { id: shelf.id }))).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent(t('mebel.workshop.label_part_gone', { name: t('mebel.part.shelf') }))
      expect(screen.queryByTestId('workshop-part')).toBeNull()
    })

    it('a label printed before ?k works as it always did', async () => {
      const was = back(parts())
      const now = shelfAdded()
      mount(urlOf(parts(), was.id).replace(/&k=.*$/, ''))
      const card = await screen.findByTestId('workshop-part')
      expect(card).toHaveTextContent(t(`mebel.part.${now.find(p => p.id === was.id)!.role}`))
      expect(screen.getByText(t('mebel.workshop.changed'))).toBeInTheDocument()
      expect(screen.queryByText(t('mebel.workshop.number_taken', { id: was.id }))).toBeNull()
    })
  })

  it('the fingerprint check does not depend on the interface language or the catalogue', async () => {
    const part = drilled()
    vi.mocked(api.getMaterials).mockRejectedValue(new Error('offline'))
    await i18n.changeLanguage('ru')
    try {
      mount(`/d/tok?p=${encodeURIComponent(part.id)}&v=${fp(part)}`)
      await screen.findByTestId('workshop-part')
      expect(screen.queryByText(i18n.t('mebel.workshop.changed'))).toBeNull()
    } finally {
      await i18n.changeLanguage('uz')
    }
  })

  it('a drawer box part of an 18 mm project is not flagged, and shows its board once the catalogue tells it is 16 mm', async () => {
    const p = project()
    p.defaults.board = { materialId: 'b', thickness: 18 }
    p.cabinets[0].drawers = 2
    vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'x', data: p })
    const box = computeProject(p, EMPTY_PRICE_BOOK, { b: { name: 'ЛДСП 18x2070x2800', price: 1 } }).parts.find(x => x.role === 'drawer_side')!
    const { unmount } = mount(`/d/tok?p=${box.id}&v=${fp(box)}`)
    expect(await screen.findByTestId('workshop-part')).toHaveTextContent(t('mebel.material.board'))
    expect(screen.queryByText(t('mebel.workshop.changed'))).toBeNull()
    unmount()
    vi.mocked(api.getMaterials).mockImplementation(async ({ category } = {}) => (category === 'ldsp' ? [{ id: 'b', name_uz: 'ЛДСП Дуб 16x2070x2800', price_uzs: 1 } as never] : []))
    mount(`/d/tok?p=${box.id}&v=${fp(box)}`)
    await waitFor(() => expect(screen.getByTestId('workshop-part')).toHaveTextContent('ЛДСП Дуб 16x2070x2800'))
    expect(screen.queryByText(t('mebel.workshop.changed'))).toBeNull()
  })

  it('a material the catalogue does not know still shows its generic name', async () => {
    vi.mocked(api.getMaterials).mockRejectedValue(new Error('offline'))
    const part = drilled()
    mount(`/d/tok?p=${encodeURIComponent(part.id)}`)
    expect(await screen.findByTestId('workshop-part')).toHaveTextContent(t('mebel.material.board'))
  })

  it('a malformed project says to ask the owner, without a retry that cannot help', async () => {
    vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'x', data: {} as FurnitureProject })
    mount('/d/tok?p=x')
    expect(await screen.findByText(t('mebel.workshop.broken'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('mebel.workshop.retry') })).toBeNull()
  })

  it('a project the engine rejects says to ask the owner', async () => {
    const bad = project()
    bad.cabinets[0].width = 5
    vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'x', data: bad })
    mount('/d/tok?p=x')
    expect(await screen.findByText(t('mebel.workshop.broken'))).toBeInTheDocument()
  })

  it('an encoded part id is read back', async () => {
    // a free part's part id is its label + piece number: "D #1-1"
    mount(`/d/tok?p=${encodeURIComponent('D #1-1')}`)
    const card = await screen.findByTestId('workshop-part')
    expect(card).toHaveTextContent('Stoleshnitsa')
    expect(card).toHaveTextContent('D #1')
    expect(screen.getByText(t('mebel.workshop.no_holes'))).toBeInTheDocument()
  })

  it('with no part chosen, asks to choose one', async () => {
    mount('/d/tok')
    expect(await screen.findByText(t('mebel.workshop.pick_part'))).toBeInTheDocument()
    expect(location).toBe('')
  })

  it('lists the order\'s parts by cabinet; tapping one selects it and replaces ?p', async () => {
    const part = drilled()
    const other = parts().find(p => p.cabinetId === 'c2')!
    mount(`/d/tok?p=${encodeURIComponent(part.id)}&v=zzzzzz`)
    await screen.findByTestId('workshop-part')
    const list = screen.getByRole('region', { name: t('mebel.workshop.other_parts') })
    expect(within(list).getByRole('heading', { name: 'M1' })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: 'M2' })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: 'D #1' })).toBeInTheDocument()
    const historyBefore = window.history.length
    fireEvent.click(within(list).getByRole('button', { name: new RegExp(other.id) }))
    await waitFor(() => expect(location).toBe(`?p=${encodeURIComponent(other.id)}`))
    expect(window.history.length).toBe(historyBefore)
    expect(screen.getByTestId('workshop-part')).toHaveTextContent(other.id)
    // the "changed" note was about the scanned part only
    expect(screen.queryByText(t('mebel.workshop.changed'))).toBeNull()
  })

  it('with no part chosen, the list is there to choose from', async () => {
    mount('/d/tok')
    expect(await screen.findByRole('region', { name: t('mebel.workshop.other_parts') })).toBeInTheDocument()
  })

  it('each cabinet group opens its assembly drawing', async () => {
    mount(`/d/tok?p=${encodeURIComponent(drilled().id)}`)
    const list = await screen.findByRole('region', { name: t('mebel.workshop.other_parts') })
    expect(screen.queryByRole('img', { name: /^M1 — / })).toBeNull()
    fireEvent.click(within(list).getAllByRole('button', { name: t('mebel.workshop.assembly') })[0])
    expect(screen.getAllByRole('img', { name: /^M1 — / }).length).toBeGreaterThan(0)
  })

  it('3D is not loaded until asked for, then shows the part\'s cabinet with it selected', async () => {
    const part = drilled()
    mount(`/d/tok?p=${encodeURIComponent(part.id)}`)
    await screen.findByTestId('workshop-part')
    expect(screen.queryByTestId('cabinet-view')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: t('mebel.workshop.view_3d') }))
    const view = await screen.findByTestId('cabinet-view')
    expect(view.dataset.selected).toBe(part.id)
    expect(Number(view.dataset.parts)).toBe(parts().filter(p => p.cabinetId === 'c1').length)
  })

  it('a long name and many parts do not widen the page', async () => {
    vi.mocked(api.getPublicMebelProject).mockResolvedValue({ name: 'Juda uzun loyiha nomi '.repeat(10), data: project() })
    mount(`/d/tok?p=${encodeURIComponent(drilled().id)}`)
    expect(await screen.findByTestId('workshop-name')).toHaveClass('truncate')
    const list = screen.getByRole('region', { name: t('mebel.workshop.other_parts') })
    for (const row of within(list).getAllByTestId('workshop-row')) {
      expect(row).toHaveClass('min-w-0')
      expect(row.querySelector('.truncate')).not.toBeNull()
    }
  })
})
