/**
 * The room's type picked in the studio, and the guard of the save after it (finding 710-3, 2027-01-01).
 *
 * The pick went to the server without a version, and its answer moved the page's stamp to a version the
 * page had never read: the next save then passed the guard and wrote over what another device had saved.
 * The fake server checks the version as backend/app/routers/rooms.py does: only when one is sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PhoneMenuRows } from '@/components/studio/PhoneMenuRows'
import i18n from '@/i18n'
import { AUTOSAVE_DELAY_MS } from '@/lib/autosave'
import { lastRoomEditAt } from '@/lib/roomDraft'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'

const showToast = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => async () => true }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: showToast }), showToast }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

import IsometricPage from '../IsometricPage'
import StudioPage from '../StudioPage'

type ServerRoom = {
  id: string; name: string; room_type: string | null; updated_at: string
  state: { name: string; furniture: { id: string }[]; designState?: Record<string, unknown> }
} & Record<string, unknown>
let room: ServerRoom
/** Every PATCH, in the order the server took it: what it was of, and the answer. */
let patches: { type?: string | null; design: boolean; status: number }[]
/** How long each PATCH takes to reach the server, in order; the last one repeats. */
let takes: number[]
/** How long the answer to a PATCH the server took needs to come back, in order; the last one repeats. */
let back: number[]
/** How long a read of the room takes to come back, in order; the last one repeats. */
let reads: number[]
let queryClient: QueryClient
let clock: number
/** The device's time. Each test begins after the one before it: the undo history counts the time between two edits. */
let day = Date.parse('2027-01-02T09:00:00Z')

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms) })
const next = (times: number[]) => (times.length > 1 ? times.shift()! : times[0])
const WRITTEN = ['name', 'room_type', 'ceiling_h', 'geometry', 'surfaces', 'state']
/** The server's row after a write of `data`; with nothing new in it, the row stays as it was. */
const write = (data: Record<string, unknown>) => {
  const known = Object.fromEntries(Object.entries(data).filter(([k, v]) => WRITTEN.includes(k) && JSON.stringify(v) !== JSON.stringify(room[k])))
  if (Object.keys(known).length > 0) room = { ...room, ...known, updated_at: new Date((clock += 1000)).toISOString() }
}
const answer = async (url: string, init: RequestInit = {}): Promise<Response> => {
  const path = new URL(url, 'http://x').pathname.replace(/^.*\/api\/v1/, '')
  if (path !== '/rooms/A') return json(200, [])
  if (init.method !== 'PATCH') { const read = room; await wait(next(reads)); return json(200, read) }
  const { expected_updated_at: over, ...data } = JSON.parse(String(init.body)) as Record<string, unknown>
  await wait(next(takes))
  const status = over !== undefined && over !== room.updated_at ? 409 : 200
  patches.push({ ...('room_type' in data ? { type: data.room_type as string } : {}), design: 'state' in data, status })
  if (status === 409) return json(409, { detail: 'changed' })
  write(data)
  const said = room
  await wait(next(back))
  return json(200, said)
}

const SOFA = { furniture_id: 'sofa', x: 1000, y: 1000, rotation: 0 }
/** Another device saves the room with a piece of its own. */
const elsewhere = () => write({ state: { ...room.state, furniture: [{ ...SOFA, id: 'theirs', x: clock % 3000 }] } })
/** The card's picture, sent by this page after a save: the version moves, and nothing of the design does. */
const thumbnail = () => { room = { ...room, thumbnail_url: `/t/${clock}.jpg`, updated_at: new Date((clock += 1000)).toISOString() } }
const onServer = () => room.state.furniture.map((f) => f.id)
const onPage = () => useRoomStore.getState().furniture.map((f) => f.id)

const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}
const edit = () => act(() => useRoomStore.getState().setDesignState({ waterInlet: !useRoomStore.getState().designState.waterInlet }))
const asked = () => screen.queryByTestId('room-conflict')
const typeName = (id: string) => i18n.t(`rooms.type.${id}`)

