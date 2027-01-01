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
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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

type Body = { name?: string; expected_updated_at?: string; geometry?: { walls: { id: string; length: number }[] }; state?: { designState?: object; layoutPos?: { x: number } } }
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
/** The draft the server keeps of the wizard. */
let draft: object
let refused: number
/** How many drafts of the wizard were deleted. */
let deletedDrafts: number
const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms) })
const answer = async (url: string, { method = 'GET', body }: RequestInit = {}): Promise<Response> => {
  const path = new URL(url, 'http://x').pathname.replace(/^.*\/api\/v1/, '')
  const sent = JSON.parse(String(body ?? '{}')) as Body
  if (path.startsWith('/draft-rooms')) {
    if (method === 'GET' || method === 'DELETE') await wait(back.draft)
    if (method === 'DELETE') deletedDrafts++
    return json(method === 'DELETE' ? 204 : 200, { id: 'd1', state: draft })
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
  if (method !== 'PATCH') return json(200, room)
  const { expected_updated_at: over, ...change } = sent
  if (over && over !== room.updated_at) { refused++; return json(409, { detail: 'changed' }) }
  room = { ...room, ...change, updated_at: new Date(Math.max(Date.parse(room.updated_at) + 1, Date.now())).toISOString() }
  const said = room
  await wait(back.save)
  return json(200, said)
}
const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}
let router: ReturnType<typeof createMemoryRouter>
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
  draft = {}
  refused = 0
  deletedDrafts = 0
  back = { create: 50, save: 50, apartment: 50, draft: 0 }
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
  router = createMemoryRouter([
    { path: '/wizard', element: <WizardPage /> },
    { path: '/projects', element: <p>loyihalar</p> },
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <p>scene</p> }, { path: 'ichkarida', element: <p>scene</p> }] },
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

it('an edit made before that answer: the version is not known yet, so the person is asked, and it is saved then', async () => {
  await openedDuringSave(5000)
  await tick(300)
  act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
  await tick(3000)
  expect(refused).toBe(1)
  await tick(3000)
  fireEvent.click(screen.getByText('Mening nusxamni saqlash (ustiga yozish)'))
  await tick(3000)
  await edit()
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

it('the wizard is opened again before the answer: the next room is another one', async () => {
  back.create = 1500
  wallA(4200)
  await tick(1700)
  expect(room).not.toBeNull()
  await go('/projects')
  await go('/wizard?apartmentId=apt')
  await tick(300)
  fireEvent.click(screen.getByText('Keyingi'))
  wallA(4600)
  await tick(1300)
  expect([second, deletedDrafts]).toEqual([null, 0]) // the first is made by now, and the draft is the next one's
  await tick(9000)
  expect([wallsOf(room), wallsOf(second)]).toEqual([[4.2, 3, 4, 3], [4.6, 3, 4, 3]])
  expect(deletedDrafts).toBe(1)
})

it("a save of the wizard, sent after the studio's own: it has the studio's walls, not the ones entered before", async () => {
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
  expect(wallsOf(room)![0]).toBe(4.8)
  fireEvent.click(screen.getByText('Mening nusxamni saqlash (ustiga yozish)')) // opened before that answer, so the page asks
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
  draft = { ceilingHeight: 2700, wizardStep: 2, geometry: { walls: ['A', 'B', 'C', 'D'].map((id) => ({ id, length: 6000, elements: [] })) } }
  await go('/projects')
  back.draft = 2000
  await go('/wizard?apartmentId=apt')
  await openOther()
  await tick(3000)
  await otherIsWell()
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
