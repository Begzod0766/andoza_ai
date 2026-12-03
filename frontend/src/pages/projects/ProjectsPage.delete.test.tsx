/**
 * A whole project can be deleted from its card: ⋮ → "Loyihani o'chirish" → a red confirm that
 * names the project and its rooms. The mobile app had it; the web could only delete rooms, which
 * left an empty project behind (prod QA 2026-12-03).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ProjectsPage from './ProjectsPage'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import * as api from '@/lib/api'
import { applyLanguage } from '@/i18n'
import ru from '@/i18n/locales/ru.json'

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof api>('@/lib/api')
  return { ...actual, getApartments: vi.fn(), deleteApartment: vi.fn() }
})

const now = new Date().toISOString()
let list: api.Apartment[]

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <FeedbackProvider><MemoryRouter><ProjectsPage /></MemoryRouter></FeedbackProvider>
    </QueryClientProvider>,
  )
}

async function openDelete(name: string) {
  const card = (await screen.findAllByText(name)).map((el) => el.closest('[data-project-card]')).find(Boolean) as HTMLElement
  fireEvent.click(within(card).getByRole('button', { name: 'Loyiha amallari' }))
  fireEvent.click(within(card).getByRole('menuitem', { name: "Loyihani o'chirish" }))
  return screen.findByRole('dialog')
}

describe('ProjectsPage: delete a project', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    list = [
      { id: 'a1', name: 'Sinov uyi', address: null, developer: null, created_at: now, rooms: [{ id: 'r1', name: 'A', floor_area: 10 }, { id: 'r2', name: 'B', floor_area: 12 }] },
      { id: 'a2', name: 'Boshqa uy', address: null, developer: null, created_at: now, rooms: [] },
    ]
    vi.mocked(api.getApartments).mockImplementation(async () => list)
    vi.mocked(api.deleteApartment).mockImplementation(async (id: string) => { list = list.filter((a) => a.id !== id) })
  })

  it('asks first, naming the project and its rooms, in red, and says it cannot be undone', async () => {
    mount()
    const dialog = await openDelete('Sinov uyi')
    expect(within(dialog).getByText("Loyihani o'chirasizmi?")).toBeInTheDocument()
    expect(within(dialog).getByText(/«Sinov uyi» va undagi 2 ta xona butunlay o'chiriladi/)).toBeInTheDocument()
    expect(within(dialog).getByText(/qaytarib bo'lmaydi/i)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: "O'chirish" }).className).toMatch(/danger|red/)
    expect(api.deleteApartment).not.toHaveBeenCalled()
  })

  it('deletes it on yes and the card leaves the list', async () => {
    mount()
    const dialog = await openDelete('Sinov uyi')
    fireEvent.click(within(dialog).getByRole('button', { name: "O'chirish" }))
    await waitFor(() => expect(api.deleteApartment).toHaveBeenCalledWith('a1'))
    await waitFor(() => expect(screen.queryByText('Sinov uyi')).toBeNull())
    expect(screen.getAllByText('Boshqa uy').length).toBeGreaterThan(0)
  })

  it('drops the card as soon as the delete succeeds, without waiting for the list to reload', async () => {
    mount()
    const dialog = await openDelete('Sinov uyi')
    // From here on the list request never answers: on a slow phone the card stayed 1-2 s after
    // the "deleted" toast (prod QA 2026-12-03).
    vi.mocked(api.getApartments).mockImplementation(() => new Promise<api.Apartment[]>(() => {}))
    fireEvent.click(within(dialog).getByRole('button', { name: "O'chirish" }))
    await waitFor(() => expect(api.deleteApartment).toHaveBeenCalledWith('a1'))
    await waitFor(() => expect(screen.queryByText('Sinov uyi')).toBeNull())
    expect(screen.getAllByText('Boshqa uy').length).toBeGreaterThan(0)
  })

  it('keeps it on cancel', async () => {
    mount()
    const dialog = await openDelete('Sinov uyi')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bekor qilish' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.deleteApartment).not.toHaveBeenCalled()
    expect(screen.getAllByText('Sinov uyi').length).toBeGreaterThan(0)
  })

  it('says so when the delete failed, and keeps the card', async () => {
    vi.mocked(api.deleteApartment).mockRejectedValue(new Error('HTTP 500'))
    mount()
    const dialog = await openDelete('Sinov uyi')
    fireEvent.click(within(dialog).getByRole('button', { name: "O'chirish" }))
    expect(await screen.findByText("Loyiha o'chirilmadi")).toBeInTheDocument()
    expect(screen.getAllByText('Sinov uyi').length).toBeGreaterThan(0)
  })
})

describe('ProjectsPage: delete a project in Russian', () => {
  beforeEach(() => { applyLanguage('ru') })
  afterEach(() => applyLanguage('uz'))

  it('takes the menu and the confirm from ru.json', async () => {
    list = [{ id: 'a1', name: 'Дом', address: null, developer: null, created_at: now, rooms: [{ id: 'r1', name: 'A', floor_area: 10 }] }]
    vi.mocked(api.getApartments).mockImplementation(async () => list)
    mount()
    const card = (await screen.findAllByText('Дом')).map((el) => el.closest('[data-project-card]')).find(Boolean) as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: ru.projects.amallar }))
    fireEvent.click(within(card).getByRole('menuitem', { name: ru.projects.loyihani_ochirish }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(ru.projects.ochirish_tasdiq)).toBeInTheDocument()
    expect(within(dialog).getByText(/Проект «Дом» и его комнаты \(1\)/)).toBeInTheDocument()
  })
})
