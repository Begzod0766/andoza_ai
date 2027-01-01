import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import { app, client, go, open, server, setUp, status, t, tearDown, tick } from './mebelTestApp'

vi.mock('@/features/mebel/three/CabinetView', () => ({ CabinetView: () => <div /> }))
// Each test opens the whole page several times over, which on a busy machine takes more than the usual 5 s.
vi.setConfig({ testTimeout: 20_000 })

/** What a job cut on "Kesildi" shows after it: the layout it was sawn by (review 2026-12-31, cutting-1).
 *  The audit's own example: four cabinets 600×720×560 and one 2000×1200 offcut in the store. */
function kitchen(): FurnitureProject {
  const p = newProject('Burchakli')
  p.defaults.useOffcuts = true
  p.cabinets = [0, 1, 2, 3].map((i) => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}`, position: { x: i * 600, z: 0 } }))
  return p
}
const PRICES = { sheets: { board16: 480000, board18: 556000, back: 120000, mdfM2: 350000 }, cutPerSheet: 40000, markupPercent: 10 }
const STORE = { id: 'o1', material: 'board', materialId: null, thickness: 18, length: 2000, width: 1200, source_project_id: null, created_at: '2026-11-01T10:00:00Z' }

beforeEach(() => {
  setUp()
  server.add('k', kitchen())
  server.offcuts = [STORE]
  server.priceBook = PRICES
})
afterEach(async () => { vi.restoreAllMocks(); await tearDown() })

/** The first cabinet's. */
const width = async () => (await screen.findAllByLabelText<HTMLInputElement>(t('mebel.width')))[0]
const setWidth = async (v: number) => fireEvent.change(await width(), { target: { value: String(v) } })
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name: t(name) }))
/** Everything the page says of the layout: the sheets drawn, their headings, the numbers and the price. */
async function look() {
  await width()
  const bar = screen.getByRole('group', { name: t('mebel.summary.label') })
  await waitFor(() => expect(within(bar).getByRole('button', { name: new RegExp(t('mebel.summary.price_label')) })).not.toHaveTextContent('—'))
  tab('mebel.tab.nesting')
  const main = screen.getByTestId('mebel-result')
  const drawings = [...main.querySelectorAll('svg[role="img"]')].map((s) => s.outerHTML)
  const headings = within(main).getAllByRole('heading').map((h) => h.textContent)
  tab('mebel.tab.bom')
  const price = [...main.querySelectorAll('table')].map((x) => x.textContent)
  tab('mebel.tab.parts')
  return { summary: bar.textContent, drawings, headings, price }
}
const cutButton = () => screen.findByRole('button', { name: t('mebel.offcuts.cut') })
const cut = async () => {
  await width()
  await waitFor(async () => expect(await cutButton()).toBeEnabled())
  fireEvent.click(await cutButton())
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('mebel.offcuts.cut') }))
  await tick(100)
  expect(await screen.findByTestId('cut-at')).toBeInTheDocument()
}
/** Nothing kept in memory or on the device. */
const elsewhere = async () => { app.unmount(); client.clear(); localStorage.clear(); open('/mebel/k'); return look() }
const sent = () => server.calls.filter((c) => !c.startsWith('GET '))
const bin = () => t('mebel.offcuts.bin', { l: 2000, w: 1200 })
const row = () => server.rows.get('k')!

describe('a job marked cut', () => {
  it('keeps its sheets, drawing and price: here, a visit later and on another device', async () => {
    open('/mebel/k')
    const before = await look()
    expect(before.drawings.join()).toContain('M4-01')
    expect(before.headings.join()).toContain(t('mebel.nest.from_store', { count: 1 }))
    await cut()
    expect(server.offcuts.map((o) => o.id)).not.toContain('o1')
    expect(await look()).toEqual(before)
    await go('/mebel')
    await go('/mebel/k')
    expect(await look()).toEqual(before)
    expect(await elsewhere()).toEqual(before)
    await tick(5000)
    expect(sent()).toEqual(['POST /mebel/projects/k/cut'])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(status()).toHaveTextContent(t('mebel.saved'))
  })

  it('the PDF holds the same sheets', async () => {
    const printed: string[][] = []
    vi.spyOn(window, 'print').mockImplementation(() => {
      printed.push([...screen.getByTestId('mebel-print').querySelectorAll('[data-testid="sheet-outline"]')].map((s) => s.closest('svg')!.outerHTML))
    })
    const pdf = async () => {
      fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.export') }))
      await tick(100)
      fireEvent.click(screen.getByRole('menuitem', { name: t('mebel.export_pdf') }))
      await tick(100)
    }
    open('/mebel/k')
    await look()
    await pdf()
    await cut()
    await elsewhere()
    await pdf()
    expect(printed).toHaveLength(2)
    expect(printed[0].length).toBeGreaterThan(2)
    expect(printed[1]).toEqual(printed[0])
  })

  it('keeps it through a rename, a restored draft and an older page\'s save', async () => {
    open('/mebel/k')
    const before = await look()
    await cut()
    fireEvent.click(screen.getByRole('button', { name: t('mebel.header.rename', { name: 'Burchakli' }) }))
    fireEvent.change(screen.getByRole('textbox', { name: t('mebel.project_name') }), { target: { value: 'Burchakli 2' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: t('mebel.project_name') }), { key: 'Enter' })
    await tick(1100)
    await waitFor(() => expect(row().name).toBe('Burchakli 2'))
    expect(row()).toMatchObject({ cut_at: expect.any(String), cut_rules: 2, cut_layout: expect.any(Array) })
    expect(await look()).toEqual(before)
    // an older page's save sends the project alone
    expect(server.puts.at(-1)!.body).not.toHaveProperty('layout')
    expect(JSON.stringify(server.puts.at(-1)!.body)).not.toMatch(/cut_?layout/i)
    server.editElsewhere('k', (p) => { p.name = 'Burchakli 3' })
    expect(await elsewhere()).toEqual(before)

    // renamed with no connection, left, and restored at the next visit
    server.offline = true
    fireEvent.click(screen.getByRole('button', { name: t('mebel.header.rename', { name: 'Burchakli 3' }) }))
    fireEvent.change(screen.getByRole('textbox', { name: t('mebel.project_name') }), { target: { value: 'Burchakli 4' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: t('mebel.project_name') }), { key: 'Enter' })
    await tick(5000)
    app.unmount()
    client.clear()
    server.offline = false
    open('/mebel/k')
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.sync.draft_restore') }))
    await tick(1100)
    await waitFor(() => expect(row().name).toBe('Burchakli 4'))
    expect(row().cut_layout).toEqual(expect.any(Array))
    expect(await look()).toEqual(before)
  })

  it('edited after it, is laid out anew without the store; the size put back, as sawn again', async () => {
    open('/mebel/k')
    const before = await look()
    await cut()
    await setWidth(650)
    await tick(1100)
    await waitFor(() => expect(server.width('k')).toBe(650))
    const edited = await look()
    expect(edited.drawings).not.toEqual(before.drawings)
    expect(edited.headings.join()).not.toContain(t('mebel.nest.from_store', { count: 1 }))
    expect(await elsewhere()).toEqual(edited)
    await setWidth(600)
    expect(await look()).toEqual(before)
  })

  it('cut on another device while open here: this page takes the layout with the mark', async () => {
    open('/mebel/k')
    const before = await look()
    await cut()
    const { cut_layout, cut_rules } = structuredClone(row())
    app.unmount()
    client.clear()
    // the same job again, not cut, open here with the offcut gone from the store meanwhile
    Object.assign(row(), { cut_at: null, cut_rules: null, cut_layout: null })
    open('/mebel/k')
    expect((await look()).drawings).not.toEqual(before.drawings)
    server.cut('k', cut_rules!, cut_layout!)
    fireEvent.click(await screen.findByRole('button', { name: t('mebel.header.export') }))
    await screen.findByTestId('cut-at')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(await look()).toEqual(before)
  })

  it.each(['before layouts were kept', 'with one past the server\'s limit'])('%s: laid out without the store, as it always was', async (which) => {
    open('/mebel/k')
    const before = await look()
    if (which.startsWith('before')) { server.cut('k', 2); server.offcuts = [] } else { server.layoutTooLarge = true; await cut() }
    const after = await elsewhere()
    expect(screen.getByTestId('cut-at')).toBeInTheDocument()
    expect(row().cut_layout).toBeNull()
    expect(after.drawings.length).toBeGreaterThan(0)
    expect(after.drawings).not.toEqual(before.drawings)
    expect(after.headings.join()).not.toContain(t('mebel.nest.from_store', { count: 1 }))
  })

  it('a job not cut shows no stored layout, whatever the answer holds', async () => {
    open('/mebel/k')
    const before = await look()
    await cut()
    row().cut_at = null
    const again = await elsewhere()
    expect(await cutButton()).toBeInTheDocument()
    expect(before.drawings.join()).toContain(bin())
    expect(again.drawings.join()).not.toContain(bin())
  })

  it('its copy carries none', async () => {
    open('/mebel/k')
    await look()
    await cut()
    let copy: unknown
    server.intercept = (m, path, body) => {
      if (m !== 'POST' || path !== '/mebel/projects') return undefined
      copy = body
      server.add('nusxa', { ...body.data, name: body.name })
      return new Response(JSON.stringify(server.rows.get('nusxa')), { status: 201, headers: { 'Content-Type': 'application/json' } })
    }
    await go('/mebel')
    const card = (await screen.findByText('Burchakli')).closest('li, article, div[data-testid]') as HTMLElement
    const button = within(card).queryByRole('button', { name: t('mebel.list.copy') })
    if (button) fireEvent.click(button)
    else {
      fireEvent.click(within(card).getAllByRole('button')[0])
      fireEvent.click(await screen.findByRole('menuitem', { name: t('mebel.list.copy') }))
    }
    await tick(100)
    await waitFor(() => expect(copy).toBeDefined())
    expect(JSON.stringify(copy)).not.toMatch(/layout/i)
    await go('/mebel/nusxa')
    expect(await cutButton()).toBeInTheDocument()
  })
})
