/**
 * Anything that adds or removes a room or a project refreshes the cached project list.
 *
 * Prod QA 2026-12-03: after deleting a project's rooms in the studio, /projects kept showing the
 * old room count until a reload — its list sat in the react-query cache for five minutes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { apiClient } from '../client'
import { createApartment, deleteApartment } from '../apartments'
import { createRoom, deleteRoom } from '../rooms'
import { queryClient } from '@/lib/queryClient'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import ProjectsPage from '@/pages/projects/ProjectsPage'

vi.mock('../client', async () => {
  const actual = await vi.importActual<typeof import('../client')>('../client')
  return { ...actual, apiClient: vi.fn() }
})

describe('project list cache', () => {
  beforeEach(() => {
    vi.mocked(apiClient).mockReset()
    queryClient.clear()
  })
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ['createApartment', () => createApartment({ name: 'Uy' })],
    ['deleteApartment', () => deleteApartment('a1')],
    ['createRoom', () => createRoom('a1', { name: 'Xona' } as never)],
    ['deleteRoom', () => deleteRoom('r1')],
  ])('%s invalidates the project list', async (_name, call) => {
    vi.mocked(apiClient).mockResolvedValue({ id: 'x' } as never)
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await call()
    expect(spy).toHaveBeenCalledWith({ queryKey: ['apartments'] })
  })

  it('does not invalidate when the request failed', async () => {
    vi.mocked(apiClient).mockRejectedValue(new Error('HTTP 500'))
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    await expect(deleteRoom('r1')).rejects.toThrow()
    expect(spy).not.toHaveBeenCalled()
  })

  it('deleteApartment sends DELETE /apartments/{id}', async () => {
    vi.mocked(apiClient).mockResolvedValue(undefined as never)
    await deleteApartment('a1')
    expect(apiClient).toHaveBeenCalledWith('/apartments/a1', { method: 'DELETE' })
  })

  it('the room count on /projects drops as soon as a room is deleted, without a reload', async () => {
    let rooms = [{ id: 'r1', name: 'Xona 1' }, { id: 'r2', name: 'Xona 2' }]
    vi.mocked(apiClient).mockImplementation((async (path: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        rooms = rooms.filter((r) => `/rooms/${r.id}` !== path)
        return undefined
      }
      return [{ id: 'a1', name: 'Uy', created_at: new Date().toISOString(), rooms }]
    }) as never)

    render(
      <QueryClientProvider client={queryClient}>
        <FeedbackProvider><MemoryRouter><ProjectsPage /></MemoryRouter></FeedbackProvider>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByText('xona').previousElementSibling).toHaveTextContent('2'))

    await act(async () => { await deleteRoom('r2') })

    await waitFor(() => expect(screen.getByText('xona').previousElementSibling).toHaveTextContent('1'))
  })
})
