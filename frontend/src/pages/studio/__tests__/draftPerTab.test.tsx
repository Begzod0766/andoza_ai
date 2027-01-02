/**
 * One room in two tabs of one browser (Codex's check of 2027-01-02, finding 2): the save of one removed the
 * edits the other one had kept on the device and not managed to save. The studio here is one tab; the other
 * is the draft's module loaded once more, as another page load has it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor, act, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { lastRoomEditAt, readRoomDraft } from '@/lib/roomDraft'
import { ApiError } from '@/lib/api/client'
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

const T0 = new Date(Date.now() - 3600_000).toISOString()
/** After every save here, and before an edit made in the test. */
const LATER = Date.parse(T0) + 60_000
const ceilingState = (mm: number) => ({ name: 'Oshxona', state: { name: 'Oshxona', ceilingHeight: mm }, ceiling_h: mm / 1000 })

let server: Record<string, unknown>
type Patch = Record<string, unknown>
const getRoom = vi.fn(async () => structuredClone(server))
const updateRoom = vi.fn(async (_id: string, { expected_updated_at: _, ...data }: Patch) => {
  server = { ...server, ...data, updated_at: new Date(Date.parse(server.updated_at as string) + 1000).toISOString() }
  return structuredClone(server)
})
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: () => getRoom(),
  updateRoom: (id: string, data: Patch) => updateRoom(id, data),
}))

import StudioPage from '../StudioPage'

let save: () => Promise<void>
function Scene() {
  save = useOutletContext<{ onSave: () => Promise<void> }>().onSave
  return <p>scene</p>
}

let client: QueryClient
const renderStudio = () => render(
  <QueryClientProvider client={(client = new QueryClient({ defaultOptions: { queries: { retry: false } } }))}>
    <MemoryRouter initialEntries={['/studio/A']}>
      <Routes><Route path="/studio/:roomId" element={<StudioPage />}><Route index element={<Scene />} /></Route></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)

let locks: ReturnType<typeof fakeLocks>
type Tab = typeof import('@/lib/roomDraft') & { closed(): void }
/** With the room open. */
async function anotherTab(): Promise<Tab> {
  vi.resetModules()
  const { showRoomOpen, thisTab } = await import('@/lib/openTabs')
  showRoomOpen('A')
  return { ...(await import('@/lib/roomDraft')), closed: () => locks.close(thisTab) }
}
const ceilingIn = (tab: Pick<Tab, 'readRoomDraft'>) =>
  (tab.readRoomDraft('u1', 'A')?.payload.state as { ceilingHeight?: number } | undefined)?.ceilingHeight
const opened = () => waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 50)) })
const ceiling = (mm: number) => act(() => useRoomStore.getState().setCeilingHeight(mm))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  locks = fakeLocks()
  useRoomStore.getState().resetRoom()
  server = {
    id: 'A', apartment_id: 'apt', room_type: 'oshxona', updated_at: T0, ...ceilingState(2700),
    length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5, surfaces: {},
  }
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
})
afterEach(() => locks.remove())

describe('another tab holds an edit of the room it could not save', () => {
  it('a save of this tab leaves it; the other one closed, the room opened again offers it', async () => {
    const other = await anotherTab()
    const studio = renderStudio()
    await opened()
    other.writeRoomDraft('u1', 'A', T0, ceilingState(3170), { editedAt: LATER })
    ceiling(2860)
    await waitFor(() => expect(useRoomStore.getState().isDirty).toBe(false), { timeout: 4000 })
    expect(server).toMatchObject({ ceiling_h: 2.86 })
    expect(ceilingIn(other)).toBe(3170)

    studio.unmount()
    act(() => useRoomStore.getState().resetRoom())
    other.writeRoomDraft('u1', 'A', T0, ceilingState(3170), { editedAt: LATER }) // its last edit, and it is closed
    other.closed()
    renderStudio()
    fireEvent.click(await screen.findByText('Tiklash'))
    expect(useRoomStore.getState()).toMatchObject({ ceilingHeight: 3170, isDirty: true })
    await waitFor(() => expect(server).toMatchObject({ ceiling_h: 3.17 }), { timeout: 4000 })
    await waitFor(() => expect([ceilingIn(other), ceilingIn({ readRoomDraft })]).toEqual([undefined, undefined]))
  }, 15_000)

  it('still open and saving it: this one is not asked about it, and leaves it', async () => {
    const other = await anotherTab()
    other.writeRoomDraft('u1', 'A', T0, ceilingState(3170), { editedAt: LATER })
    renderStudio()
    await opened()
    await settle()
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
    expect(ceilingIn(other)).toBe(3170)
  })

  it('opened offline: the copy of a closed tab is offered, that of an open one is not', async () => {
    const other = await anotherTab()
    other.writeRoomDraft('u1', 'A', T0, ceilingState(3170), { editedAt: LATER, apartmentId: 'apt' })
    getRoom.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const studio = renderStudio()
    await waitFor(() => expect(getRoom).toHaveBeenCalled())
    await settle()
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
    studio.unmount()

    other.closed()
    getRoom.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    renderStudio()
    expect(await screen.findByTestId('room-draft-offer')).toBeInTheDocument()
  })
})

