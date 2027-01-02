/**
 * The new-room wizard saves by itself. Its room opened from the projects before such a save was answered: the
 * answer marked the copy in the store as another one, and the studio on screen sent nothing for the whole visit,
 * without a word (the second check of PR #705, studio-705b-1).
 * Another room opened before such an answer stays as it is, and the new one too: the answer went to whichever room
 * the store held by then (the recheck, studio-705c-2). And undo in the new room stops at the room as it was made
 * (studio-705c-3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MotionGlobalConfig } from 'framer-motion'
import { createMemoryRouter, RouterProvider, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { roomCopyStamp } from '@/lib/roomCopyStamp'
import { readRoomDraft } from '@/lib/roomDraft'
import { useSignOut } from '@/lib/useSignOut'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

import WizardPage from '@/pages/wizard/WizardPage'
import StudioPage from '../StudioPage'

type Body = { name?: string; expected_updated_at?: string; geometry?: { walls: { id: string; length: number; elements: { type: string }[] }[] }; state?: { designState?: object; layoutPos?: { x: number } } }
type ServerRoom = Body & { updated_at: string }
/** The room the wizard makes: A, and A2 if it makes another. */
let room: ServerRoom | null
let second: ServerRoom | null
/** A room made long ago, walls of 5.1 m. */
let other: ServerRoom
/** What was sent to it. */
let toOther: Body[]
/** How long the answer to a new room, to a save, and to the rest takes; the server has it at once. */
let back: { create: number; save: number; apartment: number; draft: number }
/** How long a save of the room takes to reach the server. */
let takes: number
/** How long the room takes to be read. */
let reads: number
let readsFail: boolean
/** The save is lost after that time: the server never gets it, or only its answer is lost. */
let lost: false | 'save' | 'answer'
/** The drafts of the wizard as the server keeps them, by id. */
let drafts: Record<string, object>
/** The server does not take what the wizard writes to its draft. */
let draftHeld: boolean
/** Never the same id twice, in no test: the wizard remembers the last one. */
let draftNo = 0
let refused: number
/** Wall A, in each save of its room that reached the server. */
let came: (number | undefined)[]
/** How many drafts of the wizard were deleted. */
let deletedDrafts: number
/** The cookies are gone: nothing is taken after that. */
let signedOut: boolean
const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms) })
const answer = async (url: string, { method = 'GET', body }: RequestInit = {}): Promise<Response> => {
  const path = new URL(url, 'http://x').pathname.replace(/^.*\/api\/v1/, '')
  if (path === '/auth/logout') { signedOut = true; return json(200, {}) }
  if (signedOut) return json(401, {})
  const sent = JSON.parse(String(body ?? '{}')) as Body
  if (path.startsWith('/draft-rooms')) {
    if (method === 'POST') {
      const id = `d${++draftNo}`
      drafts[id] = {}
      return json(201, { id, state: {} })
    }
    const id = path.split('/')[2]
    const kept = drafts[id]
    if (method === 'GET' || method === 'DELETE') await wait(back.draft)
    if (!drafts[id]) return json(404, {})
    if (method === 'GET') return json(200, { id, state: kept })
    if (method === 'DELETE') { deletedDrafts++; delete drafts[id]; return json(204, null) }
    if (draftHeld) return new Promise(() => {})
    drafts[id] = sent.state!
    return json(200, { id, state: sent.state })
  }
  if (method === 'POST' && path === '/apartments') { await wait(back.apartment); return json(201, { id: 'apt' }) }
  if (method === 'POST' && path === '/apartments/apt/rooms') {
    const made = { id: room ? 'A2' : 'A', apartment_id: 'apt', name: 'Xona', room_type: 'oshxona', state: {}, ...sent, updated_at: new Date().toISOString() } as ServerRoom
    if (room) second = made
    else room = made
    await wait(back.create)
    return json(201, made)
  }
  if (path === '/rooms/B' && method === 'PATCH') {
    toOther.push(sent)
    other = { ...other, ...sent, updated_at: new Date(Math.max(Date.parse(other.updated_at) + 1, Date.now())).toISOString() }
  }
  if (path === '/rooms/B') return json(200, other)
  if (path === '/rooms/A2' && method === 'PATCH') second = { ...second!, ...sent }
  if (path === '/rooms/A2') return json(200, second)
  if (path !== '/rooms/A') return json(200, [])
  if (!room) return json(404, {})
  if (method !== 'PATCH') { const read = room; await wait(reads); return readsFail ? json(500, {}) : json(200, read) }
  const { expected_updated_at: over, ...change } = sent
  // Whole millimetres, as the server keeps the walls of a drawn room (sync_wall_lengths_to_vertices).
  change.geometry?.walls.forEach((w) => { w.length = Math.round(w.length * 1000) / 1000 })
  const fate = lost
  await wait(takes)
  if (fate === 'save') { await wait(back.save); throw new TypeError('Failed to fetch') }
  came.push(change.geometry?.walls[0].length)
  if (over && over !== room.updated_at) { refused++; return json(409, { detail: 'changed' }) }
  room = { ...room, ...change, updated_at: new Date(Math.max(Date.parse(room.updated_at) + 1, Date.now())).toISOString() }
  const said = room
  await wait(back.save)
  if (fate === 'answer') throw new TypeError('Failed to fetch')
  return json(200, said)
}
const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}
let router: ReturnType<typeof createMemoryRouter>
/** A save the app asks for by itself (the 3D page, the room list). */
let saveAsked = async () => {}
const Scene = () => {
  saveAsked = useOutletContext<{ onSave: () => Promise<void> }>().onSave
  return <p>scene</p>
}
const Projects = () => { const { signOut } = useSignOut(); return <button onClick={() => void signOut()}>Chiqish</button> }
const go = async (to: string | number) => { await act(() => router.navigate(to as string)); await tick(100) }
const wallsOf = (r: ServerRoom | null) => r?.geometry?.walls.map((w) => w.length)

MotionGlobalConfig.skipAnimations = true // else the wizard's last step waits for the one before it to slide away

let clock = Date.now() // goes on from test to test: the undo history counts the time since its last entry
beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: clock })
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  room = null
  second = null
  toOther = []
  other = {
    id: 'B', apartment_id: 'apt', name: 'Zal', room_type: 'mehmonxona', updated_at: new Date(Date.now() - 86_400_000).toISOString(),
    geometry: { walls: ['A', 'B', 'C', 'D'].map((id) => ({ id, length: 5.1, elements: [] })) }, state: { name: 'Zal', designState: { ventFan: true } },
  } as ServerRoom
  drafts = {}
  draftHeld = false
  lost = false
  refused = 0
  came = []
  takes = 0
  reads = 0
  readsFail = false
  deletedDrafts = 0
  signedOut = false
  back = { create: 50, save: 50, apartment: 50, draft: 0 }
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
  router = createMemoryRouter([
    { path: '/wizard', element: <WizardPage /> },
    { path: '/projects', element: <Projects /> },
    { path: '/login', element: <p>kirish</p> },
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <Scene /> }, { path: 'ichkarida', element: <Scene /> }] },
  ], { initialEntries: ['/wizard?apartmentId=apt'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await tick(1000)
  fireEvent.click(screen.getByText('Keyingi')) // the walls: the room is made 1.5 s later
})
afterEach(async () => { cleanup(); await tick(60_000); clock = Date.now(); vi.unstubAllGlobals(); vi.useRealTimers() })

const openFromProjects = async () => {
  await go('/projects')
  await go('/studio/A')
  await screen.findByText('scene')
}
const edit = async () => {
  act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
  await tick(9000)
  expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  expect(useRoomStore.getState().isDirty).toBe(false)
  expect(screen.queryByRole('dialog')).toBeNull()
}

/** Wall A is changed in the wizard, its save answered so much later, and the room opened before that. */
const openedDuringSave = async (answers: number) => {
  await tick(2000)
  back.save = answers
  act(() => useRoomStore.getState().setWallLength('A', 4200))
  await tick(1600)
  expect(room!.geometry!.walls[0].length).toBe(4.2)
  await openFromProjects()
  back.save = 50
}

it('a wall saved by the wizard, the answer on its way: the studio opened meanwhile saves its edits after it', async () => {
  await openedDuringSave(2000)
  await tick(3000)
  await edit()
  expect([refused, room!.geometry!.walls[0].length]).toEqual([0, 4.2])
})

