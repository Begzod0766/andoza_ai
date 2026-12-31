/**
 * «So'rovlar jurnali» is its own admin page (/admin/sorovlar): a sidebar button and a Profil menu
 * row for admins only, a guard for everyone else, and the old Do'kon tab link sent on to it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RequireAdmin } from '@/router'
import { AppShell } from '@/components/layout/AppShell'
import ProfilePage from '@/pages/profile/ProfilePage'
import AdminCatalogPanel from '@/pages/dokon/AdminCatalogPanel'
import { useAuthStore } from '@/store/authStore'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'

vi.mock('@/lib/api', async (importActual) => ({
  ...(await importActual<object>()),
  getPendingQueue: () => Promise.resolve({ stores: [], furniture: [], ustalar: [] }),
  listAdminOrders: () => Promise.resolve([]),
}))

const ADMIN = { id: 'a1', phone: null, username: 'admin', name: 'Admin', created_at: '2026-01-01', is_admin: true }
const USER = { ...ADMIN, id: 'u1', username: 'aziz', is_admin: false }

function wrap(node: React.ReactNode, url = '/projects') {
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ConfirmProvider><MemoryRouter initialEntries={[url]}>{node}</MemoryRouter></ConfirmProvider>
    </QueryClientProvider>
  )
}

function railLinks() {
  const rail = screen.getByRole('complementary', { name: 'Asosiy navigatsiya' })
  return within(rail).getAllByRole('link').map((a) => a.getAttribute('href'))
}

afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }))

describe('sidebar button', () => {
  it('shows the request log to an admin, with its name as the tooltip', () => {
    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    render(wrap(<AppShell />))
    expect(railLinks()).toContain('/admin')
    expect(railLinks()).toContain('/admin/sorovlar')
    const link = screen.getByRole('link', { name: "So'rovlar jurnali" })
    expect(link).toHaveAttribute('title', "So'rovlar jurnali")
  })

  it('hides it from everyone else, and keeps it out of the phone bar', () => {
    useAuthStore.setState({ user: USER, isAuthenticated: true })
    render(wrap(<AppShell />))
    expect(railLinks()).not.toContain('/admin')
    expect(railLinks()).not.toContain('/admin/sorovlar')
    const bar = screen.getByRole('navigation', { name: 'Asosiy navigatsiya' })
    expect(within(bar).getAllByRole('link').map((a) => a.getAttribute('href'))).not.toContain('/admin/sorovlar')
  })
})

describe('Profil menu (the phone way in)', () => {
  it('lists the request log for an admin only', () => {
    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    const { unmount } = render(wrap(<ProfilePage />))
    expect(screen.getByText("So'rovlar jurnali")).toBeTruthy()
    unmount()
    useAuthStore.setState({ user: USER, isAuthenticated: true })
    render(wrap(<ProfilePage />))
    expect(screen.queryByText("So'rovlar jurnali")).toBeNull()
  })
})

describe('RequireAdmin', () => {
  function mount() {
    const router = createMemoryRouter(
      [
        { path: '/projects', element: <p>projects</p> },
        { path: '/admin/sorovlar', element: <RequireAdmin><p>request-log</p></RequireAdmin> },
      ],
      { initialEntries: ['/admin/sorovlar'] },
    )
    render(<RouterProvider router={router} />)
  }

  beforeEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }))

  it('lets an admin in', () => {
    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    mount()
    expect(screen.getByText('request-log')).toBeInTheDocument()
  })

  it('sends anyone else to their projects', () => {
    useAuthStore.setState({ user: USER, isAuthenticated: true })
    mount()
    expect(screen.getByText('projects')).toBeInTheDocument()
  })
})

describe('the old Do\'kon tab link', () => {
  it('/dokon?tab=requests goes to /admin/sorovlar', async () => {
    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    const router = createMemoryRouter(
      [
        { path: '/dokon', element: <AdminCatalogPanel /> },
        { path: '/admin/sorovlar', element: <p>request-log</p> },
      ],
      { initialEntries: ['/dokon?tab=requests'] },
    )
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('request-log')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /So'rovlar/ })).toBeNull()
  })
})