// D-2 of the check of PR #721: a tab was taken to save the room for as long as it was open, wherever it had gone.
describe('this tab has left the room with an edit it could not save, and is open still', () => {
  const save1 = updateRoom.getMockImplementation()!
  afterEach(() => { updateRoom.mockImplementation(save1) })
  /** The ceiling a second tab opening the room is asked about. */
  const askedIn = async (tab: Tab, room = 'A') => {
    const offer = vi.fn()
    tab.offerRoomDraft('u1', room, server as never, offer)
    await settle()
    return offer.mock.calls[0]?.[0].payload.state.ceilingHeight
  }

  it('the second tab is asked about it; not while the room is open here, nor once it is open again', async () => {
    const other = await anotherTab()
    const studio = renderStudio()
    await opened()
    updateRoom.mockRejectedValue(new TypeError('Failed to fetch'))
    ceiling(3170)
    await act(() => save())
    expect(ceilingIn({ readRoomDraft })).toBe(3170)
    expect(await askedIn(other)).toBeUndefined()
    studio.unmount()
    await settle()
    expect(await askedIn(other)).toBe(3170)
    const again = renderStudio()
    await settle()
    expect(await askedIn(other)).toBeUndefined()
    again.unmount()
    await settle()
    expect(await askedIn(other)).toBe(3170)
  })

  it('not while the save it left with is on its way', async () => {
    const other = await anotherTab()
    const studio = renderStudio()
    await opened()
    let fail = () => {}
    updateRoom.mockImplementation(() => new Promise((_, no) => { fail = () => no(new TypeError('Failed to fetch')) }))
    ceiling(3170)
    studio.unmount()
    await settle()
    expect(ceilingIn({ readRoomDraft })).toBe(3170)
    expect(await askedIn(other)).toBeUndefined()
    fail()
    await settle()
    expect(await askedIn(other)).toBe(3170)
  })

  it('opened again here while that save is on its way: it is this tab\'s', async () => {
    const other = await anotherTab()
    const studio = renderStudio()
    await opened()
    let fail = () => {}
    updateRoom.mockImplementation(() => new Promise((_, no) => { fail = () => no(new TypeError('Failed to fetch')) }))
    ceiling(3170)
    studio.unmount()
    await settle()
    renderStudio()
    fail()
    await settle()
    expect(await askedIn(other)).toBeUndefined()
  })

  it('with another room open in the studio here', async () => {
    const other = await anotherTab()
    let go: (to: string) => void = () => {}
    const Go = () => { go = useNavigate(); return null }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/studio/A']}>
          <Go />
          <Routes><Route path="/studio/:roomId" element={<StudioPage />}><Route index element={<Scene />} /></Route></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await opened()
    updateRoom.mockRejectedValue(new TypeError('Failed to fetch'))
    ceiling(3170)
    await act(() => save())
    const roomA = server
    server = { ...server, id: 'B', ...ceilingState(2500) }
    act(() => go('/studio/B'))
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
    await settle()
    server = roomA
    expect(await askedIn(other)).toBe(3170)
  })
})

describe('copies left by several closed tabs', () => {
  const two = async () => {
    const [a, b] = [await anotherTab(), await anotherTab()]
    a.writeRoomDraft('u1', 'A', T0, ceilingState(3100), { editedAt: LATER })
    b.writeRoomDraft('u1', 'A', T0, ceilingState(3200), { editedAt: LATER + 5 })
    a.closed()
    b.closed()
    renderStudio()
    await screen.findByTestId('room-draft-offer')
    return [a, b]
  }

  it('the newest is offered; refused, the next one; then no more', async () => {
    const [a, b] = await two()
    fireEvent.click(screen.getByText('Serverdagi nusxani qoldirish'))
    await settle()
    expect([ceilingIn(a), ceilingIn(b)]).toEqual([3100, undefined])
    fireEvent.click(screen.getByText('Serverdagi nusxani qoldirish'))
    await settle()
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
    expect([ceilingIn(a), ceilingIn(b)]).toEqual([undefined, undefined])
    expect(useRoomStore.getState()).toMatchObject({ ceilingHeight: 2700, isDirty: false })
  })

  it('while it asks, a save of the page sends nothing: this copy is without those edits', async () => {
    await two()
    await act(() => save())
    expect(updateRoom).not.toHaveBeenCalled()
  })

  it('one is restored and saved: the other stays for the next opening', async () => {
    const [a, b] = await two()
    fireEvent.click(screen.getByText('Tiklash'))
    await waitFor(() => expect(server).toMatchObject({ ceiling_h: 3.2 }), { timeout: 4000 })
    await settle()
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
    expect([ceilingIn(a), ceilingIn(b)]).toEqual([3100, undefined])
  }, 15_000)
})

