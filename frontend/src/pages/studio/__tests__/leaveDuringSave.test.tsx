/**
 * An edit made while the save before it is still out, and the studio left at once (the recheck of PR #703,
 * session-room-second-edit). It was never sent: it stayed on the device only, and a sign-out removed it
 * from there without a word. The first save's answer sends it now, and a sign-out waits for both.
 */
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AUTOSAVE_DELAY_MS } from '@/lib/autosave'
import { roomCopyStamp } from '@/lib/roomCopyStamp'
import { lastRoomEditAt, readRoomDraft, writeRoomDraft } from '@/lib/roomDraft'
import { useSignOut } from '@/lib/useSignOut'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'
import type { DesignState } from '@/store/types'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

import StudioPage from '../StudioPage'

type Design = Partial<Pick<DesignState, 'waterInlet' | 'ventFan' | 'waterHeater'>>
type ServerRoom = { id: string; updated_at: string; state: { name: string; designState?: Design } } & Record<string, unknown>
let room: ServerRoom
/** Every PATCH the server took or refused. */
let patches: { status: number; design: Design }[]
/** How long each save takes to reach the server, in order; the last one repeats. */
let takes: number[]
/** How long the server's answer to a save it took needs to come back. */
let back: number
/** The next saves that fail, in order: the server answers 500, or the connection is lost. */
let fails: (500 | 'lost')[]
/** How long the room takes to be read, and the other one. */
let reads: number
/** The room cannot be read. */
let unread: boolean
let readsB: number
/** What was sent to the other room. */
let toB: object[]
/** The requests that outlive the page (keepalive). */
let kept: Design[]
let clock: number
const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms) })
const answer = async (url: string, init: RequestInit = {}): Promise<Response> => {
  const path = new URL(url, 'http://x').pathname.replace(/^.*\/api\/v1/, '')
  if (path === '/auth/logout') return json(204, null)
  if (path === '/rooms/B' && init.method === 'PATCH') toB.push(JSON.parse(String(init.body)))
  if (path === '/rooms/B') await wait(readsB)
  if (path === '/rooms/B') return json(200, { ...room, id: 'B', name: 'Zal', state: { name: 'Zal' }, updated_at: '2027-01-01T08:00:00.000Z' })
  if (path !== '/rooms/A') return json(200, [])
  if (init.method !== 'PATCH') { const read = room; await wait(reads); if (unread) throw new TypeError('Failed to fetch'); return json(200, read) }
  const body = JSON.parse(String(init.body)) as { expected_updated_at: string; state: ServerRoom['state'] }
  if (init.keepalive) kept.push(body.state.designState ?? {})
  await wait(takes.length > 1 ? takes.shift()! : takes[0])
  const fault = fails.shift()
  if (fault === 'lost') throw new TypeError('Failed to fetch')
  if (fault) return json(500, {})
  const status = body.expected_updated_at === room.updated_at ? 200 : 409
  patches.push({ status, design: body.state.designState ?? {} })
  if (status === 200) room = { ...room, state: body.state, updated_at: new Date(Math.max((clock += 1000), Date.now())).toISOString() }
  if (status === 409) return json(409, { detail: 'changed' })
  const said = room
  await wait(back)
  return json(200, said)
}

const Home = () => {
  const { signOut } = useSignOut()
  return <button onClick={() => void signOut()}>Chiqish</button>
}
/** The 3D page. It asks for a save by itself too, with nothing edited: the room's place in the plan
 *  (useLayoutPosBackfill). */
let saveAsked: () => Promise<void>
const Scene = () => {
  saveAsked = useOutletContext<{ onSave: () => Promise<void> }>().onSave
  return <p>scene</p>
}
let router: ReturnType<typeof createMemoryRouter>
let queryClient: QueryClient
let app: JSX.Element
/** The other device saves the room. */
const elsewhere = (design: Design) => {
  room = { ...room, state: { ...room.state, designState: { ...room.state.designState, ...design } }, updated_at: new Date(Math.max((clock += 1000), Date.now())).toISOString() }
}
/** In short steps: React shows a room opened, and its effects run, only as each one ends. */
const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}
const paint = (design: Design) => act(() => useRoomStore.getState().setDesignState(design))
const go = (to: string) => act(() => router.navigate(to))
const design = () => useRoomStore.getState().designState
const signedOut = () => useAuthStore.getState().user === null

