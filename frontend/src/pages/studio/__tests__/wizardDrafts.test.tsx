/**
 * The ways into the new-room wizard and what it keeps of them: by hand, drawn, scanned, and a draft resumed.
 * The old faults found by the check of PR #709 (wizard-709-3, -4, -5, -7, -9, -10, -11, -14, 709-browser-2), on the
 * real pages with a server that keeps the rooms and the drafts it is sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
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
/** A rectangle of 3.5 x 2.5 m with a door in its first wall. */
vi.mock('@/lib/native/roomScan', () => ({ isNativeScanAvailable: () => true, startNativeScan: () => Promise.resolve({}) }))
vi.mock('@/lib/roomScanImport', () => ({
  scanToApiGeometry: () => ({
    ceilingM: 2.6,
    geometry: {
      walls: [3.5, 2.5, 3.5, 2.5].map((length, i) => ({
        id: 'ABCD'[i], length, elements: i ? [] : [{ type: 'eshik', width: 0.9, height: 2.05, sill_height: 0, position: 0.5 }],
      })),
    },
  }),
}))

import WizardPage from '@/pages/wizard/WizardPage'
import DrawRoomPage from '@/pages/scan/DrawRoomPage'
import LidarPage from '@/pages/scan/LidarPage'
import StudioPage from '../StudioPage'

interface ServerWall { id: string; length: number; elements: { type: string; width: number; height: number }[] }
interface ServerRoom {
  id: string; apartment_id: string; name: string; room_type: string | null; ceiling_h?: number; updated_at: string
  geometry: { walls: ServerWall[] }
  state: { furniture?: unknown[]; lights?: unknown[]; layoutPos?: { x: number }; designState?: object }
}
type Draft = { wizardStep?: number; roomId?: string | null }
/** What the server has. R1, R2... are made by the wizard; B was there, furnished, with walls of 5.1 m. */
let rooms: Record<string, ServerRoom>
let drafts: Record<string, Draft>
let draftsMade: number
/** How long an answer takes; the server has it at once, but for a draft, which is made when it answers. */
let back: { create: number; draftPost: number; draftRead?: number }
/** The server cannot be reached, or only a new room is refused. */
let offline: boolean
let refuseRoom: boolean
/** What was sent to each room. */
let patches: [string, object][]

const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
/** As the server does: an opening beyond its limits is refused, and a room is made to fit its openings only when it is new. */
const taken = ({ geometry, ceiling_h = 2.7 }: Partial<ServerRoom>, isNew: boolean) => (geometry?.walls ?? []).every((w) =>
  w.elements.every((e) => e.width >= 0.3 && e.width <= 5 && e.height >= 0.3 && e.height <= 3.5)
  && (isNew || w.elements.reduce((sum, e) => sum + e.width * e.height, 0) <= w.length * ceiling_h))
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms) })
const now = (after = '') => new Date(Math.max(Date.now(), (Date.parse(after) || 0) + 1)).toISOString()
const answer = async (url: string, { method = 'GET', body }: RequestInit = {}): Promise<Response> => {
  const [, what, id, sub] = new URL(url, 'http://x').pathname.replace(/^.*\/api\/v1/, '').split('/')
  const sent = JSON.parse(String(body ?? '{}'))
  if (offline) throw new TypeError('Failed to fetch')
  if (what === 'draft-rooms' && method === 'POST') {
    await wait(back.draftPost)
    const made = `d${++draftsMade}`
    drafts[made] = sent.state
    return json(201, { id: made, state: sent.state })
  }
  if (what === 'draft-rooms') {
    if (method === 'GET' && back.draftRead) await wait(back.draftRead)
    if (!drafts[id]) return json(404, {})
    if (method === 'DELETE') { delete drafts[id]; return json(204, null) }
    if (method === 'PATCH') drafts[id] = sent.state
    return json(200, { id, state: drafts[id] })
  }
  if (what === 'apartments' && method === 'POST' && !id) return json(201, { id: 'apt' })
  if (what === 'apartments' && method === 'POST' && sub === 'rooms') {
    const refused = refuseRoom
    if (refused) { await wait(back.create); return json(500, {}) }
    if (!taken(sent, true)) return json(422, { detail: [] })
    const made = `R${Object.keys(rooms).length}`
    const said = rooms[made] = { id: made, apartment_id: id, room_type: null, state: {}, ...sent, updated_at: now() }
    await wait(back.create)
    return json(201, said)
  }
  if (what !== 'rooms' || sub) return json(200, [])
  if (!rooms[id]) return json(404, {})
  if (method === 'PATCH') {
    const { expected_updated_at: over, ...change } = sent
    if (over && over !== rooms[id].updated_at) return json(409, { detail: 'changed' })
    if (!taken(sent, false)) return json(422, { detail: 'Devor elementlari devor maydonidan oshib ketmoqda' })
    patches.push([id, change])
    rooms[id] = { ...rooms[id], ...change, updated_at: now(rooms[id].updated_at) }
  }
  return json(200, rooms[id])
}