it.each([2500, 5000])('an edit made before the wizard answers after %i ms waits for its own version', async (delay) => {
  await openedDuringSave(delay)
  await tick(300)
  act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
  await tick(3000)
  await tick(6000)
  expect(screen.queryByTestId('room-conflict')).toBeNull()
  expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  expect(room!.geometry!.walls[0].length).toBe(4.2)
})

it('the same while the answer that the room was made is on its way', async () => {
  back.create = 3000
  await tick(1600)
  expect(room).not.toBeNull()
  await openFromProjects()
  await tick(3000)
  await edit()
})

/** Wall A as entered in the wizard; the one across follows by itself only when it is typed. */
const wallA = (mm: number) => act(() => useRoomStore.getState().setWallLength('A', mm))
const shows = (id: string) => {
  expect(router.state.location.pathname).toMatch(new RegExp(`^/studio/${id}(/|$)`))
  expect(screen.queryByText('scene')).not.toBeNull()
  expect(useRoomStore.getState().roomId).toBe(id)
}
const openOther = async () => { await go('/projects'); await go('/studio/B'); await screen.findByText('scene') }
/** The other room is on screen with its own contents, and saves. */
const otherIsWell = async () => {
  shows('B')
  expect(useRoomStore.getState().geometry.walls.map((w) => w.length)).toEqual([5100, 5100, 5100, 5100])
  expect(useRoomStore.getState().name).toBe('Zal')
  expect(toOther).toEqual([])
  act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
  await tick(5000)
  expect(other.state!.designState).toMatchObject({ ventFan: true, waterInlet: true })
  expect(wallsOf(other)).toEqual([5.1, 5.1, 5.1, 5.1])
}
/** The new room has what was entered in the wizard, on the server and once opened, and nothing of the other. */
const newIsWell = async (length: number) => {
  expect(wallsOf(room)).toEqual([length, 3, 4, 3])
  await openFromProjects()
  await tick(500)
  expect(useRoomStore.getState().geometry.walls.map((w) => w.length)).toEqual([length * 1000, 3000, 4000, 3000])
  act(() => useRoomStore.getState().setDesignState({ waterHeater: true } as never))
  await tick(5000)
  expect(wallsOf(room)).toEqual([length, 3, 4, 3])
  expect(room!.state!.designState).toMatchObject({ waterHeater: true })
  expect(room!.state!.designState).not.toHaveProperty('waterInlet', true)
}

describe('another room is opened before the answer that the new room was made', () => {
  it.each([1800, 4200])('by way of the projects (answered in %i ms): both keep their own contents', async (answers) => {
    back.create = answers
    wallA(4200)
    await tick(1600)
    expect(room).not.toBeNull()
    await openOther()
    await tick(answers)
    await otherIsWell()
    await newIsWell(4.2)
  })

  it('with an edit made there just before the answer', async () => {
    back.create = 4200
    wallA(4200)
    await tick(1600)
    await openOther()
    await tick(3600)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(4000)
    shows('B')
    expect(other.state!.designState).toMatchObject({ ventFan: true, waterInlet: true })
    await newIsWell(4.2)
  })

  it.each([1300, 3000])('by the browser\'s back, out of its studio and into the wizard (answered in %i ms)', async (answers) => {
    await openOther()
    await go('/wizard?apartmentId=apt')
    await tick(1000)
    back.create = answers
    fireEvent.click(screen.getByText('Keyingi'))
    wallA(4200)
    await tick(1600)
    expect(room).not.toBeNull()
    await go(-1)
    await tick(answers + 500)
    await otherIsWell()
    await newIsWell(4.2)
  })

  it('a wall changed while it was being made: that save is of the new room too, not of the one on screen', async () => {
    back.create = 5000
    wallA(4200)
    await tick(1600)
    wallA(4300)
    await tick(1600)
    await openOther()
    await tick(5000)
    await otherIsWell()
    await newIsWell(4.3)
  })

  it('the home is made first: the room is made with its own walls', async () => {
    await go('/projects')
    await go('/wizard')
    await tick(1000)
    back.apartment = 3000
    fireEvent.click(screen.getByText('Keyingi'))
    wallA(4200)
    await tick(1600)
    expect(room).toBeNull()
    await openOther()
    await tick(3500)
    await otherIsWell()
    await newIsWell(4.2)
  })

  it('a room added at a side of another: its place in the plan is not written to the one on screen', async () => {
    await go('/projects')
    await go('/wizard?apartmentId=apt&side=east&ax=0&az=0&aw=4&ad=3')
    await tick(1000)
    wallA(4200)
    back.create = 3000
    for (let i = 0; i < 5; i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(300) }
    expect(room).not.toBeNull()
    await openOther()
    await tick(3500)
    await otherIsWell()
    expect(other.state!.layoutPos ?? null).toBeNull()
    expect(room!.state!.layoutPos!.x).toBeCloseTo(4.12)
    await newIsWell(4.2)
  })

  it('a drawn room: its studio does not open over the one on screen', async () => {
    await go('/projects')
    act(() => { useRoomStore.getState().resetRoom(); useRoomStore.getState().setWallLength('A', 4200) })
    await go('/wizard?apartmentId=apt&from=draw')
    await tick(1000)
    back.create = 3000
    fireEvent.click(screen.getByText('Keyingi'))
    await tick(100)
    expect(room).not.toBeNull()
    await openOther()
    await tick(3500)
    await otherIsWell()
    await newIsWell(4.2)
  })

  it('"Yangi xona" in the wizard itself: the next room is another one', async () => {
    back.create = 4000
    wallA(4200)
    for (let i = 0; i < 4; i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(300) }
    expect(room).not.toBeNull()
    fireEvent.click(screen.getByText(/Yangi xona qo/))
    await tick(4500) // "Saqlanmoqda..." stands on the button until the first room's answer
    fireEvent.click(screen.getByText('Keyingi'))
    wallA(4600)
    await tick(12_000)
    expect([wallsOf(room), wallsOf(second)]).toEqual([[4.2, 3, 4, 3], [4.6, 3, 4, 3]])
  })
})

