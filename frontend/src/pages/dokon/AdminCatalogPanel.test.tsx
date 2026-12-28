import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import AdminCatalogPanel from './AdminCatalogPanel'

const pending = vi.hoisted(() => ({ getPendingQueue: vi.fn(), listAdminOrders: vi.fn() }))
vi.mock('@/lib/api', () => ({
  getPendingQueue: (...a: unknown[]) => pending.getPendingQueue(...a),
  listAdminOrders: (...a: unknown[]) => pending.listAdminOrders(...a),
}))
// The tabs' own contents are tested on their own; here only which one shows.
vi.mock('./admin/ModerationQueue', () => ({ ModerationQueue: () => <p>moderation-panel</p> }))
vi.mock('./admin/AdminOrders', () => ({ AdminOrders: () => <p>orders-panel</p> }))
vi.mock('./admin/ProductsTab', () => ({ ProductsTab: () => <p>products-panel</p> }))
vi.mock('./admin/CatalogOverview', () => ({ CatalogOverview: () => <p>stores-panel</p> }))
vi.mock('./admin/StoreProfile', () => ({ StoreProfile: () => <p>store-profile</p> }))
vi.mock('./admin/NormsTab', () => ({ NormsTab: () => <p>norms-panel</p> }))

let location = { search: '' }
function Probe() {
  const l = useLocation()
  location = { search: l.search }
  return null
}

function mount(url = '/dokon') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <AdminCatalogPanel />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const queue = (n: number) => ({ stores: Array.from({ length: n }, (_, i) => ({ id: `s${i}` })), furniture: [], ustalar: [] })

beforeEach(() => {
  pending.getPendingQueue.mockReset().mockResolvedValue(queue(0))
  pending.listAdminOrders.mockReset().mockResolvedValue([{ id: 'o1' }, { id: 'o2' }])
})

describe('AdminCatalogPanel tabs', () => {
  it('opens Buyurtmalar when nothing waits for moderation', async () => {
    mount()
    expect(await screen.findByText('orders-panel')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Buyurtmalar/ })).toHaveAttribute('aria-selected', 'true')
    expect(pending.listAdminOrders).toHaveBeenCalledWith(expect.objectContaining({ status: 'accepted' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: /Buyurtmalar/ })).toHaveTextContent('2'))
  })

  it('opens Moderatsiya when something is pending, with its count', async () => {
    pending.getPendingQueue.mockResolvedValue(queue(3))
    mount()
    expect(await screen.findByText('moderation-panel')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Moderatsiya/ })).toHaveTextContent('3')
  })

  it('?tab=products opens Tovarlar; an unknown tab falls back to the default', async () => {
    mount('/dokon?tab=products')
    expect(await screen.findByText('products-panel')).toBeInTheDocument()
    mount('/dokon?tab=bogus')
    expect(await screen.findByText('orders-panel')).toBeInTheDocument()
  })

  it('switching a tab writes ?tab=', async () => {
    mount()
    await screen.findByText('orders-panel')
    fireEvent.click(screen.getByRole('tab', { name: /Do'konlar/ }))
    expect(await screen.findByText('stores-panel')).toBeInTheDocument()
    expect(location.search).toBe('?tab=stores')
  })

  it('Narxlar opens the prices (2026-11-15)', async () => {
    mount()
    await screen.findByText('orders-panel')
    fireEvent.click(screen.getByRole('tab', { name: /Narxlar/ }))
    expect(await screen.findByText('norms-panel')).toBeInTheDocument()
    expect(location.search).toBe('?tab=norms')
  })
})

describe("Admin navigation and counters", () => {
  it("opens the queue even if only wallpaper and material requests are pending", async () => {
    pending.getPendingQueue.mockResolvedValue({ ...queue(0), wallpapers: [{id:"w"}], materials: [{id:"m"}] })
    mount("/admin")
    await screen.findByText("moderation-panel")
    expect(screen.getByRole("tab", {name:/Moderatsiya/})).toHaveTextContent("2")
    expect(screen.getByRole("link", {name:/Do.konni ko.rish/})).toHaveAttribute("href", "/dokon")
  })

  it("keeps the current work open when the moderation count changes", async () => {
    mount("/admin")
    await screen.findByText("orders-panel")
    pending.getPendingQueue.mockResolvedValue(queue(1))
    fireEvent.click(screen.getByRole("button", {name:"Yangilash"}))
    await waitFor(() => expect(screen.getByRole("tab", {name:/Moderatsiya/})).toHaveTextContent("1"))
    expect(screen.getByText("orders-panel")).toBeInTheDocument()
  })

  it("moves focus and selection together with the arrow keys", async () => {
    mount("/admin?tab=orders")
    const tab = await screen.findByRole("tab", {name:/Buyurtmalar/})
    fireEvent.keyDown(tab, {key:"ArrowRight"})
    const chosen = screen.getByRole("tab", {name:/Tovarlar/})
    expect(chosen).toHaveFocus()
    expect(chosen).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", chosen.id)
  })
})
