/**
 * A list that could not be loaded is not an empty list.
 *
 * With the server unreachable the page used to render "Hali loyiha yo'q" —
 * telling a user whose projects are sitting safely in the database that they
 * have none.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ProjectsPage from './ProjectsPage'
import { FeedbackProvider } from "@/components/ui/FeedbackProvider"
import * as api from '@/lib/api'
import { applyLanguage } from '@/i18n'
import ru from '@/i18n/locales/ru.json'

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof api>('@/lib/api')
  return { ...actual, getApartments: vi.fn(), createApartment: vi.fn() }
})

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}><FeedbackProvider>
      <MemoryRouter><ProjectsPage /></MemoryRouter>
    </FeedbackProvider></QueryClientProvider>,
  )
}

describe('ProjectsPage when the server is unreachable', () => {
  beforeEach(() => vi.clearAllMocks())

  it('says the list failed to load, not that there are no projects', async () => {
    vi.mocked(api.getApartments).mockRejectedValue(new Error('Failed to fetch'))
    mount()
    await waitFor(() => expect(screen.getByText(/yuklanmadi/i)).toBeInTheDocument())
    expect(screen.queryByText(/Hali loyiha yo'q/)).toBeNull()
  })

  it('offers another go', async () => {
    vi.mocked(api.getApartments).mockRejectedValue(new Error('Failed to fetch'))
    mount()
    await waitFor(() => expect(screen.getByText(/Qayta urinish/i)).toBeInTheDocument())
  })

  it('still says "no projects" for an account that genuinely has none', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([])
    mount()
    await waitFor(() => expect(screen.getByText(/Hali loyiha yo'q/)).toBeInTheDocument())
    expect(screen.queryByText(/yuklanmadi/i)).toBeNull()
  })

  it('lists what it did load', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([
      { id: 'a1', name: 'Mening uyim', created_at: new Date().toISOString(), rooms: [] } as never,
    ])
    mount()
    // Twice over: the hero card names the latest project, and the list names
    // every one of them.
    await waitFor(() => expect(screen.getAllByText('Mening uyim').length).toBeGreaterThan(0))
  })
})

describe('ProjectsPage desktop cards', () => {
  beforeEach(() => vi.clearAllMocks())

  it('counts projects and rooms once the list has loaded', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([
      { id: 'a1', name: 'Uy 1', created_at: new Date().toISOString(), rooms: [{ id: 'r1', name: 'Xona' }, { id: 'r2', name: 'Xona 2' }] } as never,
      { id: 'a2', name: 'Uy 2', created_at: new Date().toISOString(), rooms: [] } as never,
    ])
    mount()
    await waitFor(() => expect(screen.getByText("Umumiy ko'rinish")).toBeInTheDocument())
    expect(screen.getByText('loyiha').previousElementSibling).toHaveTextContent('2')
    expect(screen.getByText('xona').previousElementSibling).toHaveTextContent('2')
  })

  it('shows no counts when the list could not be loaded (0 projects would be a lie)', async () => {
    vi.mocked(api.getApartments).mockRejectedValue(new Error('Failed to fetch'))
    mount()
    await waitFor(() => expect(screen.getByText(/yuklanmadi/i)).toBeInTheDocument())
    expect(screen.queryByText("Umumiy ko'rinish")).toBeNull()
  })

  it('links to the shop and the craftsmen', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([])
    mount()
    await waitFor(() => expect(screen.getByRole("button", { name: "Do'konni ochish" })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: "Ustalarni ko'rish" })).toBeInTheDocument()
  })

  it('opens the finished room by default and passes an explicit stage to the studio', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([
      { id: 'a1', name: 'Uy 1', created_at: new Date().toISOString(), rooms: [{ id: 'r1', name: 'Xona' }] } as never,
    ])
    const client = new QueryClient()
    render(<QueryClientProvider client={client}><FeedbackProvider><MemoryRouter>
      <Routes><Route path="/" element={<ProjectsPage />} /><Route path="/studio/:id/ichkarida" element={<WizardProbe />} /></Routes>
    </MemoryRouter></FeedbackProvider></QueryClientProvider>)
    const stage = await screen.findByRole('combobox', { name: 'Ko‘rinish' })
    expect(stage).toHaveDisplayValue('Tayyor xona')
    fireEvent.change(stage, { target: { value: 'shpaklovka' } })
    fireEvent.click(screen.getByRole('article').querySelector('button')!)
    expect(await screen.findByTestId('wizard-url')).toHaveTextContent('/studio/r1/ichkarida?phase=shpaklovka')
  })
})

function WizardProbe() {
  const loc = useLocation()
  return <p data-testid="wizard-url">{loc.pathname + loc.search}</p>
}

describe('ProjectsPage "Yangi loyiha"', () => {
  beforeEach(() => vi.clearAllMocks())

  it("sends the new project's id to the wizard, so its first room lands in it", async () => {
    vi.mocked(api.getApartments).mockResolvedValue([])
    vi.mocked(api.createApartment).mockResolvedValue({ id: 'apt-new', name: 'Uy' } as never)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}><FeedbackProvider>
        <MemoryRouter initialEntries={['/projects']}>
          <Routes>
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/wizard" element={<WizardProbe />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider></QueryClientProvider>,
    )
    fireEvent.click(await screen.findByText('+ Yangi loyiha'))
    fireEvent.change(screen.getByPlaceholderText('Masalan: Tashkent, Shayxontohur'), { target: { value: 'Uy' } })
    fireEvent.click(screen.getByText('Yaratish'))
    await waitFor(() =>
      expect(screen.getByTestId('wizard-url').textContent).toBe('/wizard?apartmentId=apt-new'),
    )
  })
})

describe('ProjectsPage "Yangi loyiha" look', () => {
  it('is drawn in the app theme, not a white sheet over a dark app', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([])
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}><FeedbackProvider>
        <MemoryRouter initialEntries={['/projects']}>
          <ProjectsPage />
        </MemoryRouter>
      </FeedbackProvider></QueryClientProvider>,
    )
    fireEvent.click(await screen.findByText('+ Yangi loyiha'))
    const sheet = screen.getByRole('heading', { name: 'Yangi loyiha' }).parentElement as HTMLElement
    expect(sheet.className).toContain('bg-card')
    expect(sheet.className).not.toContain('bg-white')
  })
})

describe('ProjectsPage branding', () => {
  beforeEach(() => vi.clearAllMocks())

  it('says andoza.ai, not the old UyRemont name', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([])
    mount()
    await screen.findByText(/Hali loyiha yo'q/)
    expect(screen.getAllByText('andoza.ai').length).toBeGreaterThan(0)
    expect(screen.queryByText('UyRemont')).toBeNull()
  })
})

describe('ProjectsPage in Russian', () => {
  beforeEach(() => { vi.clearAllMocks(); applyLanguage('ru') })
  afterEach(() => applyLanguage('uz'))

  it('takes headings, stages and plural forms from ru.json', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([
      { id: 'a1', name: 'Uy 1', created_at: new Date().toISOString(), rooms: [{ id: 'r1', name: 'A' }, { id: 'r2', name: 'B' }] } as never,
      { id: 'a2', name: 'Uy 2', created_at: new Date().toISOString(), rooms: [{ id: 'r3', name: 'C' }] } as never,
    ])
    mount()
    expect(await screen.findByText(ru.projects.umumiy_korinish)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: ru.projects.mening_loyihalarim })).toBeInTheDocument()
    // 2 projects -> "проекта", 3 rooms -> "комнаты"; the card of a1 says "2 комнаты".
    expect(screen.getByText(ru.projects.loyiha_soni_few)).toBeInTheDocument()
    expect(screen.getByText(ru.projects.xona_soni_few)).toBeInTheDocument()
    expect(screen.queryByText('Коробка')).toBeNull()
    expect(screen.queryByText("Umumiy ko'rinish")).toBeNull()
  })

  it('says the empty state in Russian', async () => {
    vi.mocked(api.getApartments).mockResolvedValue([])
    mount()
    expect(await screen.findByText(ru.projects.hali_loyiha_yoq)).toBeInTheDocument()
  })
})

describe('ProjectsPage list pages on desktop and mobile', () => {
  beforeEach(() => vi.clearAllMocks())
  const apts = (n: number) => Array.from({ length: n }, (_, i) => (
    { id: `a${i}`, name: `Loyiha ${i + 1}`, created_at: new Date(2026, 10, 30 - i).toISOString(), rooms: [] } as never
  ))
  const shownProjects = () =>
    [...document.querySelectorAll<HTMLElement>('[data-project-card]')].map((el) => el.dataset.projectCard)

  it('shows five projects at a time, with page buttons', async () => {
    vi.mocked(api.getApartments).mockResolvedValue(apts(12))
    mount()
    const pager = await screen.findByRole('navigation', { name: /sahifalar/i })
    expect(shownProjects()).toEqual(['a0', 'a1', 'a2', 'a3', 'a4'])
    expect(pager.querySelector('[aria-current="page"]')).toHaveTextContent('1')
    expect(screen.getAllByRole('button', { name: /^[123]$/ })).toHaveLength(3)
  })

  it('a page button and "next" move through the list; "previous" waits on the first page', async () => {
    vi.mocked(api.getApartments).mockResolvedValue(apts(12))
    mount()
    await screen.findByRole('navigation', { name: /sahifalar/i })
    expect(screen.getByRole('button', { name: /oldingi/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '3' }))
    expect(shownProjects()).toEqual(['a10', 'a11'])
    expect(screen.getByRole('button', { name: /keyingi/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /oldingi/i }))
    expect(shownProjects()).toEqual(['a5', 'a6', 'a7', 'a8', 'a9'])
  })

  it('keeps long lists within five controls and advances the visible window', async () => {
    vi.mocked(api.getApartments).mockResolvedValue(apts(102))
    mount()
    const nav = await screen.findByRole('navigation', { name: /sahifalar/i })
    expect(nav.querySelectorAll('button')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: '3' }))
    expect(nav.querySelector('[aria-current="page"]')).toHaveTextContent('3')
    expect(nav.querySelectorAll('button')[3]).toHaveTextContent('4')
  })

  it.each(['Ochish: Uy', 'Loyihani ochish'])('opens the first created room via %s, even if another room was edited last', async (name) => {
    vi.mocked(api.getApartments).mockResolvedValue([
      { id: 'a', name: 'Uy', created_at: '2026-01-01', first_room_id: 'r1',
        rooms: [{ id: 'r2', name: 'Oshxona' }, { id: 'r1', name: 'Zal' }] } as never,
    ])
    const client = new QueryClient()
    render(<QueryClientProvider client={client}><FeedbackProvider><MemoryRouter>
      <Routes><Route path="/" element={<ProjectsPage />} /><Route path="/studio/:id/ichkarida" element={<WizardProbe />} /></Routes>
    </MemoryRouter></FeedbackProvider></QueryClientProvider>)
    const open = await screen.findByRole('button', { name })
    expect(screen.getByRole('article')).toHaveTextContent('Zal')
    fireEvent.click(open)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByTestId('wizard-url')).toHaveTextContent('/studio/r1/ichkarida')
  })

  it('five or fewer projects need no page buttons', async () => {
    vi.mocked(api.getApartments).mockResolvedValue(apts(5))
    mount()
    await waitFor(() => expect(document.querySelectorAll('[data-project-card]')).toHaveLength(5))
    expect(screen.queryByRole('navigation', { name: /sahifalar/i })).toBeNull()
  })

  it('mounts only the selected page at every breakpoint and jumps to the last range', async () => {
    vi.mocked(api.getApartments).mockResolvedValue(apts(113))
    mount()
    const pager = await screen.findByRole('navigation', { name: /sahifalar/i })
    expect(pager).not.toHaveClass('lg:hidden')
    const ranges = screen.getByRole('combobox', { name: /sahifalar/i })
    expect(ranges).toHaveDisplayValue('1–5 / 113')
    fireEvent.click(screen.getByRole('button', { name: /keyingi/i }))
    expect(ranges).toHaveDisplayValue('6–10 / 113')
    fireEvent.change(ranges, { target: { value: '22' } })
    expect(ranges).toHaveDisplayValue('111–113 / 113')
    expect(shownProjects()).toEqual(['a110', 'a111', 'a112'])
    expect(pager.querySelector('[aria-current="page"]')).toHaveTextContent('23')
    expect(screen.getByRole('button', { name: /keyingi/i })).toBeDisabled()
  })

  it('returns to the first page when the search or deleted-room filter changes', async () => {
    vi.mocked(api.getApartments).mockResolvedValue(apts(22))
    mount()
    const ranges = await screen.findByRole('combobox', { name: /sahifalar/i })
    fireEvent.change(ranges, { target: { value: '2' } })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Loyiha 1' } })
    expect(ranges).toHaveDisplayValue('1–5 / 11')
    fireEvent.change(ranges, { target: { value: '1' } })
    fireEvent.click(screen.getByRole('checkbox'))
    expect(await screen.findByRole('combobox')).toHaveDisplayValue('1–5 / 11')
    expect(shownProjects()[0]).toBe('a0')
  })
})

it("searches across pages by room, address or name, ignoring Uzbek apostrophe variants", async () => {
  vi.mocked(api.getApartments).mockResolvedValue(Array.from({ length: 12 }, (_,i) => ({
    id: 'a'+i, name:'Uy '+i, address:i === 7 ? 'Chilonzor' : null, developer:null,
    created_at:'2026-12-24', rooms:[{id:'r'+i,name:i===9?'Ko‘k xona':'Xona',floor_area:16}],
  })))
  mount()
  const input = await screen.findByRole("searchbox")
  for (const [query, expected] of [["ko'k","a9"],["chilonzor","a7"],["uy 11","a11"]]) {
    fireEvent.change(input, {target:{value:query}})
    expect(document.querySelectorAll("[data-project-card]")).toHaveLength(1)
    expect(document.querySelector("[data-project-card]")).toHaveAttribute("data-project-card",expected)
  }
  fireEvent.change(input,{target:{value:"yotoqxona"}})
  expect(screen.getByText("Natija topilmadi")).toBeTruthy()
  fireEvent.click(screen.getByRole("button",{name:"Tozalash"}))
  expect(document.querySelectorAll("[data-project-card]")).toHaveLength(5)
  expect(document.querySelector("[data-project-card]")).toHaveAttribute("data-project-card","a0")
})