describe('the wizard is opened again before the answer that its room was made', () => {
  /** Wall A entered, the room on its way, and out of the wizard and into it again. */
  const again = async (create: number, away = 0) => {
    back.create = create
    wallA(4200)
    await tick(1600)
    expect(room).not.toBeNull()
    back.create = 50
    await go('/projects')
    await tick(away)
    await go('/wizard?apartmentId=apt')
  }
  const onward = async () => { for (let i = 0; i < 5 && screen.queryByText('Keyingi'); i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(400) } }

  it.each([
    ['while the question is on screen', 3000, 3500, 50],
    ['after it, and after the next save would have gone', 7000, 300, 50],
    ['before the draft was read', 1500, 2500, 1900],
  ])('"Davom etish", the answer comes %s: it is the same room', async (_, create, reads, draft) => {
    back.draft = draft
    await again(create)
    await tick(reads)
    back.draft = 50
    fireEvent.click(screen.getByText('Davom etish'))
    await tick(300)
    expect(useRoomStore.getState().geometry.walls[0].length).toBe(4200)
    wallA(4400)
    await tick(1600)
    // One waits for the other: the button says so.
    if (create === 7000) expect(screen.getByText('Saqlanmoqda...').closest('button')).toBeDisabled()
    await tick(5400)
    await onward()
    await tick(3000)
    expect([wallsOf(room), second, drafts]).toEqual([[4.4, 3, 4, 3], null, {}])
    await act(async () => { fireEvent.click(screen.getByText('Bezashni boshlash')) })
    await tick(500)
    shows('A')
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    expect([refused, room!.state!.designState]).toMatchObject([0, { waterInlet: true }])
  })

  it('"Davom etish", and left again before the answer: a wall the first save did not have is saved all the same', async () => {
    back.create = 9000
    wallA(4200)
    await tick(1600)
    back.create = 50
    wallA(4500)
    await tick(1000) // in the draft, and not yet on its way to the room
    await go('/projects')
    await go('/wizard?apartmentId=apt')
    await tick(300)
    fireEvent.click(screen.getByText('Davom etish'))
    await tick(1700)
    await go('/projects')
    await tick(9000)
    expect([wallsOf(room), second, drafts]).toEqual([[4.5, 3, 4, 3], null, {}])
  })

  it('the draft of another room is resumed after it: a room of its own', async () => {
    await again(50)
    await tick(300)
    expect(screen.queryByText('Davom etish')).toBeNull() // the first is made, and its draft is gone
    fireEvent.click(screen.getByText('Keyingi'))
    wallA(4600)
    await tick(1000)
    await go('/projects')
    await go('/wizard?apartmentId=apt')
    await tick(300)
    fireEvent.click(screen.getByText('Davom etish'))
    await tick(4000)
    expect([wallsOf(room), wallsOf(second)]).toEqual([[4.2, 3, 4, 3], [4.6, 3, 4, 3]])
  })

  it('the room could not be made after all: "Davom etish" makes it, once', async () => {
    const real = vi.mocked(fetch).getMockImplementation()!
    let first = true
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method !== 'POST' || !String(url).endsWith('/rooms') || !first) return real(url, init)
      first = false
      await wait(3000)
      return json(500, {})
    })
    wallA(4200)
    await tick(1600)
    await go('/projects')
    await go('/wizard?apartmentId=apt')
    await tick(300)
    fireEvent.click(screen.getByText('Davom etish'))
    await tick(4000)
    await onward()
    await tick(3000)
    expect([wallsOf(room), second, drafts]).toEqual([[4.2, 3, 4, 3], null, {}])
  })

  // 709-1 of the check of PR #709: the old walls went over the room finished and edited since, and its door was gone.
  describe('and another device changes that room before "Davom etish"', () => {
    const withDoor = (r: ServerRoom | null) => r?.geometry?.walls.map((w) => `${w.length}${w.elements.length ? '+eshik' : ''}`).join(' ')
    const onScreen = () => useRoomStore.getState().geometry.walls.map((w) => `${w.length / 1000}${w.elements.length ? '+eshik' : ''}`).join(' ')
    const THEIRS = '4.9 3+eshik 4 3'
    const changedThere = () => {
      const door = { type: 'eshik', width: 0.9, height: 2.05, sill_height: 0, position: 0.5 }
      const walls = room!.geometry!.walls.map((w) => ({ ...w, length: w.id === 'A' ? 4.9 : w.length, elements: w.id === 'B' ? [door] : [] }))
      room = { ...room!, geometry: { walls }, state: { designState: { ventFan: true } }, updated_at: new Date(Date.now() + 1).toISOString() }
    }
    const toItsStudio = async () => { await act(async () => { fireEvent.click(screen.getByText('Bezashni boshlash')) }); await tick(5000) }

    it('nothing is entered after it: what was done there stays, and its studio shows it', async () => {
      await again(2000)
      await tick(2500)
      changedThere()
      fireEvent.click(screen.getByText('Davom etish'))
      await tick(300)
      await onward()
      await tick(3000)
      expect([withDoor(room), second]).toEqual([THEIRS, null])
      await toItsStudio()
      expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual([THEIRS, THEIRS, null])
      expect(room!.state!.designState).toMatchObject({ ventFan: true })
    })

    it('a wall is entered after it: that is not sent over theirs, the person is asked which stays', async () => {
      await again(2000)
      await tick(2500)
      changedThere()
      fireEvent.click(screen.getByText('Davom etish'))
      await tick(300)
      wallA(4400)
      await onward()
      await tick(3000)
      expect([withDoor(room), second]).toEqual([THEIRS, null])
      await toItsStudio()
      expect(withDoor(room)).toBe(THEIRS)
      fireEvent.click(screen.getByText('Mening nusxamni saqlash (ustiga yozish)'))
      await tick(3000)
      expect(withDoor(room)).toBe('4.4 3 4 3')
    })

    it('the same, and the wizard is left without its studio: the wall is offered when the room is opened', async () => {
      await again(2000)
      await tick(2500)
      changedThere()
      fireEvent.click(screen.getByText('Davom etish'))
      await tick(300)
      wallA(4400)
      await onward()
      await tick(3000)
      await openOther()
      await openFromProjects()
      await tick(1000)
      expect([withDoor(room), onScreen()]).toEqual([THEIRS, THEIRS])
      fireEvent.click(screen.getByText('Tiklash'))
      await tick(5000)
      expect(withDoor(room)).toBe('4.4 3 4 3')
    })

    it('only the design is changed there: the wall entered is saved, and the design stays', async () => {
      await again(2000)
      await tick(2500)
      room = { ...room!, state: { designState: { ventFan: true } }, updated_at: new Date(Date.now() + 1).toISOString() }
      fireEvent.click(screen.getByText('Davom etish'))
      await tick(300)
      wallA(4400)
      await onward()
      await tick(3000)
      expect([withDoor(room), second, room.state!.designState]).toEqual(['4.4 3 4 3', null, { ventFan: true }])
    })

    it('the wizard opened again was left at once, the room made after that: nothing is asked about it, and the next one is new', async () => {
      back.draft = 1000
      await again(5000)
      await go('/projects') // before the draft was read
      await tick(6000)
      back.draft = 50
      changedThere()
      await go('/wizard?apartmentId=apt')
      await tick(500)
      expect([screen.queryByText('Davom etish'), onScreen()]).toEqual([null, '4 3 4 3'])
      fireEvent.click(screen.getByText('Keyingi'))
      wallA(4600)
      await onward()
      await tick(3000)
      expect([withDoor(room), wallsOf(second), drafts]).toEqual([THEIRS, [4.6, 3, 4, 3], {}])
    })
  })

  // The check of PR #714: the walls the wizard left had sent were taken for another device's.
  describe('and its last save fails', () => {
    const resumedOn = async (fails: 'answer' | 'save') => {
      back.create = 3000
      wallA(4200)
      await tick(1600)
      act(() => useRoomStore.getState().setWallLength('B', 3500))
      await tick(1700) // that save waits for the room
      lost = fails
      await go('/projects')
      await go('/wizard?apartmentId=apt')
      await tick(3000)
      lost = false
      expect(wallsOf(room)!.slice(0, 2)).toEqual([4.2, fails === 'answer' ? 3.5 : 3])
      fireEvent.click(screen.getByText('Davom etish'))
      wallA(4400)
      await tick(2500)
      await onward()
      await tick(3000)
    }

    it.each(['answer', 'save'] as const)('a wall entered after "Davom etish" is saved, and not offered when the room is opened (the %s is lost)', async (fails) => {
      await resumedOn(fails)
      fireEvent.click(screen.getByText(/Yangi xona qo/))
      await tick(1000)
      expect(wallsOf(room)!.slice(0, 2)).toEqual([4.4, 3.5])
      expect(readRoomDraft('u1', 'A')).toBeNull()
      await openFromProjects()
      await tick(500)
      expect([useRoomStore.getState().geometry.walls[0].length, screen.queryByText('Tiklash')]).toEqual([4400, null])
    })

    it.each(['answer', 'save'] as const)('its studio opens on it, and saves without a question (the %s is lost)', async (fails) => {
      await resumedOn(fails)
      await act(async () => { fireEvent.click(screen.getByText('Bezashni boshlash')) })
      await tick(500)
      await edit()
      expect(wallsOf(room)!.slice(0, 2)).toEqual([4.4, 3.5])
    })
  })

  it('"Yangi boshlash": the next room is another one, and does not wait for the first', async () => {
    await again(8000)
    await tick(300)
    fireEvent.click(screen.getByText('Yangi boshlash'))
    await tick(500)
    fireEvent.click(screen.getByText('Keyingi'))
    wallA(4600)
    await tick(2000)
    expect(wallsOf(second)).toEqual([4.6, 3, 4, 3])
    await onward()
    await tick(9000)
    expect([wallsOf(room), wallsOf(second), drafts]).toEqual([[4.2, 3, 4, 3], [4.6, 3, 4, 3], {}])
    expect(useRoomStore.getState().roomId).toBe('A2')
  })

  it('its draft never reached the server, so nothing is asked: the next room is another one', async () => {
    draftHeld = true
    await again(1500)
    await tick(300)
    expect(screen.queryByText('Davom etish')).toBeNull()
    draftHeld = false
    fireEvent.click(screen.getByText('Keyingi'))
    wallA(4600)
    await tick(1300)
    expect([second, deletedDrafts]).toEqual([null, 0]) // the first is made by now, and the draft is the next one's
    await tick(9000)
    expect([wallsOf(room), wallsOf(second), drafts]).toEqual([[4.2, 3, 4, 3], [4.6, 3, 4, 3], {}])
  })
})