const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}
let router: ReturnType<typeof createMemoryRouter>
const go = async (to: string | number, state?: object) => { await act(() => router.navigate(to as string, { state })); await tick(100) }
/** The app is opened at that address. */
const open = async (at: string, state?: object, key?: string) => {
  const scene = <p>scene</p>
  const [pathname, search = ''] = at.split('?')
  router = createMemoryRouter([
    { path: '/wizard', element: <WizardPage /> },
    { path: '/projects', element: <p>loyihalar</p> },
    { path: '/scan/draw', element: <DrawRoomPage /> },
    { path: '/scan/lidar', element: <LidarPage /> },
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: scene }, { path: '*', element: scene }] },
  ], { initialEntries: [{ pathname, search: search && `?${search}`, state, key }] })
  render(
    <React.StrictMode>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </React.StrictMode>,
  )
  await tick(1000)
}
/** The app is closed, and opened anew with what this device has kept. */
const reopen = async (at: string, key?: string) => {
  cleanup()
  await tick(100)
  const kept = localStorage.getItem('andoza-ai-room-draft')!
  useRoomStore.setState(useRoomStore.getInitialState(), true)
  useRoomStore.temporal.getState().clear()
  localStorage.setItem('andoza-ai-room-draft', kept)
  await useRoomStore.persist.rehydrate()
  await open(at, undefined, key)
}
/** The page is loaded again where it is. */
const reload = () => { const { pathname, search, key } = router.state.location; return reopen(pathname + search, key) }

MotionGlobalConfig.skipAnimations = true // else a step waits for the one before it to slide away

const WIZARD = '/wizard?apartmentId=apt'
/** The drawn room is closed already: 2 x 1.5 m. */
const DRAWN = { panoramaPlan: [{ x: 0, z: 0 }, { x: 2000, z: 0 }, { x: 2000, z: 1500 }, { x: 0, z: 1500 }] }
const press = async (text: string | RegExp, ms = 300) => { await act(async () => { fireEvent.click(screen.getByText(text)) }); await tick(ms) }
/** On to the results. */
const finish = async (ms = 300) => { while (screen.queryByText('Keyingi')) await press('Keyingi', ms) }
const asked = () => screen.queryByText('Saqlangan loyiha bor') !== null
const alert = () => screen.queryByRole('alert')?.textContent ?? null
const wallA = (mm: number) => act(() => useRoomStore.getState().setWallLength('A', mm))
const door = (wall: string) => act(() => useRoomStore.getState().addElement(wall, { type: 'eshik', width: 900, height: 2050, sill_height: 0, position: 0 }))
const walls = (id: string) => rooms[id]?.geometry.walls.map((w) => `${w.length}${w.elements.length ? '+eshik' : ''}`).join(' ') ?? null
const onScreen = () => useRoomStore.getState().geometry.walls.map((w) => `${w.length / 1000}${w.elements.length ? '+eshik' : ''}`).join(' ')
const made = () => Object.keys(rooms).filter((id) => id !== 'B')

