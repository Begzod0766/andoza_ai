import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { computeProject, EMPTY_PRICE_BOOK, newProject, type FurnitureProject } from '@/features/mebel/engine'
import { materialKey, partFingerprint } from '@/features/mebel/export/labels'
import { app, client, go, open, server, setUp, setWidth, status, t, tearDown, tick, width } from './mebelTestApp'
import WorkshopPartPage from './WorkshopPartPage'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))

/** As projects were stored before 2026-12-31: three drawers, a grooved back, none of the newer settings. */
function stored(): FurnitureProject {
  const p = newProject('Tortmali')
  p.defaults.back = { kind: 'hdf_groove', materialId: null, thickness: 3, grooveDepth: 8, grooveOffset: 16 }
  const d = p.defaults as Partial<FurnitureProject['defaults']>
  delete d.slide
  delete d.drawerGrain
  p.cabinets = [{ ...p.cabinets[0], drawers: 3 }]
  return p
}
beforeEach(() => { setUp(); server.add('eski', stored()) })
afterEach(async () => { vi.restoreAllMocks(); await tearDown() })

const dialogs = () => screen.queryAllByRole('dialog')
const cutButton = () => screen.findByRole('button', { name: t('mebel.offcuts.cut') })
const cut = async () => {
  await width()
  await waitFor(async () => expect(await cutButton()).toBeEnabled())
  fireEvent.click(await cutButton())
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.offcuts.cut') }))
  await tick(100)
  expect(await screen.findByTestId('cut-at')).toBeInTheDocument()
}
/** The cut list as shown, its sizes and names. */
const list = () => [...screen.getByRole('table', { name: t('mebel.tab.parts') }).querySelectorAll('tbody tr')].map((r) => r.textContent)
const sizes = async () => { await screen.findByRole('table', { name: t('mebel.tab.parts') }); return list().join('\n') }
/** The same project on another device: nothing kept in memory or on the device. */
const elsewhere = async (id: string) => { app.unmount(); client.clear(); localStorage.clear(); open(`/mebel/${id}`); return sizes() }

