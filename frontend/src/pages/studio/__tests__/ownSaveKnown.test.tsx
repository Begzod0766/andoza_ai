/**
 * The recheck of PR #721, E-1: a save whose answer never came is this person's own work. The restore question took it
 * for another device's ("updated since", and the server's copy advised), and everything edited after that save was lost.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor, act, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { roomCopyStamp } from '@/lib/roomCopyStamp'
import { readRoomDraft } from '@/lib/roomDraft'
import { RoomChangedError } from '@/lib/api/rooms'
import { fakeLocks } from '@/lib/__tests__/fakeLocks'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

type Room = Record<string, unknown> & { updated_at: string; state: Record<string, unknown> }
let server: Room
/** What becomes of the next saves, one each; then all is well. `lands`: the server has it, and its answer is lost.
 *  `hangs`: the same, and no answer comes at all. `twin`: another device saved the very same a moment before. */
let fate: ('lands' | 'hangs' | 'dies' | 'twin')[]
const lost = () => new TypeError('Failed to fetch')
/** As Postgres gives a JSONB value back: the keys in an order of its own. */
const jsonb = (v: unknown): unknown => Array.isArray(v) ? v.map(jsonb)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([k, x]) => [k, jsonb(x)]))
  : v
const savedElsewhere = (data: object) => {
  server = { ...server, ...data, updated_at: new Date(Date.parse(server.updated_at) + 1000).toISOString() }
}
const getRoom = vi.fn(async () => structuredClone(server))
const updateRoom = vi.fn(async (_id: string, { expected_updated_at: over, ...data }: Record<string, unknown>) => {
  const how = fate.shift()
  if (how === 'dies') throw lost()
  if (over !== server.updated_at) throw new RoomChangedError()
  savedElsewhere(jsonb(JSON.parse(JSON.stringify(data))) as object)
  if (how === 'lands') throw lost()
  if (how === 'hangs') return new Promise<never>(() => {})
  if (how === 'twin') throw new RoomChangedError()
  return structuredClone(server)
})
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: () => getRoom(),
  updateRoom: (id: string, data: Record<string, unknown>) => updateRoom(id, data),
}))

import StudioPage from '../StudioPage'

let save: () => Promise<void>
function Scene() {
  save = useOutletContext<{ onSave: () => Promise<void> }>().onSave
  return <p>scene</p>
}
let client: QueryClient
const renderStudio = () => render(
  <QueryClientProvider client={client = new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/studio/A']}>
      <Routes><Route path="/studio/:roomId" element={<StudioPage />}><Route index element={<Scene />} /></Route></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 50)) })
const ceiling = (mm: number) => act(() => useRoomStore.getState().setCeilingHeight(mm))
const openStudio = async () => {
  const studio = renderStudio()
  await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  await settle()
  return studio
}
/** Each ceiling is set and saved, in turn, with the fate it is given; those after them are only set. Then the page is closed. */
async function editedAndClosed(saves: [number, 'lands' | 'dies'][], after: number[] = []) {
  const studio = await openStudio()
  for (const [mm, how] of saves) {
    ceiling(mm)
    fate = [how]
    await act(() => save())
  }
  await closedAfter(studio, after)
}
/** With no connection by then, if there are any. */
async function closedAfter(studio: { unmount(): void }, after: number[]) {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(after.length === 0)
  after.forEach(ceiling)
  fate = Array(9).fill('dies') // the last one goes out with the page
  studio.unmount()
  await settle()
  onLine.mockRestore()
  fate = []
  act(() => useRoomStore.getState().resetRoom())
}
const NEVER = 'serverga yetib bormagan'
const MAYBE = "serverga yetib borgan bo'lishi ham mumkin"
const NEWER = 'Serverdagi nusxa esa shu orada yangilangan'
const KEEP = 'Serverdagi nusxani qoldirish'
/** What the question says, and its buttons, the advised one first. */
async function question() {
  const offer = await screen.findByTestId('room-draft-offer')
  const words = offer.closest('[role="dialog"]')!.textContent!
  return { says: [NEVER, MAYBE, NEWER].filter((w) => words.includes(w)), buttons: [...offer.querySelectorAll('button')].map((b) => b.textContent) }
}
/** The walls of the server's copy, one of them longer. */
const widened = () => {
  const g = server.geometry as { walls: { length: number }[] }
  return { ...g, walls: g.walls.map((w, i) => (i ? w : { ...w, length: w.length + 0.5 })) }
}
const sofa = { id: 'f1', furniture_id: 'x', x: 0, y: 0, rotation: 0, name: 'Divan' }