let clock = Date.now()
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: clock })
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  const sofa = { furniture_id: 'sofa', y: 1000, rotation: 0 }
  rooms = {
    B: {
      id: 'B', apartment_id: 'apt', name: 'Zal', room_type: 'mehmonxona', ceiling_h: 3.1, updated_at: now(),
      geometry: { walls: ['A', 'B', 'C', 'D'].map((id) => ({ id, length: 5.1, elements: [] })) },
      state: {
        designState: { ventFan: true }, furniture: [{ id: 'f1', x: 1000, ...sofa }, { id: 'f2', x: 2000, ...sofa }],
        lights: [{ id: 'l1', xMm: 500, zMm: 500 }], layoutPos: { x: 7 },
      },
    },
  }
  drafts = {}
  draftsMade = 0
  patches = []
  back = { create: 50, draftPost: 50 }
  offline = false
  refuseRoom = false
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
})
afterEach(async () => { cleanup(); offline = false; await tick(40_000); clock = Date.now(); vi.unstubAllGlobals(); vi.useRealTimers() })

const byDrawing = async () => { await go('/scan/draw', DRAWN); await press('Davom etish →', 1000) }
const byScanning = async () => { await go('/scan/lidar'); await press('Skanerlashni boshlash', 1000) }

describe.each([
  ['drawn', byDrawing, '2 1.5 2 1.5', 2700],
  ['scanned', byScanning, '3.5+eshik 2.5 3.5 2.5', 2600],
])('a %s room', (way, enter, sizes, ceiling) => {
  /** Its studio, by the wizard's own steps. */
  const toItsStudio = async () => {
    await finish()
    await tick(1000)
    if (way === 'scanned') await press('Bezashni boshlash', 500)
    expect(router.state.location.pathname).toMatch(/^\/studio\/R1/)
  }

  it.each(['in the same visit', 'after the app was closed'])('after a furnished room was open (%s): it has its own walls, and nothing of the other', async (when) => {
    await open('/studio/B')
    const shelf = [{ id: 'mine', name: 'Stol' }]
    act(() => useRoomStore.setState({ userFurniture: shelf as never }))
    expect(useRoomStore.getState().furniture).toHaveLength(2)
    if (when === 'after the app was closed') await reopen('/projects')
    await enter()
    expect([onScreen(), useRoomStore.getState().ceilingHeight]).toEqual([sizes, ceiling])
    await toItsStudio()
    expect(useRoomStore.getState()).toMatchObject({ furniture: [], lights: [], userFurniture: shelf })
    act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
    await tick(5000)
    expect([walls('R1'), rooms.R1.ceiling_h]).toEqual([sizes, ceiling / 1000])
    expect(rooms.R1.state).toMatchObject({ furniture: [], lights: [], designState: { waterInlet: true } })
    expect(rooms.R1.state.layoutPos ?? null).toBeNull()
    expect(rooms.R1.state.designState).not.toHaveProperty('ventFan', true)
  })

  it.each(['in the same visit', 'after the app was closed'])('after a room begun in the wizard was left (%s): the drawing is not replaced, and nothing is asked', async (when) => {
    await open(WIZARD)
    await press('Keyingi')
    wallA(7000)
    await tick(1000) // the draft is kept, the room is not made yet
    await (when === 'in the same visit' ? go('/projects') : reopen('/projects'))
    await enter()
    expect([asked(), onScreen()]).toEqual([false, sizes])
    await toItsStudio()
    expect([made(), walls('R1')]).toEqual([['R1'], sizes])
  })
})

it('a room drawn while another is half entered in the wizard: that one is offered still, once', async () => {
  await open(WIZARD)
  await press('Keyingi')
  wallA(7000)
  await tick(1000)
  await byDrawing()
  await press('Keyingi', 1000)
  expect(walls('R1')).toBe('2 1.5 2 1.5')
  await go('/projects')
  await go(WIZARD)
  await tick(500)
  expect(asked()).toBe(true)
  await press('Davom etish')
  expect(onScreen()).toBe('7 3 4 3')
  await finish()
  await tick(1000)
  expect([walls('R1'), walls('R2'), drafts]).toEqual(['2 1.5 2 1.5', '7 3 4 3', {}])
})