/** Two edits, the second one during the save of the first, and out of the studio. */
const leaveDuringSave = async () => {
  paint({ waterInlet: true })
  await tick(AUTOSAVE_DELAY_MS + 100)
  paint({ ventFan: false })
  await tick(100)
  expect(patches).toEqual([])
  await act(() => router.navigate('/projects'))
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  clock = Date.parse('2027-01-01T09:00:00Z')
  room = {
    id: 'A', apartment_id: 'apt', name: 'Oshxona', room_type: 'oshxona', updated_at: new Date(clock).toISOString(),
    state: { name: 'Oshxona' }, length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5,
  }
  patches = []
  takes = [1600]
  back = 0
  fails = []
  reads = 0
  unread = false
  readsB = 0
  toB = []
  kept = []
  lastRoomEditAt.current = 0
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
  router = createMemoryRouter([
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <Scene /> }] },
    { path: '/projects', element: <Home /> },
    { path: '/login', element: <p>kirish</p> },
  ], { initialEntries: ['/studio/A'] })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  app = (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  render(app)
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  await screen.findByText('scene')
})
afterEach(async () => { cleanup(); await tick(60_000); vi.unstubAllGlobals(); vi.useRealTimers() })

it('flushes a change even before the draft timer when history goes straight to another room', async () => {
  paint({ waterInlet: true })
  await go('/studio/B')
  await tick(100)
  expect(readRoomDraft('u1', 'A')?.payload.state?.designState).toMatchObject({ waterInlet: true })
  expect(readRoomDraft('u1', 'B')).toBeNull()
  await tick(3500)
  expect(room.state.designState).toMatchObject({ waterInlet: true })
  expect(readRoomDraft('u1', 'A')).toBeNull()
})

describe('the studio is left while a save is out, with another edit behind it', () => {
  it('that edit is sent right after it, over the version it made', async () => {
    await leaveDuringSave()
    await tick(3400)
    expect(patches).toMatchObject([
      { status: 200, design: { waterInlet: true } },
      { status: 200, design: { waterInlet: true, ventFan: false } },
    ])
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(useRoomStore.getState().isDirty).toBe(false)
  })

  it('a sign-out waits for both, and takes nothing with it', async () => {
    await leaveDuringSave()
    fireEvent.click(screen.getByText('Chiqish'))
    await tick(2000)
    expect(signedOut()).toBe(false)
    await tick(2000)
    expect(signedOut()).toBe(true)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
  })

  it('the first one fails: the edit is sent all the same', async () => {
    const real = vi.mocked(fetch).getMockImplementation()!
    let first = true
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method !== 'PATCH' || !first) return real(url, init)
      first = false
      await new Promise((r) => { setTimeout(r, 1600) })
      throw new TypeError('Failed to fetch')
    })
    await leaveDuringSave()
    await tick(3400)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
  })

  it('the first one is refused, the room was changed elsewhere: nothing is sent over that', async () => {
    await leaveDuringSave()
    room = { ...room, state: { name: 'Boshqa qurilmadan' }, updated_at: new Date((clock += 1000)).toISOString() }
    await tick(60_000)
    expect(patches).toMatchObject([{ status: 409 }])
    expect(room.state.name).toBe('Boshqa qurilmadan')
    expect(readRoomDraft('u1', 'A')).toMatchObject({ conflict: true, payload: { state: { designState: { ventFan: false } } } })
  })

  it('another room was opened meanwhile: its edits are not sent as this one\'s, the draft keeps them', async () => {
    await leaveDuringSave()
    act(() => useRoomStore.setState({ roomId: 'B' }))
    await tick(60_000)
    expect(patches).toHaveLength(1)
    expect(readRoomDraft('u1', 'A')).toMatchObject({ payload: { state: { designState: { ventFan: false } } } })
  })

  it.each([
    ['during the first save', 200, 100, 0],
    ['during the second one', 1700, 100, 0],
    // Its own save is refused: the page left had that edit in its second save.
    ['during the first save, and its own save is the later one', 200, 4100, 0],
    ['during the first save, and its own is refused before the other is answered', 200, 4100, 3000],
  ])('opened again and edited %s: every edit is saved, and nothing is asked', async (_, after, own, late) => {
    takes = [1600, 4000, own]
    back = late
    await leaveDuringSave()
    await act(() => router.navigate('/studio/A'))
    await tick(after)
    paint({ waterHeater: true })
    await tick(30_000)
    const all = { waterInlet: true, ventFan: false, waterHeater: true }
    expect(room.state.designState).toMatchObject(all)
    expect(useRoomStore.getState()).toMatchObject({ isDirty: false, designState: all })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(screen.queryByText(/^Saqlanmoqda/)).toBeNull()
  })

  it('opened again and edited: the draft is of that edit, also once the page left has saved', async () => {
    await leaveDuringSave()
    await go('/studio/A')
    await tick(500)
    const at = Date.now()
    paint({ waterHeater: true })
    await tick(1500)
    expect(patches).toHaveLength(1)
    expect(readRoomDraft('u1', 'A')).toMatchObject({ editedAt: at, payload: { state: { designState: { waterHeater: true } } } })
  })

  it('with nothing behind it, nothing more is sent', async () => {
    paint({ waterInlet: true })
    await tick(AUTOSAVE_DELAY_MS + 100)
    await act(() => router.navigate('/projects'))
    await tick(60_000)
    expect(patches).toHaveLength(1)
  })
})