/** The two ways to pick a type: the ⋮ menu's rows on a phone, and the select of the room's settings. */
const WAYS = {
  'the ⋮ menu': (id: string) => {
    const rows = within(screen.getByTestId('phone-menu-rows'))
    fireEvent.click(rows.getByRole('button', { name: new RegExp(`${i18n.t('rooms.type_label')}|${i18n.t('rooms.type_choose')}`) }))
    fireEvent.click(rows.getByRole('option', { name: typeName(id) }))
  },
  'the settings': (id: string) => {
    if (!screen.queryByLabelText(i18n.t('rooms.type_label'))) fireEvent.click(screen.getByRole('button', { name: /o'lcham, eshik va derazalar/i }))
    fireEvent.change(screen.getByLabelText(i18n.t('rooms.type_label')), { target: { value: id } })
  },
}
const pick = WAYS['the ⋮ menu']

const Scene = () => (
  <PhoneMenuRows roomId={useRoomStore((s) => s.roomId) ?? undefined} stages={[]} view="full" onPick={() => {}} onFull={() => {}} />
)
async function open(name: string, at = '/studio/A') {
  room = { ...room, name, state: { ...room.state, name } }
  const router = createMemoryRouter([{
    path: '/studio/:roomId', element: <StudioPage />,
    children: [{ index: true, element: <Scene /> }, { path: 'yuqori', element: <IsometricPage /> }],
  }], { initialEntries: [at] })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  await tick(500)
  expect(onPage()).toEqual(['mine'])
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: (day += 3_600_000) })
  showToast.mockClear()
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  lastRoomEditAt.current = 0
  clock = Date.parse('2027-01-01T09:00:00Z')
  room = {
    id: 'A', apartment_id: 'apt', name: 'Xona', room_type: 'mehmonxona', updated_at: new Date(clock).toISOString(),
    state: { name: 'Xona', furniture: [{ ...SOFA, id: 'mine' }] }, length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5,
  }
  patches = []
  takes = [50]
  back = [0]
  reads = [50]
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } })
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
})
afterEach(async () => { cleanup(); await tick(60_000); vi.unstubAllGlobals(); vi.useRealTimers() })

describe.each(Object.entries(WAYS))('another device saved the room, and its type is picked here, in %s', (_way, pickType) => {
  // A name the app gave follows the type, so the pick is an edit as well.
  it('the next save asks; their furniture stays, and so does the type', async () => {
    await open('Xona')
    elsewhere()
    pickType('oshxona')
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeInTheDocument()
    expect(onServer()).toEqual(['theirs'])
    expect(room.room_type).toBe('oshxona')
    expect(useRoomStore.getState().roomType).toBe('oshxona')
    expect(showToast).not.toHaveBeenCalled()
  })
})