it('a save fails in the wizard and the next one goes: nothing is kept on the device, and the studio opens as ever', async () => {
  await tick(2000)
  lost = 'save'
  wallA(4200)
  await tick(1700)
  lost = false
  wallA(4500)
  await tick(1700)
  expect([wallsOf(room), readRoomDraft('u1', 'A')]).toEqual([[4.5, 3, 4, 3], null])
  for (let i = 0; i < 5 && screen.queryByText('Keyingi'); i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(400) }
  await act(async () => { fireEvent.click(screen.getByText('Bezashni boshlash')) })
  await tick(10_000)
  shows('A')
  expect([wallsOf(room), room!.state, screen.queryByRole('dialog')]).toEqual([[4.5, 3, 4, 3], {}, null])
})

describe('a save of the wizard is slow to reach the server, and the studio\'s own gets there first', () => {
  const inA = (r = room) => r!.geometry!.walls.map((w) => `${w.length}${w.elements.length ? '+eshik' : ''}`).join(' ')
  const slow = async () => {
    await tick(2000)
    takes = 9000
    wallA(4200)
    await tick(1600)
    takes = 0
  }
  const inItsStudio = async () => {
    await openFromProjects()
    await tick(300)
    wallA(4800)
    act(() => useRoomStore.getState().addElement('B', { type: 'eshik', width: 900, height: 2050, sill_height: 0, position: 0 } as never))
    await tick(3000)
    expect(inA()).toBe('4.8 3+eshik 4 3')
  }

  it('opened from the wizard: what the studio saved stays, and nothing is asked', async () => {
    await slow()
    await inItsStudio()
    await tick(12_000)
    expect([inA(), useRoomStore.getState().geometry.walls[0].length, screen.queryByRole('dialog')]).toEqual(['4.8 3+eshik 4 3', 4800, null])
    await edit()
  })

  it('opened after another room, from the server\'s copy: what was saved there stays, and the wall of the wizard is offered', async () => {
    await slow()
    await openOther()
    await inItsStudio()
    await tick(12_000)
    expect(inA()).toBe('4.8 3+eshik 4 3')
    await openFromProjects()
    await tick(1000)
    expect(useRoomStore.getState().geometry.walls[0].length).toBe(4800)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(wallsOf(room)![0]).toBe(4.2)
  })

  describe('the wizard is left with a save that has nothing new in it, and the room was changed elsewhere', () => {
    const left = async (typed?: number, then = async () => {}) => {
      wallA(4200)
      await tick(2500)
      room = { ...room!, geometry: { walls: room!.geometry!.walls.map((w) => ({ ...w, length: 3.3 })) }, updated_at: new Date(Date.now() + 1).toISOString() }
      takes = 2500
      for (let i = 0; i < 5 && screen.queryByText('Keyingi'); i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(300) }
      if (typed) wallA(typed)
      await go('/projects')
      await then()
      await tick(3000)
      takes = 0
      expect([refused, inA()]).toEqual([1, '3.3 3.3 3.3 3.3'])
      await go('/studio/A')
      await tick(3000)
    }
    const onScreen = () => useRoomStore.getState().geometry.walls[0].length

    it('its studio opens on the walls saved there, and its edits go over them without a question', async () => {
      await left()
      expect([onScreen(), useRoomStore.getState().isDirty]).toEqual([3300, false])
      await edit()
      expect(inA()).toBe('3.3 3.3 3.3 3.3')
    })

    it('another room is open and edited as that is found out: its edit is saved', async () => {
      await left(undefined, async () => {
        await go('/studio/B')
        await tick(1700)
        act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
        await tick(600)
        expect([refused, useRoomStore.getState().isDirty]).toEqual([1, true])
      })
      expect(other.state!.designState).toMatchObject({ waterInlet: true })
      expect(onScreen()).toBe(3300)
    })

    it('a wall typed just before it was left is not dropped: its studio has it, and asks', async () => {
      await left(4600)
      expect([onScreen(), useRoomStore.getState().isDirty]).toEqual([4600, true])
      act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
      await tick(4000)
      expect([inA(), screen.queryByTestId('room-conflict')]).toEqual(['3.3 3.3 3.3 3.3', expect.anything()])
    })
  })

  it('the wizard is still open, and another device saved the room: the walls are saved, as ever', async () => {
    await tick(2000)
    room = { ...room!, state: { designState: { ventFan: false } }, updated_at: new Date(Date.now() + 1).toISOString() }
    wallA(4200)
    await tick(1700)
    expect([inA(), room!.state!.designState]).toEqual(['4.2 3 4 3', { ventFan: false }])
  })

  it('then its studio asks about the design saved there, and does not write over it', async () => {
    await tick(2000)
    room = { ...room!, state: { designState: { waterHeater: true } }, updated_at: new Date(Date.now() + 1).toISOString() }
    wallA(4200)
    await tick(1700)
    wallA(4300) // another one, over the same version
    await tick(1700)
    await openFromProjects()
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(4000)
    expect(screen.getByTestId('room-conflict')).toBeInTheDocument()
    expect([inA(), room!.state!.designState]).toEqual(['4.3 3 4 3', { waterHeater: true }])
  })

  it('it is saved there once more while the wizard reads it: the walls go over that one, and its design stays', async () => {
    await tick(2000)
    const there = (designState: object) => { room = { ...room!, state: { designState }, updated_at: new Date(Date.now() + 1).toISOString() } }
    there({ ventFan: false })
    reads = 1000
    wallA(4200)
    await tick(1700)
    expect(refused).toBe(1)
    there({ waterHeater: true })
    await tick(4000)
    expect([refused, inA(), room!.state!.designState]).toEqual([2, '4.2 3 4 3', { waterHeater: true }])
  })

  it('the wizard is left before it has read what was saved there: the walls changed there stay, and the wizard\'s are offered', async () => {
    await tick(2000)
    room = { ...room!, geometry: { walls: room!.geometry!.walls.map((w) => ({ ...w, length: 3.3 })) }, updated_at: new Date(Date.now() + 1).toISOString() }
    reads = 3000
    wallA(4200)
    await tick(1700)
    expect(refused).toBe(1)
    await go('/projects')
    await tick(6000)
    expect(inA()).toBe('3.3 3.3 3.3 3.3')
    expect(readRoomDraft('u1', 'A')).not.toBeNull()
  })

  it('the same, and the walls were changed there: the ones on the screen are saved, as ever', async () => {
    await tick(2000)
    room = { ...room!, geometry: { walls: room!.geometry!.walls.map((w) => ({ ...w, length: 3.3 })) }, updated_at: new Date(Date.now() + 1).toISOString() }
    wallA(4200)
    await tick(1700)
    expect(inA()).toBe('4.2 3 4 3')
    await openFromProjects() // the store has all there is, so nothing is asked
    await edit()
  })
})