it('the same with a scanned one, and "+ Yangi xona qo\'shish" after it: the one half entered is offered there', async () => {
  await open(WIZARD)
  await press('Keyingi')
  wallA(7000)
  await tick(1000)
  await byScanning()
  await finish()
  await tick(1000)
  await press(/Yangi xona qo/, 1000)
  expect([asked(), onScreen()]).toEqual([true, '7 3 4 3'])
  await press('Davom etish')
  await finish()
  await tick(1000)
  expect([walls('R1'), walls('R2'), drafts]).toEqual(['3.5+eshik 2.5 3.5 2.5', '7 3 4 3', {}])
})

it('a slow draft cannot replace measurements already started in a new room', async () => {
  await open(WIZARD)
  await press('Keyingi')
  wallA(7000)
  await tick(1000)
  await go('/projects')
  back.draftRead = 3000
  back.create = 3500
  await go(WIZARD)
  await tick(100)
  await press('Keyingi')
  wallA(4200)
  await tick(3500)
  expect([asked(), onScreen()]).toEqual([false, '4.2 3 4 3'])
  await finish()
  await tick(5000)
  expect(walls('R1')).toBe('4.2 3 4 3')
})

it('preserves a scanned opening while another unfinished room owns the server draft', async () => {
  await open(WIZARD)
  await press('Keyingi')
  wallA(7000)
  await tick(1000)
  await byScanning()
  await reload()
  expect(onScreen()).toBe('3.5+eshik 2.5 3.5 2.5')
  expect(asked()).toBe(false)
})

it('keeps the scanned door on a reload at the very first step', async () => {
  await open('/projects')
  await byScanning()
  await tick(1000)
  await reload()
  expect(onScreen()).toBe('3.5+eshik 2.5 3.5 2.5')
  expect(asked()).toBe(false)
})

it('a scanned room, and the page is loaded again half-way: it is offered back with its door', async () => {
  await open('/projects')
  await byScanning()
  await press('Keyingi')
  await tick(1000)
  await reload()
  expect(asked()).toBe(true)
  await press('Davom etish')
  expect(onScreen()).toBe('3.5+eshik 2.5 3.5 2.5')
  await finish()
  await tick(1000)
  expect([made(), walls('R1'), drafts]).toEqual([['R1'], '3.5+eshik 2.5 3.5 2.5', {}])
})

it('a drawn room, and the page is loaded again: it is there still', async () => {
  await open('/projects')
  await byDrawing()
  await tick(1000)
  await reload()
  expect([asked(), onScreen()]).toEqual([false, '2 1.5 2 1.5'])
  await finish()
  await tick(1000)
  expect([made(), walls('R1'), drafts]).toEqual([['R1'], '2 1.5 2 1.5', {}])
})

it.each(['Davom etish', 'Yangi boshlash'])('the user\'s own models stay on the shelf after "%s"', async (answer) => {
  await open(WIZARD)
  await press('Keyingi')
  await tick(1000)
  // Whose they are too: without it the next person here, offline, would be shown them as their own.
  const shelf = { userFurniture: [{ id: 'mine', name: 'Stol' }] as never, emptyMade: ['m1'], shelfOwner: 'u1' }
  act(() => useRoomStore.setState(shelf))
  await go('/projects')
  await go(WIZARD)
  await tick(300)
  expect(useRoomStore.getState()).toMatchObject(shelf)
  await press(answer)
  expect(useRoomStore.getState()).toMatchObject(shelf)
})

it('a drawn room that the server refuses: it is said, and the same button sends it again', async () => {
  await open('/scan/draw', DRAWN)
  await press('Davom etish →', 1000)
  refuseRoom = true
  await press('Keyingi', 1000)
  expect(alert()).toContain('Xona serverga saqlanmadi')
  refuseRoom = false
  await press('Qayta urinish', 1000)
  expect([walls('R1'), made().length]).toEqual(['2 1.5 2 1.5', 1])
  expect(router.state.location.pathname).toMatch(/^\/studio\/R1/)
})