describe('another device saved the room, and its type is picked here', () => {
  it('«their copy»: their furniture is on the page, with the type picked', async () => {
    await open('Xona')
    elsewhere()
    pick('oshxona')
    await tick(AUTOSAVE_DELAY_MS + 1000)
    fireEvent.click(screen.getByText(i18n.t('studio.page.konflikt_ularniki')))
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeNull()
    expect([onPage(), onServer()]).toEqual([['theirs'], ['theirs']])
    expect([useRoomStore.getState().roomType, room.room_type]).toEqual(['oshxona', 'oshxona'])
  })

  it('«my copy»: this page\'s furniture goes over theirs, as the person chose, with the type picked', async () => {
    await open('Xona')
    elsewhere()
    pick('oshxona')
    await tick(AUTOSAVE_DELAY_MS + 1000)
    fireEvent.click(screen.getByText(i18n.t('studio.page.konflikt_meniki')))
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeNull()
    expect(onServer()).toEqual(['mine'])
    expect([room.room_type, room.name]).toEqual(['oshxona', typeName('oshxona')])
  })

  it('with the person\'s own name nothing here is unsaved: their furniture comes, and nothing is asked', async () => {
    await open('Azizaniki')
    elsewhere()
    pick('oshxona')
    await tick(1000)
    expect([onPage(), onServer()]).toEqual([['theirs'], ['theirs']])
    edit()
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeNull()
    expect(onServer()).toEqual(['theirs'])
    expect(room).toMatchObject({ room_type: 'oshxona', name: 'Azizaniki', state: { designState: { waterInlet: useRoomStore.getState().designState.waterInlet } } })
  })

  it('an edit made right after the pick, before their copy has come, is not saved over it', async () => {
    await open('Azizaniki')
    elsewhere()
    pick('oshxona')
    edit()
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeInTheDocument()
    expect(onServer()).toEqual(['theirs'])
    expect(room.room_type).toBe('oshxona')
  })

  it('their copy was read while an edit here was not saved yet, so the page did not take it: the next save asks', async () => {
    await open('Azizaniki')
    edit()
    elsewhere()
    await act(() => queryClient.invalidateQueries({ queryKey: ['room', 'A'] })) // as on the tab's focus
    await tick(200)
    expect(onPage()).toEqual(['mine'])
    pick('oshxona')
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeInTheDocument()
    expect([onServer(), room.room_type]).toEqual([['theirs'], 'oshxona'])
  })

  it('picked twice, the second time as their copy comes: the page and the server have the last type', async () => {
    await open('Azizaniki')
    elsewhere()
    takes = [300]
    pick('oshxona')
    await tick(500)
    pick('yotoqxona')
    await tick(3 * AUTOSAVE_DELAY_MS)
    expect(asked()).toBeNull()
    expect([onPage(), onServer()]).toEqual([['theirs'], ['theirs']])
    expect([useRoomStore.getState().roomType, room.room_type]).toEqual(['yotoqxona', 'yotoqxona'])
  })

  it('it saves once more while the pick is being sent again: the type still gets there', async () => {
    await open('Xona')
    elsewhere()
    takes = [50, 1000, 50]
    pick('oshxona')
    await tick(500)
    elsewhere()
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(patches.filter((p) => 'type' in p).map((p) => p.status)).toEqual([409, 409, 409, 200])
    expect(asked()).toBeInTheDocument()
    expect([onServer(), room.room_type]).toEqual([['theirs'], 'oshxona'])
  })
})