let locks: ReturnType<typeof fakeLocks>
beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  locks = fakeLocks()
  fate = []
  useRoomStore.getState().resetRoom()
  server = {
    id: 'A', apartment_id: 'apt', room_type: 'oshxona', name: 'Oshxona', updated_at: new Date(Date.now() - 3600_000).toISOString(),
    state: { name: 'Oshxona', ceilingHeight: 2700 }, ceiling_h: 2.7, length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5, surfaces: {},
  }
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
})
afterEach(() => locks.remove())

describe("the server's copy is an earlier save of this person, its answer lost", () => {
  it.each<[string, [number, 'lands' | 'dies'][]]>([
    ['one save', [[2900, 'lands']]],
    ['the one before the last sent', [[2900, 'lands'], [2950, 'dies']]],
    ['the same one sent twice', [[2900, 'lands'], [2900, 'dies']]],
  ])('%s, and edits after it: they never arrived, and restoring them is advised', async (_, saves) => {
    await editedAndClosed(saves, [2960, 2980])
    expect(server).toMatchObject({ ceiling_h: 2.9 })
    await openStudio()
    expect(await question()).toEqual({ says: [NEVER], buttons: ['Tiklash', KEEP] })
    fireEvent.click(screen.getByText('Tiklash'))
    await waitFor(() => expect(server).toMatchObject({ ceiling_h: 2.98 }), { timeout: 4000 })
    await waitFor(() => expect(readRoomDraft('u1', 'A')).toBeNull())
  }, 15_000)

  it('keeps the question and the choices still, and protects a later change when restoring', async () => {
    await editedAndClosed([[2900, 'lands']], [2980])
    await openStudio()
    const first = await question()
    expect(first.buttons).toEqual(['Tiklash', KEEP])
    savedElsewhere({ state: { ...server.state, furniture: [sofa] } })
    act(() => { client.setQueryData(['room', 'A'], structuredClone(server)) })
    await settle()
    expect(await question()).toEqual(first)
    fireEvent.click(screen.getByText('Tiklash'))
    await act(() => save())
    await screen.findByTestId('room-conflict')
    expect(server.state.furniture).toEqual([sofa])
    expect(readRoomDraft('u1', 'A')?.payload.ceiling_h).toBe(2.98)
  })

  it('an edit put back as it was before that save is one too', async () => {
    await editedAndClosed([[2900, 'lands']], [2700])
    await openStudio()
    expect(await question()).toEqual({ says: [NEVER], buttons: ['Tiklash', KEEP] })
  })

  // A room opened for the first time is saved as the studio makes it, before anything is edited.
  it.each([['before its answer was given up', true], ['after that', false]])('a save with nothing edited in it, and the first edit made %s: that one never arrived', async (_, waiting) => {
    const studio = await openStudio()
    act(() => useRoomStore.getState().markSaved())
    savedElsewhere({ state: null }) // as the server has such a room
    roomCopyStamp('A').saved(server.updated_at)
    fate = [waiting ? 'hangs' : 'lands']
    let saving: Promise<void> | undefined
    await act(async () => { saving = save(); if (!waiting) await saving })
    await settle()
    expect([server.state, readRoomDraft('u1', 'A')]).toEqual([expect.objectContaining({ ceilingHeight: 2700 }), null])
    await closedAfter(studio, [2980])
    await openStudio()
    expect(await question()).toEqual({ says: [NEVER], buttons: ['Tiklash', KEEP] })
  })

  it('another device changed it on from there: that is said, and its copy advised; those edits never arrived', async () => {
    await editedAndClosed([[2900, 'lands']], [2980])
    savedElsewhere({ state: { ...server.state, furniture: [sofa] } })
    await openStudio()
    expect(await question()).toEqual({ says: [NEVER, NEWER], buttons: [KEEP, 'Tiklash'] })
  })

  it("another device changed only its walls since, which the room's state does not tell (the phone's app): said all the same", async () => {
    await editedAndClosed([[2900, 'lands']], [2980])
    savedElsewhere({ geometry: widened() })
    await openStudio()
    expect(await question()).toEqual({ says: [NEVER, NEWER], buttons: [KEEP, 'Tiklash'] })
  })

  it('the server keeps a ceiling to the centimetre: it is that save all the same', async () => {
    await editedAndClosed([[2905, 'lands']], [2980])
    server = { ...server, ceiling_h: 2.91 }
    await openStudio()
    expect(await question()).toEqual({ says: [NEVER], buttons: ['Tiklash', KEEP] })
  })

  it('the last edit was the one sent, and another device changed the room since: it may have arrived', async () => {
    await editedAndClosed([[2900, 'dies'], [2950, 'lands']])
    savedElsewhere({ state: { ...server.state, furniture: [sofa] } })
    await openStudio()
    expect(await question()).toEqual({ says: [MAYBE, NEWER], buttons: [KEEP, 'Tiklash'] })
  })
})