describe('the draft is made later than the first "Keyingi"', () => {
  // Before the room is sent, while it is being made, and after it was made.
  it.each([[1600, 50], [2600, 50], [3500, 2000], [5000, 50]])('by its answer after %i ms (the room\'s own takes %i): it is gone with the finished room', async (draftPost, create) => {
    back = { draftPost, create }
    await open(WIZARD)
    await press('Keyingi')
    wallA(4200)
    door('A')
    await tick(6000)
    await finish()
    await tick(1000)
    expect([walls('R1'), drafts, useRoomStore.getState().draftId]).toEqual(['4.2+eshik 3 4 3', {}, null])
    await press('Bezashni boshlash', 1000)
    wallA(4900)
    await tick(5000)
    await reopen(WIZARD)
    expect(asked()).toBe(false)
    await finish()
    await tick(2000)
    expect([walls('R1'), walls('R2')]).toEqual(['4.9+eshik 3 4 3', '4 3 4 3'])
  })

  it('and the wizard is left before it: no row of it stays', async () => {
    back.draftPost = 2000
    await open(WIZARD)
    await go('/projects')
    await tick(3000)
    expect([drafts, useRoomStore.getState().draftId]).toEqual([{}, null])
  })
})

it('a draft kept by an earlier version, of a room that is made: it goes, and a new room is begun', async () => {
  rooms.R1 = { ...rooms.B, id: 'R1', geometry: { walls: rooms.B.geometry.walls.map((w) => ({ ...w, elements: [{ type: 'eshik' }] })) } }
  const before = rooms.R1
  drafts.old = { wizardStep: 2, roomId: 'R1', ceilingHeight: 2700, geometry: { walls: ['A', 'B', 'C', 'D'].map((id) => ({ id, length: 4200, elements: [] })) } } as Draft
  useRoomStore.setState({ draftId: 'old' })
  await open(WIZARD)
  expect([asked(), onScreen(), 'old' in drafts]).toEqual([false, '4 3 4 3', false])
  await finish()
  await tick(2000)
  expect(rooms.R1).toBe(before)
  expect(made()).toHaveLength(2)
})

describe('"+ Yangi xona qo\'shish" at the results', () => {
  /** Through the walls quicker than the room is sent: it is on its way at the results. */
  const quickly = async (mm: number) => {
    await press('Keyingi', 100)
    wallA(mm)
    await finish(100)
  }

  it('pressed while the room is being made, and that fails: it is said, and the room is there to send again', async () => {
    await open(WIZARD)
    back.create = 3000
    refuseRoom = true
    await quickly(4200)
    await press(/Yangi xona qo/, 5000)
    expect([alert() ?? '', onScreen()]).toEqual([expect.stringContaining('Xona serverga saqlanmadi'), '4.2 3 4 3'])
    refuseRoom = false
    back.create = 50
    await press('Qayta urinish', 1000)
    expect([alert(), walls('R1')]).toEqual([null, '4.2 3 4 3'])
    await press(/Yangi xona qo/, 1000)
    await quickly(4600)
    await tick(2000)
    expect([walls('R1'), walls('R2'), drafts]).toEqual(['4.2 3 4 3', '4.6 3 4 3', {}])
  })

  it('the same, and the app is closed instead: the room is offered back', async () => {
    await open(WIZARD)
    back.create = 3000
    refuseRoom = true
    await quickly(4200)
    await press(/Yangi xona qo/, 5000)
    refuseRoom = false
    await reopen(WIZARD)
    expect(asked()).toBe(true)
    await press('Davom etish')
    expect(onScreen()).toBe('4.2 3 4 3')
    expect(screen.getByRole('heading', { name: 'D devor' })).toBeInTheDocument() // not "O'lchamlar saqlandi"
  })

  it('pressed twice while the room is being made: one new room is begun, once the first is there', async () => {
    await open(WIZARD)
    back.create = 3000
    await quickly(4200)
    await press(/Yangi xona qo/, 500)
    expect(screen.queryByText('Shiftning balandligi?')).toBeNull()
    if (screen.queryByText(/Yangi xona qo/)) await press(/Yangi xona qo/, 500)
    await tick(3000)
    expect(screen.getByText('Shiftning balandligi?')).toBeInTheDocument()
    back.create = 50
    await quickly(4600)
    await tick(2000)
    expect([made().map(walls), drafts]).toEqual([['4.2 3 4 3', '4.6 3 4 3'], {}])
  })

  it('offline: the room is not dropped, and the one sent later is this one', async () => {
    await open(WIZARD)
    await press('Keyingi', 100)
    wallA(4200)
    offline = true
    await finish(100)
    await tick(500)
    expect(alert()).toContain('Xona serverga saqlanmadi')
    await press(/Yangi xona qo/, 1000)
    expect([alert() ?? '', onScreen()]).toEqual([expect.stringContaining('Xona serverga saqlanmadi'), '4.2 3 4 3'])
    offline = false
    await press(/Yangi xona qo/, 1000) // it sends the room first
    expect([walls('R1'), alert(), onScreen()]).toEqual(['4.2 3 4 3', null, '4 3 4 3'])
    expect(screen.getByText('Shiftning balandligi?')).toBeInTheDocument()
  })

  it('a wall changed after the room was made did not reach the server: it is not dropped either', async () => {
    await open(WIZARD)
    await press('Keyingi')
    await tick(2000)
    expect(walls('R1')).toBe('4 3 4 3')
    offline = true
    wallA(4200)
    await finish(100)
    await tick(500)
    await press(/Yangi xona qo/, 1000)
    expect([alert() ?? '', onScreen()]).toEqual([expect.stringContaining('Xona serverga saqlanmadi'), '4.2 3 4 3'])
    offline = false
    await press('Qayta urinish', 1000)
    expect([made(), walls('R1')]).toEqual([['R1'], '4.2 3 4 3'])
  })

  it('pressed offline with the room saved: the next one is begun at once, and made when the network is back', async () => {
    await open(WIZARD)
    await quickly(4200)
    await tick(500)
    offline = true
    await press(/Yangi xona qo/, 500)
    expect(screen.getByText('Shiftning balandligi?')).toBeInTheDocument()
    await press('Keyingi', 100)
    wallA(4600)
    offline = false
    await finish(100)
    await tick(2000)
    expect(made().map(walls)).toEqual(['4.2 3 4 3', '4.6 3 4 3'])
  })
})