describe('a save of the wizard waits behind a late one, and another room is opened meanwhile', () => {
  const withDoor = (r: ServerRoom | null) => r?.geometry?.walls.map((w) => `${w.length}${w.elements.length ? '+eshik' : ''}`).join(' ')
  const onScreen = () => useRoomStore.getState().geometry.walls.map((w) => `${w.length / 1000}${w.elements.length ? '+eshik' : ''}`).join(' ')
  const STUDIO = '4.8 3+eshik 4 3'
  /** Wall A of 4.2 is sent and its answer is late, or it is lost; 4.5 waits behind it. */
  const waiting = async (late: number, how: typeof lost = false) => {
    await tick(2000)
    back.save = late
    lost = how
    wallA(4200)
    await tick(1600)
    wallA(4500)
    await tick(1600)
    back.save = 50
    lost = false
  }
  /** In the room's own studio. */
  const inItsStudio = async (pause = 3000) => {
    await openFromProjects()
    await tick(500)
    wallA(4800)
    act(() => useRoomStore.getState().addElement('B', { type: 'eshik', width: 900, height: 2050, sill_height: 0, position: 0 } as never))
    await tick(pause)
  }
  const reopened = async () => { await openFromProjects(); await tick(1000) }
  /** What the restore question says of the server's copy, and which one it advises (the recheck of PR #721, E-2). */
  const advice = () => {
    const offer = screen.getByTestId('room-draft-offer')
    const words = offer.closest('[role="dialog"]')!.textContent!
    return [/yetib bormagan/.test(words) ? 'never arrived' : 'may have arrived', /shu orada yangilangan/.test(words) ? 'changed there' : 'not changed there', offer.querySelector('button')!.textContent]
  }
  const ONLY_FAILED = ['never arrived', 'not changed there', 'Tiklash']
  const CHANGED_THERE = ['never arrived', 'changed there', 'Serverdagi nusxani qoldirish']
  /** Opened anew, as the app is when it was closed: from what the device keeps. */
  const appOpenedAnew = async () => {
    const disk = { ...localStorage }
    cleanup()
    await tick(20_000)
    localStorage.clear()
    Object.entries(disk).forEach(([k, v]) => localStorage.setItem(k, v as string))
    act(() => useRoomStore.getState().resetRoom())
    router = createMemoryRouter([{ path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <Scene /> }] }], { initialEntries: ['/studio/A'] })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await tick(1000)
  }

  it.each([['save', 15_000], ['save', 8000]] as const)('its %s lost after %i ms, edited and saved in its studio: that stays, and nothing is asked', async (how, late) => {
    await waiting(late, how)
    await inItsStudio()
    expect(withDoor(room)).toBe(STUDIO)
    await openOther()
    await tick(15_000)
    expect(withDoor(room)).toBe(STUDIO)
    await otherIsWell()
    await reopened()
    expect([onScreen(), screen.queryByRole('dialog')]).toEqual([STUDIO, null])
  })

  it('the next room is begun instead of another opened: the same', async () => {
    await waiting(15_000, 'save')
    await inItsStudio()
    await go('/projects')
    await go('/wizard?apartmentId=apt')
    await tick(15_000)
    expect([withDoor(room), second]).toEqual([STUDIO, null])
    await reopened()
    expect([onScreen(), screen.queryByRole('dialog')]).toEqual([STUDIO, null])
  })

  it.each([50, 4000])('left for another room before its studio has saved (answered in %i ms): the studio\'s own save is the one that counts', async (answered) => {
    await waiting(15_000, 'save')
    await inItsStudio(300)
    back.save = answered
    await openOther()
    await tick(15_000)
    expect(withDoor(room)).toBe(STUDIO)
    await reopened()
    expect([onScreen(), screen.queryByRole('dialog')]).toEqual([STUDIO, null])
  })

  it('another device changed the design, and two walls are sent after that: its studio still asks about it', async () => {
    await tick(2000)
    takes = 6000
    wallA(4200)
    await tick(1600)
    takes = 0
    wallA(4500)
    await tick(1600)
    room = { ...room!, state: { designState: { ventFan: false } }, updated_at: new Date(Date.now() + 1).toISOString() }
    await openFromProjects()
    await tick(5000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    expect(room!.state!.designState).toEqual({ ventFan: false })
    expect(screen.getByText('Mening nusxamni saqlash (ustiga yozish)')).toBeInTheDocument()
  })

  it('an edit made in its studio while the wizard reads the room, and not saved: it is offered', async () => {
    await waiting(5000)
    await openOther()
    await openFromProjects()
    await tick(300)
    reads = 3000
    await tick(3500)
    lost = 'save'
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(300)
    reads = 0
    await openOther()
    await tick(200)
    lost = false
    await tick(9000)
    await reopened()
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(9000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it('edits of its studio, opened on the server\'s copy, could not be saved: they are offered, and the wall goes after them', async () => {
    await waiting(9000)
    await openOther()
    await openFromProjects()
    await tick(300)
    lost = 'save'
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(300)
    await openOther()
    await tick(200)
    lost = false
    await tick(15_000)
    await reopened()
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(9000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it('wall A was changed in its studio, opened on the server\'s copy, and put back: that stays, and the wall is offered', async () => {
    await waiting(12_000)
    await openOther()
    await openFromProjects()
    await tick(300)
    expect(onScreen()).toBe('4.2 3 4 3')
    wallA(4800)
    await tick(3000)
    wallA(4200)
    await tick(15_000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.2 3 4 3', '4.2 3 4 3', null])
    await reopened()
    expect(advice()).toEqual(CHANGED_THERE)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
  })

  it('the wall cannot be sent while the room is open again, and an edit is made there: it goes after that edit, and is shown', async () => {
    await waiting(4000)
    await openOther()
    await openFromProjects()
    lost = 'save'
    await tick(4000)
    lost = false
    expect(withDoor(room)).toBe('4.2 3 4 3')
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    await openOther()
    await tick(1000)
    await reopened()
    expect([onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', null])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it.each([0, 1])('the same, and it fails once more (the room cannot be read then: %i): it is offered with the edit made there', async (unread) => {
    await waiting(4000)
    await openOther()
    await openFromProjects()
    lost = 'save'
    await tick(4000)
    lost = false
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    while (!(room!.state!.designState as { waterInlet?: boolean } | undefined)?.waterInlet) await tick(10)
    lost = 'save'
    readsFail = unread === 1
    await tick(4000)
    lost = readsFail = false
    expect(withDoor(room)).toBe('4.2 3 4 3')
    await openOther()
    await reopened()
    fireEvent.click(screen.getByText('Tiklash'))
    while (withDoor(room) !== '4.5 3 4 3') await tick(10)
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
    const saved = room!.updated_at
    await tick(5000)
    expect(room!.updated_at).toBe(saved) // nor is it sent once more
  })

  it('the first wall fails while an edit is made there, and a later one waits: only the later one goes after the edit', async () => {
    await waiting(4000, 'save')
    await openOther()
    await openFromProjects()
    await tick(400)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(9000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    act(() => useRoomStore.getState().setDesignState({ ventFan: false }))
    await tick(9000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    expect(came).toEqual([4, 4.5, 4.5]) // the edit, the later wall, the other edit
  })

  it.each([false, 'save'] as const)('the wall fails while an edit is made there (that one: lost %s): nothing of the two is lost', async (edits) => {
    await waiting(3000)
    takes = 2500
    lost = 'save'
    await openOther()
    await openFromProjects()
    await tick(2500) // the wall of 4.5 is on its way
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(600) // kept on the device
    takes = 0
    lost = edits
    await tick(4000)
    if (edits) {
      await openOther()
      lost = false
      await reopened()
      fireEvent.click(screen.getByText('Tiklash'))
    }
    await tick(9000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it('the wall fails after the room was left with an edit that failed too: the edit is offered, and the wall goes after it', async () => {
    await waiting(3000)
    takes = 2500
    lost = 'save'
    await openOther()
    await openFromProjects()
    await tick(2000)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(200)
    takes = 0
    await openOther()
    await tick(5000)
    lost = false
    await reopened()
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(9000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it.each([4000, 100])('the wall fails there, and wall A is changed and put back (%i ms between): that stays, and the wall is offered', async (pause) => {
    await waiting(4000)
    await openOther()
    await openFromProjects()
    lost = 'save'
    await tick(4000)
    lost = false
    wallA(4800)
    await tick(pause)
    wallA(4200)
    await tick(9000)
    expect([withDoor(room), onScreen()]).toEqual(['4.2 3 4 3', '4.2 3 4 3'])
    await openOther()
    await reopened()
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
  })

  it('the same wall is entered in its studio: nothing is asked about it', async () => {
    await waiting(4000)
    await openOther()
    await openFromProjects()
    await tick(300)
    wallA(4500)
    await tick(9000)
    await openOther()
    expect(readRoomDraft('u1', 'A')).toBeNull() // nor would be, once another device has changed the room
    await reopened()
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
  })

  it('the wall cannot be sent, and another device changed the design before that: it is offered with that design', async () => {
    await waiting(3000)
    await openOther()
    room = { ...room!, state: { designState: { ventFan: false } }, updated_at: new Date(Date.now() + 1).toISOString() }
    lost = 'save'
    await tick(4000)
    lost = false
    await reopened()
    expect(advice()).toEqual(ONLY_FAILED)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect([withDoor(room), onScreen()]).toEqual(['4.5 3 4 3', '4.5 3 4 3'])
    expect(room!.state!.designState).toMatchObject({ ventFan: false })
  })

  it('its studio, opened on the server\'s copy, is left with an edit on its way: the wall goes after that by itself', async () => {
    await waiting(6000)
    await openOther()
    await openFromProjects()
    await tick(400)
    takes = 4000
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(300)
    await openOther()
    await tick(16_000)
    expect([withDoor(room), refused]).toEqual(['4.5 3 4 3', 0])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it.each(['/projects', '/studio/B'])('the same with a second edit during that save, and then %s: neither edit is lost, nor the wall', async (to) => {
    await waiting(9000)
    await openOther()
    await openFromProjects()
    await tick(400)
    takes = 4000
    act(() => useRoomStore.getState().setDesignState({ ventFan: false }))
    await tick(2100)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(300)
    await go('/projects')
    if (to !== '/projects') await go(to) // the second edit is kept on the device then, and asked about
    await tick(16_000)
    await reopened()
    if (to !== '/projects') fireEvent.click(screen.getByText('Tiklash'))
    await tick(16_000)
    expect([withDoor(room), onScreen(), refused, screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', 0, null])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true, ventFan: false })
  })


  it('a save with nothing edited is on its way from its studio: the wall goes after it, and nothing is asked', async () => {
    await waiting(4000)
    await openOther()
    await openFromProjects()
    await tick(400)
    takes = 4000
    await act(async () => { void saveAsked() })
    takes = 0
    await tick(12_000)
    expect([withDoor(room), refused, screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', 0, null])
  })

  it('the same, and the person keeps the server\'s copy when asked: the wall is not sent after that', async () => {
    await waiting(4000)
    await openOther()
    await openFromProjects()
    lost = 'save'
    await tick(4000)
    lost = false
    await reopened()
    fireEvent.click(screen.getByText('Serverdagi nusxani qoldirish'))
    await tick(500)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    await openOther()
    await tick(5000)
    await reopened()
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.2 3 4 3', '4.2 3 4 3', null])
  })

  it('other walls are saved in its studio while it is open again: the one of the wizard is offered with what the room has by then', async () => {
    await waiting(4000)
    await openOther()
    await openFromProjects()
    wallA(4800)
    await tick(8000)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(4000)
    expect([withDoor(room), screen.queryByRole('dialog')]).toEqual(['4.8 3 4 3', null])
    await openOther()
    await tick(1000)
    await reopened()
    expect(onScreen()).toBe('4.8 3 4 3')
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it('wall A was put back in its studio to one sent before: that stays', async () => {
    await waiting(15_000, 'save')
    await openFromProjects()
    await tick(500)
    wallA(4200)
    await tick(5000)
    expect(withDoor(room)).toBe('4.2 3 4 3')
    const saved = room!.updated_at
    await openOther()
    await tick(15_000)
    expect(room!.updated_at).toBe(saved) // nor is it sent once more
    expect(withDoor(room)).toBe('4.2 3 4 3')
    await reopened()
    expect([onScreen(), screen.queryByRole('dialog')]).toEqual(['4.2 3 4 3', null])
  })

  it('its studio, opened on the server\'s copy, was left with a save on its way: that one goes first', async () => {
    await waiting(9000)
    await openOther()
    await tick(500)
    await openFromProjects()
    await tick(7400 - 2600 - 500 - 600)
    wallA(4800)
    takes = 3000
    await tick(2200)
    await openOther()
    takes = 0
    await tick(15_000)
    expect([withDoor(room), refused]).toEqual(['4.8 3 4 3', 0])
    await reopened()
    expect(screen.getByText('Tiklash')).toBeInTheDocument() // the wall of 4.5
  })

  it('its studio saved it with nothing edited there: it is not sent, or offered, once more', async () => {
    await waiting(15_000, 'save')
    await openFromProjects()
    await act(async () => { void saveAsked() })
    await tick(3000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
    await openOther()
    await tick(500)
    await inItsStudio() // and changed there later: 4.5 is not a wall that was never sent
    await openOther()
    await tick(15_000)
    await reopened()
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual([STUDIO, STUDIO, null])
  })

  it('edits of its studio could not be saved: the wizard sends no part of them, and all of them are offered', async () => {
    await waiting(15_000, 'save')
    await openFromProjects()
    await tick(500)
    lost = 'save'
    wallA(4800)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(300)
    await openOther()
    lost = false
    await tick(18_000)
    await reopened()
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect([withDoor(room), onScreen()]).toEqual(['4.8 3 4 3', '4.8 3 4 3'])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  })

  it('edits of its studio are kept on the device already: they are what is offered', async () => {
    await waiting(15_000)
    await openOther()
    await tick(500)
    lost = 'save'
    await inItsStudio()
    await go('/projects')
    const anyway = screen.queryByText('Saqlamasdan chiqish')
    if (anyway) fireEvent.click(anyway)
    await tick(1000)
    lost = false
    await openOther()
    room = { ...room!, geometry: { walls: room!.geometry!.walls.map((w) => ({ ...w, length: 3.3 })) }, updated_at: new Date(Date.now() + 1).toISOString() }
    await tick(15_000)
    await reopened()
    expect(onScreen()).toBe('3.3 3.3 3.3 3.3')
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect([withDoor(room), onScreen()]).toEqual([STUDIO, STUDIO])
  })

  it.each([['late', false], ['lost', 'answer']] as const)('the studio asked first, and its copy was chosen: that stays, the answer being %s', async (_, how) => {
    await waiting(15_000, how)
    await inItsStudio(8000)
    fireEvent.click(screen.getByText('Mening nusxamni saqlash (ustiga yozish)'))
    await tick(1500)
    expect(withDoor(room)).toBe(STUDIO)
    await openOther()
    await tick(15_000)
    expect(withDoor(room)).toBe(STUDIO)
    await reopened()
    expect([onScreen(), screen.queryByRole('dialog')]).toEqual([STUDIO, null])
  })

  // The studio opened on the server's copy: the wall of 4.5 was never on its screen, so it is offered there.
  it.each(['the other room first', 'while it was being made'])('its studio opened on the server\'s copy (%s): what was saved there stays, and the wall never sent is offered', async (how) => {
    if (how === 'while it was being made') {
      back.create = 9000
      wallA(4200)
      await tick(1600)
      wallA(4500)
      await tick(1600)
    } else {
      await waiting(15_000)
      await openOther()
      await tick(500)
    }
    await inItsStudio()
    expect([withDoor(room), useRoomStore.getState().isDirty]).toEqual([STUDIO, false])
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(3000)
    await openOther()
    await tick(15_000)
    expect(withDoor(room)).toBe(STUDIO)
    expect(toOther).toEqual([])
    await reopened()
    expect(onScreen()).toBe(STUDIO)
    expect(advice()).toEqual(CHANGED_THERE)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect([withDoor(room), onScreen()]).toEqual(['4.5 3 4 3', '4.5 3 4 3'])
    expect(room!.state!.designState).toMatchObject({ waterInlet: true }) // only the walls are the wizard's
  })

  // H2 of the check: the wall went first, and the studio then asked about the person's own edit.
  it.each([['walls too', 700], ['only the design', 700], ['walls too', 1900], ['only the design', 1900]] as const)('its studio opened on the server\'s copy has an edit not saved yet (%s, %i ms old): that is saved first', async (what, age) => {
    await waiting(9000)
    await openOther()
    await tick(500)
    await openFromProjects()
    await tick(7400 - age - 1600 - 500)
    if (what === 'walls too') wallA(4800)
    else act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(15_000)
    expect(screen.queryByRole('dialog')).toBeNull()
    await openOther()
    await reopened()
    if (what === 'walls too') {
      expect([withDoor(room), onScreen()]).toEqual(['4.8 3 4 3', '4.8 3 4 3'])
      expect(screen.getByText('Tiklash')).toBeInTheDocument() // the wall of 4.5
    } else {
      expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
      expect(room!.state!.designState).toMatchObject({ waterInlet: true })
    }
  })

  it('the studio was not touched: the wall that waited is saved, and shown', async () => {
    await waiting(12_000)
    await openOther()
    await tick(500)
    await reopened()
    expect(onScreen()).toBe('4.2 3 4 3')
    await tick(12_000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    expect([withDoor(room), refused]).toEqual(['4.5 3 4 3', 0])
  })

  it.each([['answer', 'another room'], ['answer', 'nothing'], ['save', 'another room'], ['save', 'nothing']] as const)('the %s of the first one is lost, %s is opened: the wall that waited is saved all the same', async (how, next) => {
    await waiting(6000, how)
    if (next === 'another room') await openOther()
    else await go('/projects')
    await tick(12_000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
    await reopened()
    expect([onScreen(), screen.queryByText('Tiklash'), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', null, null])
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    expect([withDoor(room), refused, room!.state!.designState]).toMatchObject(['4.5 3 4 3', 0, { waterInlet: true }])
  })

  it('neither could be sent, and another room was opened: the wall is offered when the room is opened', async () => {
    await waiting(6000, 'save')
    lost = 'save'
    await openOther()
    await tick(12_000)
    lost = false
    expect(withDoor(room)).not.toContain('4.5')
    await reopened()
    expect(advice()).toEqual(ONLY_FAILED)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect([withDoor(room), onScreen()]).toEqual(['4.5 3 4 3', '4.5 3 4 3'])
  })

  it('the only save out is lost after the wizard was left, and another room was opened: the wall is offered', async () => {
    await tick(2000)
    back.save = 6000
    lost = 'save'
    wallA(4200)
    await tick(1600)
    await openOther()
    await tick(8000)
    lost = false
    back.save = 50
    expect(withDoor(room)).toBe('4 3 4 3')
    await reopened()
    expect(advice()).toEqual(ONLY_FAILED)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect([withDoor(room), onScreen()]).toEqual(['4.2 3 4 3', '4.2 3 4 3'])
  })

  it.each((['save', 'answer'] as const).flatMap((how) => [false, true].flatMap((offline) => [0, 9000].map((pause) => [how, offline, pause] as const))))('no connection any more, the %s of the first one lost, and the app is closed: opened again (offline: %s), the wall is advised, with what was designed on it after %i ms', async (how, offline, pause) => {
    await waiting(2000, how)
    lost = 'save'
    readsFail = true
    await go('/studio/A')
    await tick(pause)
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(9000)
    await appOpenedAnew()
    if (!offline) { lost = false; readsFail = false; await appOpenedAnew() }
    expect(withDoor(room)).toBe(how === 'answer' ? '4.2 3 4 3' : '4 3 4 3')
    expect(advice().slice(1)).toEqual(ONLY_FAILED.slice(1))
    fireEvent.click(screen.getByText('Tiklash'))
    lost = false
    readsFail = false
    await tick(40_000)
    expect([withDoor(room), room!.state!.designState]).toMatchObject(['4.5 3 4 3', { waterInlet: true }])
  })

  const firstAnswerLost = async () => {
    await tick(2000)
    lost = 'answer'
    wallA(4200)
    await tick(1700)
    lost = false
  }

  it('the answer to the first one is lost, and the second one itself, and the app is closed: the wall is advised', async () => {
    await firstAnswerLost()
    lost = 'save'
    back.save = 3000
    wallA(4500)
    await tick(1700)
    await go('/projects')
    readsFail = true
    await tick(9000)
    expect([withDoor(room), came]).toEqual(['4.2 3 4 3', [4.2]])
    lost = false
    readsFail = false
    await appOpenedAnew()
    expect(advice()).toEqual(ONLY_FAILED)
  })

  it('the answer to the first one is lost, and the second one is saved: nothing is unanswered any more', async () => {
    await firstAnswerLost()
    expect(roomCopyStamp('A').sent).toHaveLength(1)
    wallA(4500)
    await tick(3000)
    expect([withDoor(room), roomCopyStamp('A').sent]).toEqual(['4.5 3 4 3', []])
  })

  it.each(['save', 'answer'] as const)('no connection any more, the %s of the first one lost, and the app is closed on the projects: the wall is advised', async (how) => {
    await waiting(2000, how)
    lost = 'save'
    readsFail = true
    await go('/projects')
    await tick(9000)
    lost = false
    readsFail = false
    await appOpenedAnew()
    expect(advice()).toEqual(ONLY_FAILED)
    fireEvent.click(screen.getByText('Tiklash'))
    await tick(5000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
  })

  it('neither could be sent, and the room itself is opened: its studio saves the wall, and nothing is asked then or later', async () => {
    await waiting(6000, 'save')
    lost = 'save'
    await go('/projects')
    await tick(12_000)
    lost = false
    await reopened()
    await tick(5000)
    expect([withDoor(room), onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', '4.5 3 4 3', null])
    await openOther()
    await reopened()
    expect([onScreen(), screen.queryByRole('dialog')]).toEqual(['4.5 3 4 3', null])
  })

  it('another device changed the design since, and the room is open: the wall is saved, and that change is asked about, not written over', async () => {
    await waiting(6000)
    await openFromProjects()
    await tick(4000)
    room = { ...room!, state: { designState: { ventFan: false } }, updated_at: new Date(Date.now() + 1).toISOString() }
    await tick(4000)
    expect([withDoor(room), room!.state!.designState]).toEqual(['4.5 3 4 3', { ventFan: false }])
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    expect(room!.state!.designState).toEqual({ ventFan: false })
    expect(screen.getByText('Mening nusxamni saqlash (ustiga yozish)')).toBeInTheDocument()
  })

  it('another device saves the design between its reading and its writing: both stay', async () => {
    await waiting(6000)
    await openOther()
    const real = vi.mocked(fetch).getMockImplementation()!
    let first = true
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH' && String(init.body).includes('expected_updated_at') && first) {
        first = false
        room = { ...room!, state: { designState: { ventFan: false } }, updated_at: new Date(Date.now() + 1).toISOString() }
      }
      return real(url, init)
    })
    await tick(12_000)
    expect([withDoor(room), room!.state!.designState, refused]).toEqual(['4.5 3 4 3', { ventFan: false }, 1])
  })

  it('a wall measured finer than the server keeps (a drawn room) is still the wizard\'s own', async () => {
    await tick(2000)
    back.save = 6000
    act(() => useRoomStore.getState().setWallLength('A', 4200.4))
    await tick(1600)
    wallA(4500)
    await tick(1600)
    back.save = 50
    await openOther()
    await tick(12_000)
    expect(withDoor(room)).toBe('4.5 3 4 3')
  })

  it('signed out meanwhile: nothing of it is kept on the device', async () => {
    await waiting(6000, 'save')
    lost = 'save'
    await openOther()
    await go('/projects')
    act(() => useAuthStore.setState({ user: null }))
    await tick(12_000)
    expect(Object.keys(localStorage).filter((k) => k.includes(':u1:'))).toEqual([])
  })

  // Finding 4 of 2027-01-02: only the type, the width, the height and the place of an opening were compared, and the
  // rest of what another device had changed was written over without a word.
  describe('another device changed only what the wizard does not show', () => {
    /** As the API gives a room back: an id for each opening, null for what was not sent, and the outline of four walls. */
    const asStored = (change: object = {}) => {
      const walls = room!.geometry!.walls.map((w) => ({
        ...w, elements: w.elements.map((e, i) => ({ id: `${w.id}-${i}`, style_id: null, sashes: null, hinge: null, swing: null, door_kind: null, ...e, ...change })),
      }))
      const [a, b] = walls.map((w) => w.length)
      room = { ...room!, geometry: { walls, vertices: [[0, 0], [a, 0], [a, b], [0, b]] } as never, updated_at: new Date(Date.now() + 1).toISOString() }
    }
    const withWindow = (type: 'deraza' | 'eshik' = 'deraza') =>
      act(() => useRoomStore.getState().addElement('B', { type, width: 1500, height: 1400, sill_height: type === 'deraza' ? 900 : 0, position: 500 }))
    const openingB = () => room!.geometry!.walls[1].elements[0]

    it.each([
      ['a sill', 'deraza', { sill_height: 1.1 }], ['a window\'s style', 'deraza', { style_id: 'uch' }],
      ['the side a door hangs on', 'eshik', { hinge: 'end' }], ['a shop\'s door', 'eshik', { shop_material_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }],
    ] as const)('%s: it stays, and the wall never sent is offered', async (_, type, change) => {
      withWindow(type)
      await waiting(12_000)
      await go('/projects')
      asStored(change)
      await tick(12_000)
      expect(openingB()).toMatchObject(change)
      expect(wallsOf(room)).toEqual([4.2, 3, 4, 3])
      await openOther()
      await reopened()
      expect(advice()).toEqual(CHANGED_THERE)
    })

    it('nothing but what the server adds by itself: the wall that waited is saved, and nothing is asked', async () => {
      withWindow()
      await waiting(12_000)
      await go('/projects')
      asStored()
      await tick(12_000)
      expect(wallsOf(room)).toEqual([4.5, 3, 4, 3])
      await openOther()
      await reopened()
      expect(screen.queryByText('Tiklash')).toBeNull()
    })
  })

  it('another device changed the walls since: they stay, and the wall never sent is offered', async () => {
    await waiting(12_000)
    await go('/projects')
    room = { ...room!, geometry: { walls: room!.geometry!.walls.map((w) => ({ ...w, length: 3.3 })) }, updated_at: new Date(Date.now() + 1).toISOString() }
    await tick(12_000)
    expect(withDoor(room)).toBe('3.3 3.3 3.3 3.3')
    await openOther()
    await reopened()
    expect(onScreen()).toBe('3.3 3.3 3.3 3.3')
    expect(advice()).toEqual(CHANGED_THERE)
    // The same with no copy at hand.
    readsFail = true
    await appOpenedAnew()
    expect(advice()).toEqual(CHANGED_THERE)
  })
})

it("a save of the wizard waits, and its room is edited in its studio: the studio's walls are saved, by the studio", async () => {
  await tick(2000)
  back.save = 6000
  wallA(4200)
  await tick(1600) // on its way, and the next one waits for it
  back.save = 50
  wallA(4500)
  await tick(1600)
  expect(wallsOf(room)![0]).toBe(4.2)
  await openFromProjects()
  wallA(4800)
  await tick(7000)
  // The acknowledged 4.2 m save belongs to this copy. The newer wall
  // must reach the server without an unnecessary overwrite confirmation.
  expect(wallsOf(room)![0]).toBe(4.8)
  expect(screen.queryByTestId('room-conflict')).toBeNull()
  await tick(3000)
  await edit()
  expect([wallsOf(room)![0], useRoomStore.getState().geometry.walls[0].length]).toEqual([4.8, 4800])
})

it('"Yangi xona", and another room is opened before the old draft is deleted: that room stays', async () => {
  back.create = 4000 // the draft of the room being made is there until the answer
  for (let i = 0; i < 4; i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(300) }
  back.draft = 3000
  fireEvent.click(screen.getByText(/Yangi xona qo/))
  await openOther()
  await tick(4000)
  await otherIsWell()
})

it('the wizard is left before its draft is read: the room opened meanwhile is not replaced by it', async () => {
  drafts[useRoomStore.getState().draftId!] = { ceilingHeight: 2700, wizardStep: 2, geometry: { walls: ['A', 'B', 'C', 'D'].map((id) => ({ id, length: 6000, elements: [] })) } }
  await go('/projects')
  back.draft = 2000
  await go('/wizard?apartmentId=apt')
  await openOther()
  await tick(3000)
  await otherIsWell()
})

// 717-1 of the check of PR #717: the room's place in the plan, written by the wizard itself, was taken for another device's design.
describe('a room added at a side of another, and the answer to its last save is lost', () => {
  const press = async (text: string, ms: number) => { fireEvent.click(screen.getByText(text)); await tick(ms) }
  /** At the results: the walls and the place in the plan got to the server, and the wizard says it could not save. */
  const answerLost = async () => {
    await go('/projects')
    await go('/wizard?apartmentId=apt&side=east&ax=0&az=0&aw=4&ad=3')
    await tick(1000)
    await press('Keyingi', 100)
    wallA(4200)
    await tick(2500)
    for (let i = 0; i < 3; i++) await press('Keyingi', 300)
    back.save = 600
    reads = 200
    lost = 'answer'
    await press('Keyingi', 300)
    lost = false
    await tick(4000)
    expect([wallsOf(room), room!.state!.layoutPos!.x]).toEqual([[4.2, 3, 4, 3], expect.closeTo(4.12)])
  }
  const again = async () => {
    await press('Qayta urinish', 4000)
    await press('Bezashni boshlash', 1500)
    shows('A')
  }

  it('"Qayta urinish", and its studio: nothing is asked, and the place stays', async () => {
    await answerLost()
    await again()
    await edit()
    expect([wallsOf(room), room!.state!.layoutPos!.x]).toEqual([[4.2, 3, 4, 3], expect.closeTo(4.12)])
  })

  it('another device saved a design before "Qayta urinish": its studio still asks about it', async () => {
    await answerLost()
    room = { ...room!, state: { ...room!.state, designState: { waterHeater: true } }, updated_at: new Date(Date.now() + 1).toISOString() }
    await again()
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(4000)
    expect(screen.getByTestId('room-conflict')).toBeInTheDocument()
    expect(room.state!.designState).toEqual({ waterHeater: true })
  })
})

// 709-2 of the check of PR #709: the sign-out waited for the save on its way, and not for what the wizard sends after it.
describe('"Chiqish" is pressed while a save of the wizard is on its way', () => {
  const signOut = async () => { await go('/projects'); fireEvent.click(screen.getByText('Chiqish')); await tick(8000) }
  const isOut = () => expect([useAuthStore.getState().user, router.state.location.pathname, signedOut]).toEqual([null, '/login', true])

  it.each([0, 300])('a wall typed after that one is saved before the sign-out (the room is read in %i ms)', async (read) => {
    await tick(2000)
    back.save = 3800
    wallA(4200)
    await tick(1600)
    back.save = 50
    wallA(4500)
    await tick(1600)
    reads = read
    await signOut()
    expect(wallsOf(room)).toEqual([4.5, 3, 4, 3])
    isOut()
  })

  it('the room itself is being made: the same', async () => {
    back.create = 3500
    wallA(4200)
    await tick(1600)
    wallA(4500)
    await tick(1600)
    await signOut()
    expect(wallsOf(room)).toEqual([4.5, 3, 4, 3])
    isOut()
  })

  it('a room added at a side of another: its place in the plan is saved too', async () => {
    await go('/projects')
    await go('/wizard?apartmentId=apt&side=east&ax=0&az=0&aw=4&ad=3')
    await tick(1000)
    back.create = 3000
    reads = 300
    for (let i = 0; i < 5; i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(100) }
    await signOut()
    expect(room!.state!.layoutPos!.x).toBeCloseTo(4.02)
    isOut()
  })

  it('a save that never ends holds the sign-out up for a few seconds only', async () => {
    await tick(2000)
    takes = 600_000
    wallA(4200)
    await tick(1600)
    await signOut()
    isOut()
  })
})

describe('undo in a room just made by the wizard', () => {
  const undo = () => screen.getByLabelText<HTMLButtonElement>('Bekor qilish')
  /** Room B is edited first, then the new one is made. */
  const editedBefore = async () => {
    await openOther()
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(1000)
    act(() => useRoomStore.getState().setWallLength('A', 5300))
    await tick(4000)
    await go('/projects')
    await go('/wizard?apartmentId=apt')
    await tick(1000)
    fireEvent.click(screen.getByText('Keyingi'))
    wallA(4200)
    await tick(2500)
  }
  it.each(['by its last step', 'by way of the projects'])('has nothing to take back at first, and then only what was done in it (%s)', async (way) => {
    await editedBefore()
    if (way === 'by its last step') {
      for (let i = 0; i < 4; i++) { fireEvent.click(screen.getByText('Keyingi')); await tick(500) }
      await act(async () => { fireEvent.click(screen.getByText('Bezashni boshlash')) })
      await tick(500)
    } else await openFromProjects()
    shows('A')
    expect(undo().disabled).toBe(true)
    act(() => useRoomStore.getState().setDesignState({ waterHeater: true } as never))
    await tick(500)
    expect(undo().disabled).toBe(false)
    fireEvent.click(undo())
    await tick(5000)
    expect(undo().disabled).toBe(true)
    expect(useRoomStore.getState().geometry.walls[0].length).toBe(4200)
    expect(wallsOf(room)).toEqual([4.2, 3, 4, 3])
    expect(room!.state?.designState ?? {}).not.toHaveProperty('waterInlet', true)
  })
})