describe('one device: a type picked is never a reason to ask', () => {
  const saved = (type: string) => {
    expect(asked()).toBeNull()
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(onServer()).toEqual(['mine'])
    expect([room.room_type, useRoomStore.getState().roomType, room.name]).toEqual([type, type, typeName(type)])
    expect(room.state.designState?.waterInlet).toBe(useRoomStore.getState().designState.waterInlet)
    expect(showToast).not.toHaveBeenCalled()
  }

  it.each(Object.entries(WAYS))('picked in %s, and the room edited after it', async (_way, pickType) => {
    await open('Xona')
    pickType('oshxona')
    await tick(AUTOSAVE_DELAY_MS + 1000)
    edit()
    await tick(AUTOSAVE_DELAY_MS + 1000)
    saved('oshxona')
    expect(patches.map((p) => p.status)).toEqual([200, 200, 200])
  })

  // 715A-1 of the check of PR #715: the first answer put its type back over the later pick.
  it('picked twice, the second time before the first is answered: the page has the last type all along, and edits after it are saved', async () => {
    await open('Azizaniki')
    takes = [300]
    back = [300]
    pick('oshxona')
    await tick(400)
    pick('yotoqxona')
    const seen = new Set<unknown>()
    const cached = new Set<unknown>() // the first answer is the server's copy all the same
    for (let i = 0; i < 40; i++) {
      await tick(100)
      seen.add(useRoomStore.getState().roomType)
      cached.add(queryClient.getQueryData<ServerRoom>(['room', 'A'])?.room_type)
    }
    expect([...seen]).toEqual(['yotoqxona'])
    expect([...cached]).toEqual(['mehmonxona', 'oshxona', 'yotoqxona'])
    expect(room.room_type).toBe('yotoqxona')
    edit()
    await tick(AUTOSAVE_DELAY_MS + 1500)
    expect([asked(), useRoomStore.getState().isDirty, room.state.designState?.waterInlet]).toEqual([null, false, useRoomStore.getState().designState.waterInlet])
  })

  it('the same, and the first is answered after the second: the last type stays', async () => {
    await open('Azizaniki')
    back = [7000, 50]
    pick('oshxona')
    await tick(500)
    pick('yotoqxona')
    await tick(10_000)
    expect([useRoomStore.getState().roomType, room.room_type, asked()]).toEqual(['yotoqxona', 'yotoqxona', null])
  })

  it.each([
    ['first', [0]],
    ['last', [1500, 0]],
  ])('picked, and the one before picked back, which gets there first and is answered %s: the page has what the server has', async (_order, answers) => {
    await open('Azizaniki')
    takes = [500, 50]
    back = [...answers]
    pick('oshxona')
    await tick(100)
    pick('mehmonxona') // what the server has already: the version does not move, and the first one is not refused
    await tick(4000)
    expect([room.room_type, useRoomStore.getState().roomType, asked()]).toEqual(['oshxona', 'oshxona', null])
  })

  it('after a save whose picture for the room\'s card moved the version; the undo history stays', async () => {
    await open('Xona')
    edit()
    await tick(AUTOSAVE_DELAY_MS + 500)
    thumbnail()
    const steps = useRoomStore.temporal.getState().pastStates.length
    expect(steps).toBeGreaterThan(0)
    pick('oshxona')
    await tick(1000)
    expect(useRoomStore.temporal.getState().pastStates.length).toBeGreaterThanOrEqual(steps)
    await tick(AUTOSAVE_DELAY_MS + 1000)
    saved('oshxona')
  })

  it.each([
    ['gets there first', [1000, 50]],
    ['gets there after it', [1000, 1500]],
  ])('picked while a save is on its way, and the pick %s', async (_order, times) => {
    await open('Xona')
    takes = [...times, 50]
    edit()
    await tick(AUTOSAVE_DELAY_MS + 100)
    pick('oshxona')
    await tick(3 * AUTOSAVE_DELAY_MS)
    saved('oshxona')
  })

  it('picked when the server has taken a save, and its answer is still on the way', async () => {
    await open('Xona')
    back = [3000, 0]
    edit()
    await tick(AUTOSAVE_DELAY_MS + 200)
    pick('oshxona')
    await tick(4 * AUTOSAVE_DELAY_MS)
    saved('oshxona')
  })

  // The version has moved by the picture, and each step of the pick is slow: the save of the name begins among them.
  it.each([300, 600, 700, 800, 900, 1100, 1500, 1900])('a save begins while the pick is being sent, every request taking %i ms', async (ms) => {
    await open('Xona')
    edit()
    await tick(AUTOSAVE_DELAY_MS + 500)
    thumbnail()
    takes = [ms]
    reads = [ms]
    pick('oshxona')
    await tick(12 * ms + 3 * AUTOSAVE_DELAY_MS)
    saved('oshxona')
  })

  it('picked twice, and both have to be sent again: the first does not land over the last', async () => {
    await open('Xona')
    edit()
    await tick(AUTOSAVE_DELAY_MS + 500)
    thumbnail()
    reads = [900, 50]
    pick('oshxona')
    pick('yotoqxona')
    await tick(3 * AUTOSAVE_DELAY_MS)
    saved('yotoqxona')
  })
})

describe('other requests of the studio that hold nothing the server keeps', () => {
  it('the design is discarded after another device saved: the save of it asks', async () => {
    await open('Xona')
    edit()
    await tick(AUTOSAVE_DELAY_MS + 1000)
    elsewhere()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.dizaynni_bekor_qilish') }))
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeInTheDocument()
    expect(onServer()).toEqual(['theirs'])
  })

  it('a wall is painted on the view from above after another device saved: the save of it asks', async () => {
    await open('Xona', '/studio/A/yuqori')
    elsewhere()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.iso.boyoq') }))
    await tick(AUTOSAVE_DELAY_MS + 1000)
    expect(asked()).toBeInTheDocument()
    expect(onServer()).toEqual(['theirs'])
  })
})