describe('a draft resumed', () => {
  it.each(['the room was refused', 'the wizard was left before the room was sent'])('has the doors and windows entered (%s)', async (how) => {
    await open(WIZARD)
    await press('Keyingi')
    wallA(4200)
    door('A')
    refuseRoom = how === 'the room was refused'
    await tick(refuseRoom ? 3000 : 1000)
    refuseRoom = false
    await reopen(WIZARD)
    await press('Davom etish')
    expect(onScreen()).toBe('4.2+eshik 3 4 3')
    await finish()
    await tick(1000)
    expect([made(), walls('R1'), drafts]).toEqual([['R1'], '4.2+eshik 3 4 3', {}])
  })

  it.each(['by way of the projects', 'by closing the app'])('is offered again when the question was left without an answer (%s)', async (how) => {
    const away = async () => { if (how === 'by closing the app') await reopen(WIZARD); else { await go('/projects'); await go(WIZARD); await tick(500) } }
    await open(WIZARD)
    await press('Keyingi')
    await press('Keyingi')
    wallA(7000)
    await tick(1000)
    await away()
    for (let i = 0; i < 2; i++) {
      expect([asked(), onScreen()]).toEqual([true, '7 3 4 3'])
      await tick(3000)
      await away()
    }
    await press('Davom etish')
    expect(screen.getByRole('heading', { name: 'B devor' })).toBeInTheDocument()
    await finish()
    await tick(1000)
    expect(walls('R1')).toBe('7 3 4 3')
  })
})

describe('a draft whose room is being made by the wizard left', () => {
  const leftAndBack = async () => {
    back.create = 5000
    await open(WIZARD)
    act(() => { fireEvent.change(screen.getByRole('combobox'), { target: { value: 'oshxona' } }) })
    await press('Keyingi')
    wallA(4200)
    await tick(2000)
    await go('/projects')
    await go(WIZARD)
    await tick(300)
    expect(asked()).toBe(true)
  }

  it('makes no room while the question is open, though that one is refused', async () => {
    refuseRoom = true
    await leftAndBack()
    await tick(3000) // its answer
    refuseRoom = false
    await tick(8000)
    expect([made(), asked()]).toEqual([[], true])
  })

  it('goes on as that room: its name and type are not sent again', async () => {
    await leftAndBack()
    await press('Davom etish')
    await finish()
    await tick(6000)
    expect([made(), rooms.R1.name, rooms.R1.room_type]).toEqual([['R1'], 'Oshxona', 'oshxona'])
    expect(patches.every(([, sent]) => !('name' in sent) && !('room_type' in sent))).toBe(true)
  })
})