// Finding 3 of the same check: only the times were compared, and an edit the server never had was dropped without a word.
describe('the server has a later copy than the edit kept here', () => {
  /** As Postgres gives a JSONB value back: the keys in an order of its own. */
  const jsonb = (v: unknown): unknown => Array.isArray(v) ? v.map(jsonb)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([k, x]) => [k, jsonb(x)]))
    : v
  const NEWER = 'Serverdagi nusxa esa shu orada yangilangan'
  const NEVER = 'serverga yetib bormagan'
  const KEEP = 'Serverdagi nusxani qoldirish'
  /** The question's words, and its buttons, the advised one first: it alone stands out. */
  const question = async () => {
    const offer = await screen.findByTestId('room-draft-offer')
    expect([...offer.querySelectorAll('button')].map((b) => b.className.includes('bg-card-soft'))).toEqual([false, true])
    return { words: offer.closest('[role="dialog"]')!.textContent!, buttons: [...offer.querySelectorAll('button')].map((b) => b.textContent) }
  }
  const sofa = { id: 'f1', furniture_id: 'x', x: 0, y: 0, rotation: 0, name: 'Divan' }
  /** Another device, or this one on the projects page, saves the room. */
  const savedElsewhere = (data: object, at = Date.now() + 60_000) => { server = { ...server, ...data, updated_at: new Date(at).toISOString() } }
  /** An edit of the ceiling kept as this page is closed, its save with no answer. */
  const editedAndClosed = async (mm: number) => {
    const studio = renderStudio()
    await opened()
    await settle()
    updateRoom.mockRejectedValue(new TypeError('Failed to fetch'))
    ceiling(mm)
    studio.unmount()
    await settle()
    const [sent] = updateRoom.mock.calls.slice(-1)
    updateRoom.mockClear()
    updateRoom.mockImplementation(save1)
    act(() => useRoomStore.getState().resetRoom())
    return sent[1]
  }
  const save1 = updateRoom.getMockImplementation()!

  it('another device renamed the room since: the edit is offered, with a word of that save, and restored', async () => {
    await editedAndClosed(3210)
    savedElsewhere({ name: 'Katta oshxona' })
    renderStudio()
    expect(await screen.findByText(new RegExp(NEWER))).toBeInTheDocument()
    expect(useRoomStore.getState().name).toBe('Katta oshxona')
    fireEvent.click(screen.getByText('Tiklash'))
    await waitFor(() => expect(server).toMatchObject({ ceiling_h: 3.21 }), { timeout: 4000 })
  }, 15_000)

  // D-1: the save went out as the page closed, and landed. The question said it never had, and advised to go over
  // what was done on the phone since.
  it('that save landed as the tab closed, and the phone put a sofa in: not said to be lost, and not advised', async () => {
    const { expected_updated_at: _, ...sent } = await editedAndClosed(3210)
    savedElsewhere({ ...sent, state: { ...(sent.state as object), furniture: [sofa] } })
    renderStudio()
    const { words, buttons } = await question()
    expect(words).toContain(NEWER)
    expect(words).not.toContain(NEVER)
    expect(words).not.toContain('Saqlanmagan')
    expect(buttons).toEqual([KEEP, 'Tiklash'])
    fireEvent.click(screen.getByText(KEEP))
    await settle()
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
    expect(useRoomStore.getState()).toMatchObject({ ceilingHeight: 3210, furniture: [sofa], isDirty: false })
    expect(updateRoom).not.toHaveBeenCalled()
  })

  it('no connection as it was made: it never arrived, and that is said', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await editedAndClosed(3210)
    onLine.mockRestore()
    savedElsewhere({ name: 'Katta oshxona' })
    renderStudio()
    const { words, buttons } = await question()
    expect(words).toContain(NEVER)
    expect(words).toContain(NEWER)
    expect(buttons).toEqual([KEEP, 'Tiklash'])
  })

  // D-4: the times of two machines' clocks were compared.
  it('saved elsewhere before the edit was made here on the old copy: said all the same', async () => {
    await editedAndClosed(3210)
    savedElsewhere({ name: 'Katta oshxona' }, LATER)
    renderStudio()
    const { words, buttons } = await question()
    expect(words).toContain(NEWER)
    expect(buttons).toEqual([KEEP, 'Tiklash'])
  })

  it.each([['as it should be', -3600_000], ['behind the server\'s', 3600_000]])('the copy it was made on is there still, this clock %s: it never arrived, and restoring is advised', async (_, ahead) => {
    server = { ...server, updated_at: new Date(Date.now() + ahead).toISOString() }
    await editedAndClosed(3210)
    renderStudio()
    const { words, buttons } = await question()
    expect(words).toContain(NEVER)
    expect(words).not.toContain(NEWER)
    expect(buttons).toEqual(['Tiklash', KEEP])
  })

  it('refused by the server with an answer: it did not arrive', async () => {
    const studio = renderStudio()
    await opened()
    await settle()
    updateRoom.mockRejectedValue(new ApiError('bad', 422))
    ceiling(3210)
    await act(() => save())
    expect(readRoomDraft('u1', 'A')).toMatchObject({ baseUpdatedAt: T0 })
    expect(readRoomDraft('u1', 'A')?.sent).toBeUndefined()
    studio.unmount()
    updateRoom.mockImplementation(save1)
  })

  it('saved, with no edit timed here: nothing is left on the device', async () => {
    renderStudio()
    await opened()
    lastRoomEditAt.current = 0
    act(() => useRoomStore.setState({ isDirty: true }))
    await act(() => save())
    expect(updateRoom).toHaveBeenCalledTimes(1)
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('edited while a save was on its way, which landed: that edit has not been sent', async () => {
    const studio = renderStudio()
    await opened()
    await settle()
    updateRoom.mockImplementationOnce(async (id, data) => { useRoomStore.getState().setCeilingHeight(3300); return save1(id, data) })
    updateRoom.mockRejectedValueOnce(new ApiError('bad', 422)) // the next one, at once
    ceiling(3210)
    await act(() => save())
    expect(server).toMatchObject({ ceiling_h: 3.21 })
    expect(readRoomDraft('u1', 'A')).toMatchObject({ baseUpdatedAt: server.updated_at, payload: { ceiling_h: 3.3 } })
    expect(readRoomDraft('u1', 'A')?.sent).toBeUndefined()
    studio.unmount()
  })

  it('refused (409) by the save after one with no answer: that one may have arrived', async () => {
    const studio = renderStudio()
    await opened()
    await settle()
    updateRoom.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    ceiling(3210)
    await act(() => save())
    expect(readRoomDraft('u1', 'A')).toMatchObject({ sent: true })
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    updateRoom.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await act(() => save())
    onLine.mockRestore()
    expect(readRoomDraft('u1', 'A')).toMatchObject({ sent: true })
    updateRoom.mockRejectedValueOnce(new RoomChangedError())
    savedElsewhere({ name: 'Katta oshxona' })
    await act(() => save())
    await screen.findByTestId('room-conflict')
    expect(readRoomDraft('u1', 'A')).toMatchObject({ sent: true, conflict: true })
    studio.unmount()
  })

  it('it is that very save, whose answer never came: nothing is asked, and nothing kept', async () => {
    const { expected_updated_at: _, ...sent } = await editedAndClosed(3210)
    expect(ceilingIn({ readRoomDraft })).toBe(3210)
    server = { ...server, ...(jsonb(structuredClone(sent)) as object), updated_at: new Date(Date.now() + 60_000).toISOString() }
    renderStudio()
    await opened()
    await settle()
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
    expect(ceilingIn({ readRoomDraft })).toBeUndefined()
  })

  it('that save seen here by an open page: changed on from it, it is not asked about later', async () => {
    const other = await anotherTab()
    const studio = renderStudio()
    await opened()
    other.writeRoomDraft('u1', 'A', T0, ceilingState(3170), { editedAt: LATER })
    other.closed()
    server = { ...server, ...(jsonb(ceilingState(3170)) as object), surfaces: null, updated_at: new Date(LATER).toISOString() }
    await act(() => client.invalidateQueries({ queryKey: ['room', 'A'] })) // the person is back at this page
    await waitFor(() => expect(useRoomStore.getState().ceilingHeight).toBe(3170))
    ceiling(2500)
    await waitFor(() => expect(server).toMatchObject({ ceiling_h: 2.5 }), { timeout: 4000 })
    studio.unmount()
    act(() => useRoomStore.getState().resetRoom())
    renderStudio()
    await opened()
    await settle()
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
  }, 15_000)
})