describe('the same page is open still, and saves again', () => {
  it('the edits after that save go over it, and nothing is asked', async () => {
    await openStudio()
    for (const mm of [2900, 2950]) {
      ceiling(mm)
      fate = mm === 2900 ? ['lands'] : []
      await act(() => save())
    }
    await settle()
    expect(screen.queryByTestId('room-conflict')).toBeNull()
    expect(server).toMatchObject({ ceiling_h: 2.95 })
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('another device changed it on from there: that is asked about, and not gone over', async () => {
    await openStudio()
    ceiling(2900)
    fate = ['lands']
    await act(() => save())
    savedElsewhere({ state: { ...server.state, furniture: [sofa] } })
    ceiling(2950)
    await act(() => save())
    expect(await screen.findByTestId('room-conflict')).toBeInTheDocument()
    expect(server).toMatchObject({ ceiling_h: 2.9, state: { furniture: [sofa] } })
  })

  it('another device changed only its walls since: that is asked about too', async () => {
    await openStudio()
    ceiling(2900)
    fate = ['lands']
    await act(() => save())
    savedElsewhere({ geometry: widened() })
    ceiling(2950)
    await act(() => save())
    expect(await screen.findByTestId('room-conflict')).toBeInTheDocument()
    expect(server).toMatchObject({ ceiling_h: 2.9 })
  })

  it('another device saved the very same: there is nothing to ask', async () => {
    await openStudio()
    ceiling(2900)
    fate = ['twin']
    await act(() => save())
    await settle()
    expect(screen.queryByTestId('room-conflict')).toBeNull()
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it("restored with no connection, over the copy before that save: the server's is that save, and the edits go over it", async () => {
    await editedAndClosed([[2900, 'lands']], [2980])
    getRoom.mockRejectedValueOnce(lost())
    renderStudio()
    expect((await question()).says).toEqual([NEVER])
    fireEvent.click(screen.getByText('Tiklash'))
    await waitFor(() => expect(server).toMatchObject({ ceiling_h: 2.98 }), { timeout: 4000 })
    expect(screen.queryByTestId('room-conflict')).toBeNull()
  }, 15_000)

  it('restored with no connection, edited on and closed again: that save is still known for its own', async () => {
    await editedAndClosed([[2900, 'lands']], [2980])
    getRoom.mockRejectedValueOnce(lost())
    const studio = renderStudio()
    await question()
    fireEvent.click(screen.getByText('Tiklash'))
    await waitFor(() => expect(useRoomStore.getState().ceilingHeight).toBe(2980))
    await closedAfter(studio, [3000])
    expect(server).toMatchObject({ ceiling_h: 2.9 })
    await openStudio()
    expect(await question()).toEqual({ says: [NEVER], buttons: ['Tiklash', KEEP] })
  }, 15_000)
})