describe('the room type picked after going back, with the room made already', () => {
  const pick = (type: string) => act(() => { fireEvent.change(screen.getByRole('combobox'), { target: { value: type } }) })
  const named = () => [rooms.R1.name, rooms.R1.room_type]

  it('is the room\'s at the results, and its name follows it', async () => {
    await open(WIZARD)
    await press('Keyingi')
    wallA(4200)
    await tick(2500)
    expect(named()).toEqual(['Xona', null])
    await press('Ortga')
    pick('oshxona')
    await finish(100)
    await tick(1000)
    expect([...named(), walls('R1')]).toEqual(['Oshxona', 'oshxona', '4.2 3 4 3'])
    await reopen('/studio/R1')
    expect(useRoomStore.getState()).toMatchObject({ roomType: 'oshxona', name: 'Oshxona' })
  })

  it('is sent though the wizard is left at that step', async () => {
    await open(WIZARD)
    await press('Keyingi')
    await tick(2500)
    await press('Ortga')
    pick('hammom')
    await tick(2000)
    expect([...named(), walls('R1')]).toEqual(['Hammom', 'hammom', '2.5 2 2.5 2'])
  })

  it('picked while the room is being made: the same', async () => {
    back.create = 3000
    await open(WIZARD)
    await press('Keyingi')
    wallA(4200)
    await tick(1700)
    await press('Ortga', 100)
    pick('oshxona')
    await tick(3500)
    await finish(100)
    await tick(1000)
    expect([...named(), useRoomStore.getState().name, made()]).toEqual(['Oshxona', 'oshxona', 'Oshxona', ['R1']])
  })

  it('picked while the room is being made, and another room is opened meanwhile: it is sent still', async () => {
    back.create = 6000
    await open(WIZARD)
    await press('Keyingi')
    wallA(4200)
    await tick(1700)
    await press('Ortga', 100)
    pick('oshxona')
    await tick(1700)
    await go('/studio/B')
    await tick(8000)
    expect([...named(), walls('R1'), rooms.B.name, rooms.B.room_type]).toEqual(['Oshxona', 'oshxona', '4.2 3 4 3', 'Zal', 'mehmonxona'])
  })

  it.each(['/studio/B', '/projects'])('picked while the room is being made, and it is named elsewhere before that is sent: that name stays (%s)', async (to) => {
    back.create = 6000
    await open(WIZARD)
    await press('Keyingi')
    wallA(4200)
    await tick(1700)
    await press('Ortga', 100)
    pick('oshxona')
    wallA(4500)
    await tick(1700)
    await go(to)
    rooms.R1 = { ...rooms.R1, name: 'Ovqatxona', updated_at: now(rooms.R1.updated_at) }
    await tick(8000)
    expect([...named(), walls('R1')]).toEqual(['Ovqatxona', null, '4.5 3 4 3'])
  })

  it('not picked again: a name given to the room since is not written over', async () => {
    await open(WIZARD)
    pick('oshxona')
    await press('Keyingi')
    await tick(2500)
    rooms.R1 = { ...rooms.R1, name: 'Ovqatxona' }
    await finish(100)
    await tick(1000)
    expect(named()).toEqual(['Ovqatxona', 'oshxona'])
    expect(patches.every(([, sent]) => !('name' in sent) && !('room_type' in sent))).toBe(true)
  })

  it('at the first step of a room not made yet, nothing is sent', async () => {
    await open(WIZARD)
    pick('oshxona')
    await tick(3000)
    expect(made()).toEqual([])
  })
})