it('a save asked for with nothing edited is sent', async () => {
  takes = [100]
  await act(async () => { void saveAsked() })
  await tick(1000)
  expect(patches.map((p) => p.status)).toEqual([200])
  expect(screen.getByText(/Saqlandi/)).toBeInTheDocument()
})

// The check of PR #705 (studio-705-1, -2, -3). A opened again after another room starts from the copy in
// memory, without the edits of the page left; the save sent after leaving reads the store.
it('the answer to an earlier save, coming after a later one, does not bring the older copy back', async () => {
  takes = [100]
  await act(async () => { void saveAsked() })
  await tick(1000)
  back = 9000
  await act(async () => { void saveAsked() })
  await tick(500)
  back = 0
  await go('/projects')
  await go('/studio/A')
  await tick(100)
  await paint({ waterInlet: true })
  await tick(4000)
  expect(room.state.designState).toMatchObject({ waterInlet: true })
  await tick(8000)
  expect(design()).toMatchObject({ waterInlet: true })
  await paint({ ventFan: false })
  await tick(5000)
  expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
  expect(screen.queryByRole('dialog')).toBeNull()
})

describe('the room is opened again, after another one, while the first save is still out', () => {
  const both = { payload: { state: { designState: { waterInlet: true, ventFan: false } } } }
  const throughB = async (meanwhile = () => {}) => {
    await leaveDuringSave()
    await go('/studio/B')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
    meanwhile()
    await go('/studio/A')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    await tick(100)
  }

  it.each([
    ['the save lands', 7000, 0],
    ['the server has it long before its answer comes', 3000, 4000],
  ])('%s: the old copy is not sent over it, and both edits are offered', async (_, to, from) => {
    takes = [to, 100]
    back = from
    await throughB()
    expect(design().waterInlet).toBeFalsy()
    await tick(60_000)
    expect(patches).toMatchObject([{ status: 200, design: { waterInlet: true } }])
    expect(room.state.designState).toMatchObject({ waterInlet: true })
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
    // The page opened again shows what the server has by now.
    expect(design()).toMatchObject({ waterInlet: true })
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    expect(patches.map((p) => p.status)).toEqual([200, 200])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('the save is lost: nothing is sent, and both edits are offered', async () => {
    const real = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method !== 'PATCH') return real(url, init)
      await wait(6000)
      throw new TypeError('Failed to fetch')
    })
    await throughB()
    await tick(60_000)
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1)
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
  })

  it('the edits are restored before the save ends: both are saved, and nothing is asked', async () => {
    takes = [7000, 100]
    await throughB()
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(30_000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('a new edit on the old copy, sent after the first save: that one is not replaced without a question', async () => {
    takes = [7000, 100]
    await throughB()
    fireEvent.click(screen.getByText('Serverdagi nusxani qoldirish'))
    await tick(5000)
    paint({ waterHeater: true })
    await tick(30_000)
    expect(room.state.designState).toEqual(patches[0].design)
    expect(patches[0].design).toMatchObject({ waterInlet: true })
    expect(design()).toMatchObject({ waterHeater: true })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(readRoomDraft('u1', 'A')).toMatchObject({ conflict: true, payload: { state: { designState: { waterHeater: true } } } })
  })

  it('a new edit on the old copy, sent before the first save: it stays, and nothing goes over it', async () => {
    takes = [7000, 100]
    await throughB()
    fireEvent.click(screen.getByText('Serverdagi nusxani qoldirish'))
    paint({ waterHeater: true })
    await tick(30_000)
    expect(patches.map((p) => p.status)).toEqual([200, 409])
    expect(room.state.designState).toMatchObject({ waterHeater: true })
    expect(design()).toMatchObject({ waterHeater: true })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('left again without an answer: the question is asked again on the way back', async () => {
    takes = [3000, 100]
    await throughB()
    expect(screen.getByText('Tiklash')).toBeInTheDocument()
    await go('/projects')
    await tick(5000)
    await go('/studio/A')
    await tick(100)
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
  })

  it('the save is refused, the room was changed elsewhere: both edits are still offered, whenever it is opened', async () => {
    takes = [3000]
    await throughB(() => elsewhere({ waterHeater: true }))
    await tick(20_000)
    expect(patches).toMatchObject([{ status: 409 }])
    await go('/studio/B')
    await tick(200)
    queryClient.removeQueries({ queryKey: ['room', 'A'] })
    await go('/studio/A')
    await tick(200)
    expect(design()).toMatchObject({ waterHeater: true })
    expect(screen.getByText('Tiklash')).toBeInTheDocument()
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
  })

  it('read from the server, which has the save, before its answer: what it leaves out is offered', async () => {
    takes = [300, 100]
    back = 5000
    await leaveDuringSave()
    await go('/studio/B')
    await tick(500)
    queryClient.removeQueries({ queryKey: ['room', 'A'] })
    await go('/studio/A')
    await tick(200)
    expect(design()).toMatchObject({ waterInlet: true })
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
    expect(screen.getByText('Tiklash')).toBeInTheDocument()
  })

  it('a later copy is not replaced by the answer to the save before it', async () => {
    takes = [300]
    back = 5000
    await leaveDuringSave()
    await go('/studio/B')
    await tick(500)
    elsewhere({ waterHeater: true })
    queryClient.removeQueries({ queryKey: ['room', 'A'] })
    await go('/studio/A')
    await tick(10_000)
    expect(design()).toMatchObject({ waterInlet: true, waterHeater: true })
  })

  it('by the browser\'s back and forward, the page itself staying: the old copy is not sent either', async () => {
    takes = [3000, 100]
    paint({ waterInlet: true })
    await tick(AUTOSAVE_DELAY_MS + 100)
    paint({ ventFan: false })
    await tick(500)
    await go('/studio/B')
    await tick(200)
    await go('/studio/A')
    await tick(30_000)
    expect(patches).toMatchObject([{ status: 200, design: { waterInlet: true } }])
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
    expect(screen.getByText('Tiklash')).toBeInTheDocument()
  })

  it.each([['before', 100], ['after', 10_000]])('a save asked for with nothing edited, %s the first one lands, does not take the edits offered with it', async (_, after) => {
    takes = [3000, 100]
    await throughB()
    await tick(after)
    await act(async () => { void saveAsked() })
    await tick(20_000)
    expect(patches).toMatchObject([{ status: 200, design: { waterInlet: true } }])
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
    expect(screen.queryByText(/^Saqlanmoqda/)).toBeNull()
    expect(screen.getByText('Tiklash')).toBeInTheDocument()
  })

  it.each([
    ['the edit is sent after the first save landed', 3000, 0],
    ['the edit is sent before', 6000, 0],
    ['the first answer comes late', 1000, 4000],
  ])('the first save had no edit in it: an edit made on the room opened again is no other device\'s change (%s)', async (_, to, from) => {
    takes = [to, 100]
    back = from
    await act(async () => { void saveAsked() })
    await tick(100)
    await go('/projects')
    await go('/studio/B')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
    await go('/studio/A')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    await tick(100)
    await paint({ ventFan: false })
    await tick(30_000)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(room.state.designState).toMatchObject({ ventFan: false })
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(useRoomStore.getState().isDirty).toBe(false)
  })

  it('an edit made in the same millisecond the first save was sent is offered too', async () => {
    takes = [3000, 100]
    await act(async () => {
      useRoomStore.getState().setDesignState({ waterInlet: true })
      void saveAsked()
      useRoomStore.getState().setDesignState({ ventFan: false })
    })
    await tick(500)
    await go('/projects')
    await go('/studio/B')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
    await tick(10_000)
    expect(patches).toMatchObject([{ status: 200, design: { waterInlet: true } }])
    expect(readRoomDraft('u1', 'A')).toMatchObject(both)
  })

  it('the edit is offered only until its save lands', async () => {
    takes = [5000]
    await paint({ waterInlet: true })
    await tick(AUTOSAVE_DELAY_MS + 50)
    await go('/projects')
    await go('/studio/B')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
    await go('/studio/A')
    await tick(500)
    expect(screen.getByText('Tiklash')).toBeInTheDocument()
    await tick(10_000)
    expect(design()).toMatchObject({ waterInlet: true })
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('another room opened during the second save: its answer is known to its own room', async () => {
    takes = [1600, 2500]
    await leaveDuringSave()
    await tick(2000)
    expect(patches).toHaveLength(1)
    await go('/studio/B')
    await tick(10_000)
    expect(patches).toHaveLength(2)
    expect(readRoomDraft('u1', 'A')).toBeNull()
    await go('/studio/A')
    await tick(100)
    expect(design()).toMatchObject({ waterInlet: true, ventFan: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('another room opened during the first save: the edit behind it goes on from that save', async () => {
    await leaveDuringSave()
    await go('/studio/B')
    await tick(10_000)
    await go('/studio/A')
    await tick(100)
    expect(design()).toMatchObject({ waterInlet: true })
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(patches.map((p) => p.status)).toEqual([200, 200])
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the tab is closed, or hidden, on a room opened again', () => {
  it('the edit goes at once, not after the save of the page left', async () => {
    takes = [6000, 100]
    await leaveDuringSave()
    await go('/studio/A')
    paint({ waterHeater: true })
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(kept).toMatchObject([{ waterInlet: true, ventFan: false, waterHeater: true }])
    // It was only hidden: nothing is asked about the person's own edits, and all of them are saved.
    await tick(30_000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false, waterHeater: true })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })
})

// The second check of PR #705 (studio-705b-1, -2): the answer to "changed on another device" reads the room first,
// and the studio is left, and opened again, before that has come.
describe('the question is answered, and the studio left before the other copy has come', () => {
  const MINE = 'Mening nusxamni saqlash (ustiga yozish)'
  const THEIRS = 'Boshqa qurilmadagi nusxani ochish'
  const answered = async (label: string) => {
    takes = [100]
    await paint({ waterInlet: true })
    await tick(4000)
    elsewhere({ waterHeater: { kind: 'x' } } as never)
    await paint({ ventFan: false })
    await tick(4000)
    reads = 2000
    fireEvent.click(screen.getByText(label))
    await tick(100)
    await go('/projects')
    await act(async () => { fireEvent.click(screen.getByText('Saqlamasdan chiqish')) })
    await tick(200)
    expect(router.state.location.pathname).toBe('/projects')
  }

  it('the copy to keep is saved all the same', async () => {
    await answered(MINE)
    await go('/studio/A')
    await tick(8000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('and the edits of the page opened again are', async () => {
    await answered(MINE)
    await go('/studio/A')
    await tick(3000)
    await paint({ waterInlet: false })
    await tick(5000)
    expect(room.state.designState).toMatchObject({ waterInlet: false, ventFan: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('their copy does not come over the page opened again: its next edit asks anew, and is saved once answered', async () => {
    await answered(THEIRS)
    await go('/studio/A')
    await tick(3000)
    await paint({ waterInlet: false })
    await tick(5000)
    expect(screen.getByTestId('room-conflict')).toBeInTheDocument()
    fireEvent.click(screen.getByText(MINE))
    await tick(5000)
    expect(room.state.designState).toMatchObject({ waterInlet: false, ventFan: false })
  })

  it.each([MINE, THEIRS])('opened again by way of another room: the edit refused stays offered (%s)', async (label) => {
    await answered(label)
    await go('/studio/B')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
    await go('/studio/A')
    await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    await tick(8000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, waterHeater: { kind: 'x' } })
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(readRoomDraft('u1', 'A')).toMatchObject({ payload: { state: { designState: { ventFan: false } } } })
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    fireEvent.click(screen.getByText(MINE)) // the other device's copy is there still
    await tick(5000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    await paint({ waterInlet: false })
    await tick(5000)
    expect(room.state.designState).toMatchObject({ waterInlet: false, ventFan: false })
  })
})

it('the page on screen goes on saving, whoever marked the copy in the store as another', async () => {
  takes = [100]
  roomCopyStamp('A').current = room.updated_at
  await paint({ waterInlet: true })
  await tick(4000)
  expect(room.state.designState).toMatchObject({ waterInlet: true })
  await paint({ ventFan: false })
  await tick(4000)
  expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
  expect(patches.map((p) => p.status)).toEqual([200, 200])
})

it('also when it is left right after the edit', async () => {
  takes = [100]
  roomCopyStamp('A').current = room.updated_at
  await paint({ waterInlet: true })
  await tick(100)
  await go('/projects')
  await tick(2000)
  expect(room.state.designState).toMatchObject({ waterInlet: true })
  expect(readRoomDraft('u1', 'A')).toBeNull()
})

it.each([
  ['Mening nusxamni saqlash (ustiga yozish)', true],
  ['Boshqa qurilmadagi nusxani ochish', false],
])('and its question is answered: %s', async (label, mine) => {
  takes = [100]
  elsewhere({ ventFan: false })
  await paint({ waterInlet: true })
  await tick(4000)
  roomCopyStamp('A').current = room.updated_at
  fireEvent.click(screen.getByText(label))
  await tick(4000)
  expect(screen.queryByTestId('room-conflict')).toBeNull()
  expect(useRoomStore.getState().isDirty).toBe(false)
  expect(design().waterInlet === true).toBe(mine)
  expect((room.state.designState as Design).waterInlet === true).toBe(mine)
})

it('a page that React mounted twice (StrictMode) is no page that was left', async () => {
  cleanup()
  render(<StrictMode>{app}</StrictMode>)
  await screen.findByText('scene')
  takes = [100]
  roomCopyStamp('A').current = room.updated_at
  await paint({ waterInlet: true })
  await tick(4000)
  expect(room.state.designState).toMatchObject({ waterInlet: true })
})

// Found by leaveAndReturn.random.test.tsx. The room's picture, or its type, was written since: the save goes again over that.
it('a save sent again after the room was left and opened again: the copy opened then is not taken for it', async () => {
  takes = [1600, 100]
  await paint({ waterInlet: true })
  await tick(AUTOSAVE_DELAY_MS + 100)
  room = { ...room, updated_at: new Date(Date.now()).toISOString() }
  await go('/studio/B')
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
  await go('/studio/A')
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  expect(design().waterInlet).toBeUndefined()
  await tick(3000)
  expect(patches.map((p) => p.status)).toEqual([409, 200])
  expect(design().waterInlet).toBe(true)
  await paint({ ventFan: false })
  await tick(4000)
  expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
})

it('edits put back while their first save is on its way: its answer is theirs too, and nothing is asked', async () => {
  takes = [600, 100]
  back = 3500
  await paint({ waterInlet: true })
  await tick(AUTOSAVE_DELAY_MS + 100)
  await go('/studio/B')
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
  await go('/studio/A')
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  fireEvent.click(screen.getByText('Tiklash'))
  await tick(12_000)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(room.state.designState).toMatchObject({ waterInlet: true })
  expect(useRoomStore.getState().isDirty).toBe(false)
})

// studio-705b-3
describe('an edit is undone while the save before it is on its way', () => {
  const undone = async () => {
    takes = [0]
    back = 900
    await paint({ waterInlet: true })
    await tick(AUTOSAVE_DELAY_MS + 50)
    const { designState } = useRoomStore.getState()
    await paint({ ventFan: false })
    await tick(500)
    expect(readRoomDraft('u1', 'A')).toMatchObject({ payload: { state: { designState: { ventFan: false } } } })
    act(() => useRoomStore.setState({ designState })) // as the undo button does: the very same values again
  }

  it('nothing of it is offered later', async () => {
    await undone()
    await tick(3000)
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('an edit kept since by another tab stays', async () => {
    await undone()
    writeRoomDraft('u1', 'A', room.updated_at, { state: { name: 'Oshxona' } }, { editedAt: Date.now() + 100 })
    await tick(3000)
    expect(readRoomDraft('u1', 'A')).not.toBeNull()
  })
})

// The recheck of PR #705 (studio-705c-1): both buttons saved past the autosave, which then took the edit for sent.
describe('a save begun by a button, and an edit made while it is out', () => {
  const MINE = 'Mening nusxamni saqlash (ustiga yozish)'
  /** An edit not saved, with the button on screen. */
  const button = async (label: string) => {
    takes = [100]
    if (label === MINE) elsewhere({ waterHeater: { kind: 'x' } } as never)
    else fails = [500]
    paint({ waterInlet: true })
    await tick(4000)
    return screen.getByText(label)
  }

  describe.each(['Qayta urinish', MINE])('%s', (label) => {
    it.each([[2600, 400], [3900, 1200], [5200, 1900]])('is sent after it (a save of %i ms, the edit %i ms into it)', async (long, into) => {
      const press = await button(label)
      takes = [long, 100]
      fireEvent.click(press)
      await tick(into)
      paint({ ventFan: false })
      await tick(20_000)
      expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
      expect(useRoomStore.getState().isDirty).toBe(false)
      expect(screen.queryByText('Saqlanmoqda...')).toBeNull()
      expect(readRoomDraft('u1', 'A')).toBeNull()
    })

    it('also when the studio is left meanwhile', async () => {
      const press = await button(label)
      takes = [2600, 100]
      fireEvent.click(press)
      await tick(400)
      paint({ ventFan: false })
      await tick(100)
      await go('/projects')
      await tick(8000)
      expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
      expect(readRoomDraft('u1', 'A')).toBeNull()
    })

    it('with no edit it is one save', async () => {
      const press = await button(label)
      const before = patches.length
      fireEvent.click(press)
      await tick(20_000)
      expect(patches.slice(before)).toMatchObject([{ status: 200, design: { waterInlet: true } }])
    })
  })

  it('it fails too: it is tried again by itself', async () => {
    const press = await button('Qayta urinish')
    fails = [500]
    fireEvent.click(press)
    await tick(1000)
    expect(screen.getByText('Qayta urinish')).toBeInTheDocument()
    await tick(31_000)
    expect(room.state.designState).toMatchObject({ waterInlet: true })
  })
})

// studio-705c-4: the save of the page left was lost with that page, and the edit stood on the new one unsaved, without a word.
describe('the save sent on leaving fails, and the room is opened again straight away', () => {
  const leftAndBack = async (takesMs: number, away: number) => {
    takes = [takesMs, 100]
    paint({ waterInlet: true })
    await tick(300)
    await go('/projects')
    await tick(away)
    await go('/studio/A')
    await tick(takesMs + 6000)
    expect(design()).toMatchObject({ waterInlet: true })
  }

  it.each([
    [500, 20, 60], [500, 20, 900], [500, 3000, 60], [500, 6500, 900],
    ['lost', 20, 60], ['lost', 20, 900], ['lost', 3000, 60], ['lost', 6500, 900],
  ] as const)('%s, in %i ms, opened again after %i ms: the page opened sends it', async (fault, takesMs, away) => {
    fails = [fault]
    await leftAndBack(takesMs, away)
    expect(room.state.designState).toMatchObject({ waterInlet: true })
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(patches.length).toBe(1)
  })

  it.each([[20, 60], [20, 900], [3000, 60], [6500, 900]])('refused, in %i ms, opened again after %i ms: the page opened asks', async (takesMs, away) => {
    elsewhere({ ventFan: false })
    await leftAndBack(takesMs, away)
    expect(screen.getByTestId('room-conflict')).toBeInTheDocument()
    expect(room.state.designState).toEqual({ ventFan: false })
  })

  it.each([[20, 60], [3000, 60], [6500, 900]])('taken, in %i ms, opened again after %i ms: nothing is sent twice', async (takesMs, away) => {
    await leftAndBack(takesMs, away)
    expect(patches).toMatchObject([{ status: 200, design: { waterInlet: true } }])
    expect(useRoomStore.getState().isDirty).toBe(false)
  })
})

it('edits of one room offered, and back to another: the offer waits in its own room', async () => {
  await go('/studio/B')
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
  await tick(200)
  writeRoomDraft('u1', 'A', room.updated_at, { state: { name: 'Oshxona', designState: { ventFan: false } } }, { editedAt: Date.now() })
  await go('/studio/A')
  await tick(200)
  expect(screen.getByTestId('room-draft-offer')).toBeInTheDocument()
  await go(-1 as never)
  await tick(500)
  expect(useRoomStore.getState().roomId).toBe('B')
  expect(screen.queryByTestId('room-draft-offer')).toBeNull()
  await go(1 as never)
  await tick(500)
  expect(screen.getByTestId('room-draft-offer')).toBeInTheDocument()
  expect(readRoomDraft('u1', 'A')).not.toBeNull()
})

// The check of PR #709 (studio-709-1, -3, -4, -5): the page opened waits for the page left, and only for its own room.
const leave = async (to: string) => {
  await go(to)
  const anyway = screen.queryByText('Saqlamasdan chiqish')
  if (anyway) await act(async () => { fireEvent.click(anyway) })
}

describe('a room is left with an edit not saved, and another one is opened', () => {
  it.each([
    ['its save failed', 100, 500], ['its save failed', 3000, 500],
    ['it was changed elsewhere', 100, 0], ['it was changed elsewhere', 3000, 0],
  ] as const)('%s, the other one read in %i ms: nothing is saved there, where nothing was edited', async (_, read, fault) => {
    takes = [100]
    if (fault) fails = [fault, fault]
    else elsewhere({ waterHeater: true })
    paint({ waterInlet: true })
    await tick(4000)
    await leave('/projects')
    await tick(5000)
    readsB = read
    await go('/studio/B')
    await tick(45_000)
    expect(useRoomStore.getState()).toMatchObject({ roomId: 'B', isDirty: false })
    expect(toB).toEqual([])
    expect(readRoomDraft('u1', 'A')).toMatchObject({ payload: { state: { designState: { waterInlet: true } } } })
  })

  it.each(['its save failed', 'it was changed elsewhere'])('%s, and back before the other one has loaded: the edit is sent, or asked about', async (why) => {
    takes = [100]
    if (why === 'its save failed') fails = [500, 500]
    else elsewhere({ waterHeater: true })
    paint({ waterInlet: true })
    await tick(4000)
    await leave('/projects')
    await tick(5000)
    readsB = 3000
    await go('/studio/B')
    await tick(500)
    await leave('/studio/A')
    await tick(8000)
    if (why !== 'its save failed') fireEvent.click(screen.getByText('Mening nusxamni saqlash (ustiga yozish)'))
    await tick(3000)
    expect(room.state.designState).toMatchObject({ waterInlet: true })
    expect(useRoomStore.getState()).toMatchObject({ roomId: 'A', isDirty: false })
    expect(toB).toEqual([])
  })

  it('the other one has edits kept on the device too, and the server\'s copy is chosen: nothing is saved there', async () => {
    takes = [100]
    fails = [500, 500]
    writeRoomDraft('u1', 'B', null, { name: 'Zal', state: { name: 'Zal', designState: { waterHeater: true } } }, { editedAt: Date.now() + 60_000 })
    paint({ waterInlet: true })
    await tick(4000)
    await leave('/projects')
    await tick(5000)
    readsB = 3000
    await go('/studio/B')
    await tick(4000)
    fireEvent.click(screen.getByText('Serverdagi nusxani qoldirish'))
    await tick(45_000)
    expect(toB).toEqual([])
  })

  it.each([[1000, 0], [7500, 3000]])('opened again during its save, and %i ms later the other one (read in %i ms) by the browser\'s back: nothing is saved there either', async (after, read) => {
    takes = [9000, 100]
    fails = [500]
    paint({ waterInlet: true })
    await tick(300)
    await go('/projects')
    await go('/studio/A')
    await tick(after)
    readsB = read
    await leave('/studio/B')
    await tick(45_000)
    expect(useRoomStore.getState()).toMatchObject({ roomId: 'B', isDirty: false })
    expect(toB).toEqual([])
  })
})

it.each([[500, 9000], [500, 4000], [3000, 9000], [3000, 100]])('two saves of the page left, the first one fails, the second is taken in %i ms and answered %i ms later: the page opened sends nothing', async (to, answered) => {
  takes = [1600, to, 100]
  back = answered
  fails = [500]
  await leaveDuringSave()
  await tick(100)
  await go('/studio/A')
  await tick(40_000)
  expect(patches).toEqual([{ status: 200, design: expect.objectContaining({ waterInlet: true, ventFan: false }) }])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(useRoomStore.getState().isDirty).toBe(false)
  expect(readRoomDraft('u1', 'A')).toBeNull()
})

describe('"Mening nusxamni saqlash", and the studio is left while the other copy is being read', () => {
  const MINE = 'Mening nusxamni saqlash (ustiga yozish)'
  const chosen = async (read: number) => {
    takes = [100]
    paint({ waterInlet: true })
    await tick(4000)
    elsewhere({ waterHeater: true })
    paint({ ventFan: false })
    await tick(4000)
    reads = read
    await act(async () => { fireEvent.click(screen.getByText(MINE)) })
    await tick(100)
  }
  it.each([700, 4500])('read in %i ms, and opened again at once: it is saved, and nothing is asked again', async (read) => {
    await chosen(read)
    await leave('/projects')
    await go('/studio/A')
    await tick(20_000)
    expect(patches.map((p) => p.status)).toEqual([200, 409, 200])
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useRoomStore.getState().isDirty).toBe(false)
  })

  it('the copy cannot be read: the edits stay, and the person is asked again', async () => {
    await chosen(4500)
    unread = true
    await leave('/projects')
    await go('/studio/A')
    await tick(4000)
    expect(screen.queryByRole('dialog')).toBeNull()
    await tick(600)
    reads = 0
    unread = false
    await tick(4000)
    expect(patches.map((p) => p.status)).toEqual([200, 409, 409])
    await act(async () => { fireEvent.click(screen.getByText(MINE)) })
    await tick(6000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('straight to another room that is still loading: it is saved, and nothing is saved there', async () => {
    await chosen(700)
    readsB = 2600
    await leave('/studio/B')
    await tick(40_000)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
    expect(toB).toEqual([])
  })
})