/** What the workshop's phone shows of each part, by the QR on its label: the size and the holes. */
async function onTheWorkshopPhone(id: string): Promise<Record<string, string>> {
  const at = (part: string) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/d/${id}?p=${encodeURIComponent(part)}`]}>
        <Routes><Route path="/d/:token" element={<WorkshopPartPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const page = at('M1-05')
  await page.findByTestId('workshop-part')
  const rows = page.getAllByTestId('workshop-row')
  const seen: Record<string, string> = {}
  for (const row of rows) {
    fireEvent.click(row)
    const part = row.firstElementChild!.textContent!
    seen[part] = page.getByTestId('workshop-part').textContent! + (page.container.querySelector('table')?.textContent ?? '')
  }
  page.unmount()
  return seen
}
const row = (id: string) => server.rows.get(id)!
const drawnBy = (id: string, rules: 1 | 2) => computeProject({ ...stored(), ...row(id).data }, EMPTY_PRICE_BOOK, {}, [], rules)
const boxWidth = (r: ReturnType<typeof drawnBy>) => r.parts.find((p) => p.role === 'drawer_bottom')!.finished.length

describe('a project stored before the rules changed', () => {
  it('opens by the new ones, sends nothing, shows nothing to save or to ask about', async () => {
    open('/mebel/eski')
    const shown = await sizes()
    await tick(60_000)
    expect(server.calls.filter((c) => !c.startsWith('GET '))).toEqual([])
    expect(status()).toHaveTextContent(t('mebel.saved'))
    expect(dialogs()).toHaveLength(0)
    expect(Object.keys(localStorage).filter((k) => k.startsWith('andoza-mebel-draft'))).toEqual([])
    // the box: 600 − 36 − 26 = 538 wide; it was 539
    expect([boxWidth(drawnBy('eski', 1)), boxWidth(drawnBy('eski', 2))]).toEqual([539, 538])
    expect(shown).toContain('538')
    expect(shown).not.toContain('539')
    expect(row('eski').data.defaults).not.toHaveProperty('slide')
  })

  it('leaving and closing it asks nothing either', async () => {
    open('/mebel/eski')
    await sizes()
    await go('/mebel')
    await go('/mebel/eski')
    await sizes()
    await tick(5000)
    expect(server.calls.filter((c) => !c.startsWith('GET '))).toEqual([])
    expect(dialogs()).toHaveLength(0)
  })

  it('its next save is of what was edited, on the version it was read at', async () => {
    open('/mebel/eski')
    await sizes()
    await setWidth(700)
    await tick(1100)
    await waitFor(() => expect(server.okPuts()).toHaveLength(1))
    expect(row('eski').data.cabinets[0].width).toBe(700)
    // the front keeps the grain it was drawn with until somebody chooses
    expect(row('eski').data.defaults.drawerGrain).toBe('horizontal')
  })
})

describe('"Kesildi"', () => {
  it('stores the number of the rules, and every place shows the sizes it was cut by', async () => {
    open('/mebel/eski')
    const before = await sizes()
    await cut()
    expect(row('eski')).toMatchObject({ cut_at: expect.any(String), cut_rules: 2 })
    const after = await sizes()
    expect(after).toBe(before)
    // a visit later, and on another device
    await go('/mebel')
    await go('/mebel/eski')
    expect(await sizes()).toBe(before)
    expect(await elsewhere('eski')).toBe(before)
    await tick(5000)
    expect(dialogs()).toHaveLength(0)
    expect(server.puts).toEqual([])

    const phone = await onTheWorkshopPhone('eski')
    for (const p of drawnBy('eski', 2).parts) {
      expect(phone[p.id], p.id).toContain(`${p.finished.length} × ${p.finished.width}`.replace('.', ','))
    }
  })

  it('from a page that names no rules: the old ones, here, on another device and at the workshop', async () => {
    server.cut('eski')
    expect(row('eski').cut_rules).toBeNull()
    open('/mebel/eski')
    const shown = await sizes()
    expect(shown).toContain('539')
    expect(shown).not.toContain('538')
    expect(await elsewhere('eski')).toBe(shown)
    await tick(5000)
    expect(dialogs()).toHaveLength(0)
    expect(server.calls.filter((c) => !c.startsWith('GET '))).toEqual([])

    const phone = await onTheWorkshopPhone('eski')
    const old = drawnBy('eski', 1)
    const [bottom, side] = [old.parts.find((p) => p.role === 'drawer_bottom')!, old.parts.find((p) => p.role === 'side_left')!]
    expect(phone[bottom.id]).toContain('539 × 500')
    expect(phone[side.id]).toContain(t('mebel.drill.groove_line', { from: '16', w: '3', d: '8' }))
  })

  it('a label printed for a job cut by the old rules still opens its part unchanged', async () => {
    server.cut('eski')
    for (const [rules, changed] of [[1, false], [2, true]] as const) {
      const part = drawnBy('eski', rules).parts.find((p) => p.role === 'side_left')!
      const page = render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[`/d/eski?p=${part.id}&v=${partFingerprint(part, materialKey(part))}`]}>
            <Routes><Route path="/d/:token" element={<WorkshopPartPage />} /></Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      )
      await page.findByTestId('workshop-part')
      expect(page.queryByText(t('mebel.workshop.changed')) !== null).toBe(changed)
      page.unmount()
    }
  })

  it('a page from before that cuts a project made on a newer one: it reads as that page drew it', async () => {
    // new: the grain of its drawer fronts runs up, its door hangs on the right
    const p = newProject('Yangi')
    p.cabinets = [{ ...p.cabinets[0], hinge: 'right' }, { ...p.cabinets[0], id: 'c2', label: 'M2', drawers: 2, position: { x: 600, z: 0 } }]
    server.add('yangi', p)
    server.cut('yangi')
    open('/mebel/yangi')
    await sizes()
    const { data } = row('yangi')
    expect(data.defaults.drawerGrain).toBeUndefined()
    expect(data.cabinets[0].hinge).toBeUndefined()
    // its two fronts 594 × 354, the length across, as they were cut: not 354 × 594
    const fronts = list().filter((r) => r!.includes(t('mebel.part.drawer_front')))
    expect(fronts).toHaveLength(1)
    expect(fronts[0]).toContain('5943542')
    expect(dialogs()).toHaveLength(0)
  })

  it('a copy of a job cut by the old rules is not cut: the new ones', async () => {
    server.cut('eski')
    let copy: FurnitureProject | undefined
    server.intercept = (m, path, body) => {
      if (m !== 'POST' || path !== '/mebel/projects') return undefined
      copy = body.data
      server.add('nusxa', { ...body.data, name: body.name })
      return new Response(JSON.stringify({ ...server.rows.get('nusxa') }), { status: 201, headers: { 'Content-Type': 'application/json' } })
    }
    open('/mebel')
    const card = (await screen.findByText('Tortmali')).closest('li, article, div[data-testid]') as HTMLElement
    const button = within(card).queryByRole('button', { name: t('mebel.list.copy') })
    if (button) fireEvent.click(button)
    else {
      fireEvent.click(within(card).getAllByRole('button')[0])
      fireEvent.click(await screen.findByRole('menuitem', { name: t('mebel.list.copy') }))
    }
    await tick(100)
    await waitFor(() => expect(copy).toBeDefined())
    expect(JSON.stringify(copy)).not.toMatch(/cut_?(rules|layout)/i)
    await go('/mebel/nusxa')
    expect(await sizes()).toContain('538')
  })
})

describe('"Kesildi" pressed on a page from before the deploy, while this one is open', () => {
  /** What each print held. */
  let printed: string[]
  beforeEach(() => {
    printed = []
    vi.spyOn(window, 'print').mockImplementation(() => {
      printed.push([...document.querySelectorAll('[aria-hidden="true"].hidden')].map((e) => e.textContent).join('\n'))
    })
  })
  const openMenu = async () => {
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.export') }))
    await tick(100)
  }
  const choose = async (item: 'mebel.labels.a4' | 'mebel.export_pdf') => {
    fireEvent.click(screen.getByRole('menuitem', { name: t(item) }))
    await tick(100)
  }

  it('a label is not printed from the sizes it was opened by; the page takes the mark and its rules', async () => {
    open('/mebel/eski')
    expect(await sizes()).toContain('538')
    await openMenu()
    server.cut('eski')
    await choose('mebel.labels.a4')
    expect(printed).toEqual([])
    expect(await screen.findByText(t('mebel.sync.changed_meanwhile'))).toBeInTheDocument()
    expect(screen.getByTestId('cut-at')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('mebel.offcuts.cut') })).toBeNull()
    const now = await sizes()
    expect(now).toContain('539')
    expect(now).not.toContain('538')
    // pressed again, as the message asks
    await openMenu()
    await choose('mebel.labels.a4')
    expect(printed).toHaveLength(1)
    expect(printed[0]).toContain('539')
    expect(printed[0]).not.toContain('538')
    expect(dialogs()).toHaveLength(0)
    expect(server.puts).toEqual([])
  })

  it('opening the menu is enough for the PDF to hold the sizes it was cut by', async () => {
    open('/mebel/eski')
    await sizes()
    server.cut('eski')
    await openMenu()
    expect(screen.getByTestId('cut-at')).toBeInTheDocument()
    await choose('mebel.export_pdf')
    expect(printed).toHaveLength(1)
    expect(printed[0]).toContain('539')
    expect(printed[0]).not.toContain('538')
  })

  it('cut by the rules on screen, a label prints at once', async () => {
    open('/mebel/eski')
    await sizes()
    await openMenu()
    server.cut('eski', 2)
    await choose('mebel.labels.a4')
    expect(printed).toHaveLength(1)
    expect(printed[0]).toContain('538')
    expect(screen.getByTestId('cut-at')).toBeInTheDocument()
  })

  it('"Kesildi" here says it is cut already, and shows the sizes it was cut by', async () => {
    open('/mebel/eski')
    await sizes()
    await waitFor(async () => expect(await cutButton()).toBeEnabled())
    server.cut('eski')
    fireEvent.click(await cutButton())
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.offcuts.cut') }))
    await tick(100)
    expect(await screen.findByText('Loyiha allaqachon kesilgan')).toBeInTheDocument()
    expect(row('eski').cut_rules).toBeNull()
    expect(await sizes()).toContain('539')
  })
})

describe('settings that have no effect on a job cut by the old rules', () => {
  const fields = ['mebel-slide', 'mebel-slide-narrower', 'mebel-groove']
  const offered = () => fields.filter((id) => document.getElementById(id) !== null)

  it('are not offered there, and one line says why; elsewhere they are', async () => {
    open('/mebel/eski')
    await sizes()
    expect(offered()).toEqual(fields)
    expect(screen.queryByTestId('old-rules')).toBeNull()
    app.unmount()
    client.clear()
    server.cut('eski')
    open('/mebel/eski')
    await sizes()
    expect(offered()).toEqual([])
    expect(screen.getByTestId('old-rules')).toHaveTextContent(t('mebel.old_rules'))
  })

  it('are still there on a job cut by the new ones', async () => {
    server.cut('eski', 2)
    open('/mebel/eski')
    await sizes()
    expect(offered()).toEqual(fields)
    expect(screen.queryByTestId('old-rules')).toBeNull()
  })
})