// The check of PR #710: a door 90 m wide instead of 0.9 was refused each time, the alert blamed the internet, and the
// results had no way back to it.
describe('a room that the server does not take for its sizes', () => {
  const heading = (name: string) => screen.queryByRole('heading', { name }) !== null
  /** By a draft of an earlier version: the sheet does not let it through any more. */
  const wideDoor = (wall: string) => act(() => useRoomStore.getState().addElement(wall, { type: 'eshik', width: 90_000, height: 2050, sill_height: 0, position: 0 }))
  const next = () => screen.getByText<HTMLButtonElement>('Keyingi').closest('button')!

  it('the alert names the wall and not the internet, and "Ortga" leads to it: put right, the room is made', async () => {
    await open(WIZARD)
    await press('Keyingi')
    await press('Keyingi')
    await press('Keyingi')
    wideDoor('A') // a wall passed already
    await finish()
    await tick(500)
    expect(alert()).toContain('Xona serverga saqlanmadi')
    expect(alert()).toContain('A devor')
    expect(alert()).not.toContain('Internet')
    expect(screen.queryByText('Qayta urinish')).toBeNull() // it would be refused again
    await press(/Yangi xona qo/, 1000) // the room entered is not dropped for that
    expect([alert() ?? '', made()]).toEqual([expect.stringContaining('A devor'), []])
    await press('Ortga')
    expect([heading('A devor'), next().disabled]).toEqual([true, true])
    expect(screen.getByText(/Bu devordagi eshik yoki deraza/)).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByLabelText("O'chirish")) })
    expect(next().disabled).toBe(false)
    await finish()
    await tick(1000)
    expect([alert(), made(), walls('R1'), drafts]).toEqual([null, ['R1'], '4 3 4 3', {}])
  })

  it('a wall made too short for its door by hand: it is said there, and not gone on from', async () => {
    await open(WIZARD)
    await press('Keyingi')
    door('A')
    door('A')
    expect(next().disabled).toBe(false)
    wallA(1000)
    expect(next().disabled).toBe(true)
    wallA(4000)
    expect(next().disabled).toBe(false)
  })

  it('a scanned one is not held up, and is put right the same way', async () => {
    await open('/projects')
    await byScanning()
    wallA(600)
    await press('Keyingi')
    await tick(2500)
    expect(made()).toEqual(['R1']) // a new one is made to fit
    await finish(2000)
    expect(alert()).toContain('A devor')
    await press('Ortga')
    expect(heading('A devor')).toBe(true)
    wallA(3600)
    await finish()
    await tick(1000)
    expect([alert(), walls('R1')]).toEqual([null, '3.6+eshik 2.5 3.5 2.5'])
  })

  it('no wall is known to be wrong: "Ortga" leads to the last one', async () => {
    const real = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url, init) => (String(url).endsWith('/rooms') && init?.method === 'POST' ? json(422, {}) : real(url, init)))
    await open(WIZARD)
    await finish(100)
    await tick(500)
    expect(alert()).toContain("Server kiritilgan o'lchamlarni qabul qilmadi")
    await press('Ortga')
    expect(heading('D devor')).toBe(true)
  })

  it('the server was not reached: the internet is named as before, with both ways on', async () => {
    await open(WIZARD)
    await press('Keyingi', 100)
    offline = true
    await finish(100)
    await tick(500)
    expect(alert()).toContain('Internetni tekshirib')
    expect(screen.getByText('Qayta urinish')).toBeInTheDocument()
    await press('Ortga')
    expect(heading('D devor')).toBe(true)
    offline = false
    await finish()
    await tick(1000)
    expect([alert(), walls('R1')]).toEqual([null, '4 3 4 3'])
  })
})

// 710-5 of the check of PR #710: the box read 3.10 while the room was made 2.7 m high.
it.each(['in the same visit', 'after the app was closed'])('after a room 3.1 m high was open (%s): the exact height shown is the one the new room gets', async (when) => {
  await open('/studio/B')
  expect(useRoomStore.getState().ceilingHeight).toBe(3100)
  if (when === 'in the same visit') await go(WIZARD)
  else await reopen(WIZARD)
  await tick(500)
  expect(screen.getByLabelText<HTMLInputElement>('Aniq qiymat (m)').value).toBe('2.70')
  await finish()
  await tick(1000)
  expect(rooms.R1.ceiling_h).toBe(2.7)
})
