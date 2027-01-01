/**
 * Two rooms at random on the real studio page (the check of PR #705): edits, undo, the studio left and opened again,
 * directly or after the other room, with its saves still on their way, slow, lost and failed requests ("Qayta urinish"
 * pressed), answers that come long after the server took the save, the tab hidden, another device's saves, saves the
 * app asks for by itself, and the questions answered at any moment, the studio left before the other copy has come too.
 * Some rooms are made in the wizard, after the other one was edited or not, left for the projects or for the other room
 * with its saves, or the room itself, still on their way or waiting, opened again ("Davom etish": the server keeps its
 * draft), and edited in its studio meanwhile, the walls too. Whatever the order, once it is quiet again and the last
 * question is answered:
 *
 * 0. nothing of one room was ever sent as another's, no room is offered the other's edits, none is made twice, and
 *    none is saved with nothing edited in it (the saves the app asks for aside);
 * 1. every edit the person did not drop is on the server, and so is every change of the other device they did not
 *    choose to replace. (One the server never had is not offered back when another device saved after it, or a
 *    save whose answer was lost, one sent before the person dropped what it holds, or one of the wizard that was on its
 *    way as the edit was made: shouldOfferDraft in lib/roomDraft);
 * 2. the page shows what the server holds, and nothing is left unsaved or kept on the device;
 * 3. "changed on another device" is never asked about the person's own edits (a lost answer and dropped edits
 *    aside, and a room opened before the wizard's save of it was answered, after which the page cannot tell);
 * 4. wall A is as the person last entered it, in the wizard or in the studio, and no late save of the wizard changes one
 *    entered in the studio;
 * 5. with a good connection an edit on the screen is on the server in seconds, or the person is asked, and nothing stays
 *    unsaved without a word, whatever failed before.
 *
 * Not held against it, and only counted (`straight`): an edit not saved yet when the browser's back goes straight from
 * one room's studio to the other's. The page stays, and its next save is of the other room: the edit is offered back in
 * its own, but not if it was less than 0.4 s old, or if the answer to a save before it came while the other room loaded.
 * (And "changed on another device" may be asked about it then, and the other room saved with nothing edited in it.)
 *
 * Known, about once in 7,000: the same contents saved twice, seconds long each (edits restored while their first save
 * was on its way, or saves with no edit), and the room left and opened again before the second answer: the next edit
 * is asked about, as if another device had saved. Nothing is lost.
 * And the wizard, while it is open, saves its walls over any version, so the other device waits here until that is done;
 * a wall whose save failed on the wizard's screen, with no other after it, is lost once another room is opened.
 *
 * More of them by hand: `VITE_ROOM_RUNS=2000 npx vitest run leaveAndReturn.random`, from a seed on with
 * VITE_ROOM_SEED. A failure names its seed, and that seed runs the same each time (no real time goes in).
 */
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readRoomDraft } from '@/lib/roomDraft'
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

const RUNS = Number(import.meta.env.VITE_ROOM_RUNS ?? 30)
const FIRST = Number(import.meta.env.VITE_ROOM_SEED ?? 1)
let straightLost = 0
/** No draft's id comes twice, as on the server. */
let draftNo = 0

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

/** mulberry32 */
function dice(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32
  }
}

const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms) })
let watch = () => {}
const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 250) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 250)) })
    watch()
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Marks = Record<string, true>
type Walls = { walls: { length: number }[] }
type ServerRoom = { id: string; updated_at: string; geometry?: Walls; state: { name: string; designState: Marks } } & Record<string, unknown>
/** What was done to the room: e1, e2… the person's edits, x1, x2… the other device's; b1, b2… the person's in room B. */
const marks = (design: object | undefined) => Object.keys(design ?? {}).filter((k) => /^[bex]\d+$/.test(k)).sort()
type Id = 'A' | 'B'

async function run(seed: number) {
  const rnd = dice(seed)
  const pick = <T,>(of: T[]): T => of[Math.floor(rnd() * of.length)]
  const log: string[] = []
  const start = Date.now()
  const say = (what: string) => { log.push(`${((Date.now() - start) / 1000).toFixed(1)} ${what}`) }
  const fail = (why: string): never => { throw new Error(`seed ${seed}: ${why}\n${log.join('\n')}`) }

  let version = Date.now()
  const stamp = () => new Date((version = Math.max(version + 1, Date.now()))).toISOString()
  const fresh = (id: string): ServerRoom => ({
    id, apartment_id: 'apt', name: id, room_type: 'oshxona', updated_at: stamp(),
    state: { name: id, designState: {} }, length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5,
  })
  const rooms: Record<Id, ServerRoom> = { A: fresh('A'), B: fresh('B') }
  rooms.B.geometry = { walls: ['A', 'B', 'C', 'D'].map((id) => ({ id, length: 5.1, elements: [] })) }
  const byWizard = rnd() < 0.4
  const onServer = (id: Id = 'A') => marks(rooms[id].state.designState)
  /** What the person chose to be without, or took back. */
  const dropped = new Set<string>()
  /** "Keep my copy" pressed: it goes over the room as it is read then. */
  let replacing: Id | null = null
  /** Requests of the wizard not answered yet: sent while it was open, and after. */
  let wizard = 0
  let late = 0
  const drafts: Record<string, object> = {}
  /** The room of the wizard is on the server. */
  let made = !byWizard
  /** Wall A as last entered, or chosen with a copy. Not known: the other device's copy was, or its save failed in the wizard. */
  let wall = 4
  let wallSure = byWizard
  /** The one entered last as a copy was chosen: if the wizard has not sent it yet, it goes after that. */
  let wallToCome = 0
  /** The walls entered in the studio, in the order of the edits. */
  const studioWalls: number[] = []
  /** Edited by the person, or saved because the app asked for it. */
  const touched = new Set<Id>(byWizard ? ['A'] : [])
  /** One room's contents in what was sent for the other. */
  let mixed = ''
  const check = (id: Id, { geometry, state }: { geometry?: Walls; state?: { designState?: object } }) => {
    const of = marks(state?.designState)
    const walls = geometry?.walls[0].length
    if (state && !touched.has(id)) mixed ||= `${id} was saved with nothing edited in it`
    if (id === 'A' ? walls === 5.1 || of.some((m) => m.startsWith('b')) : (walls ?? 5.1) !== 5.1 || of.some((m) => !m.startsWith('b')))
      mixed ||= `${id} was sent the contents of the other room: [${of.join(' ')}] ${walls}`
  }
  /** Not saved yet when the browser went straight to the other room. */
  const straight = new Set<string>()
  /** The page cannot tell its own edits from another device's after these. */
  let unsure = false
  let good = false
  /** On the server at some time. */
  const taken = new Set<string>()
  const editedAt: Record<string, number> = {}
  const theirsAt: Record<Id, number> = { A: 0, B: 0 }
  /** Made while a late save of the wizard was on its way: as with another device's, one the server never had is not offered. */
  const crossed = new Set<string>()
  /** The browser went straight from this room to the one on the page. */
  let straightFrom: Id | null = null
  /** Rooms whose last save failed, for all the page knows. */
  const failing = new Set<Id>()

  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = new URL(String(url), 'http://x').pathname.replace(/^.*\/api\/v1/, '')
    if (path.startsWith('/draft-rooms')) {
      const id = init.method === 'POST' ? `draft${++draftNo}` : path.split('/')[2]
      if (init.method === 'POST') drafts[id] = {}
      if (!init.method || init.method === 'GET') await sleep(pick([20, 300, 2000]))
      if (!drafts[id]) return json(404, {})
      if (init.method === 'PATCH') drafts[id] = JSON.parse(String(init.body)).state
      const state = drafts[id]
      if (init.method === 'DELETE') delete drafts[id]
      return json(200, { id, state })
    }
    if (init.method === 'POST' && path.endsWith('/apartments/apt/rooms')) {
      const sent = JSON.parse(String(init.body))
      check('A', sent)
      if (made) mixed ||= 'the room was made twice'
      rooms.A = { ...rooms.A, ...sent, updated_at: stamp() }
      made = true
      say('the room is made')
      const said = rooms.A
      wizard++
      await sleep(pick([20, 1500, 4000]))
      wizard--
      return json(201, said)
    }
    const id = /\/rooms\/([AB])$/.exec(path)?.[1] as Id | undefined
    if (!id) return json(200, [])
    if (init.method === 'PATCH' && !String(init.body).includes('"state"')) {
      const guarded = String(init.body).includes('"expected_updated_at"')
      if (guarded) late++
      else wizard++
      try { return await saved(id, init) } finally { if (guarded) late--; else wizard-- }
    }
    return saved(id, init)
  })
  const saved = async (id: Id, init: RequestInit): Promise<Response> => {
    if (init.method !== 'PATCH') {
      await sleep(good ? 20 : pick([20, 20, 300, 2000]))
      const read = rooms[id]
      if (id === replacing) { marks(read.state.designState).filter((m) => m.startsWith('x')).forEach((m) => dropped.add(m)); replacing = null }
      await sleep(good ? 20 : pick([20, 300, 1500]))
      return json(200, read)
    }
    const body = JSON.parse(String(init.body)) as { expected_updated_at?: string; geometry?: Walls; state?: ServerRoom['state'] }
    const sent = body.state ? marks(body.state.designState).join(' ') : 'the walls'
    check(id, body)
    const luck = good ? 1 : rnd()
    const begun = Date.now()
    say(`${id} save [${sent}]${init.keepalive ? ' keepalive' : ''}`)
    await sleep(good ? 50 : pick([50, 600, 2500, 7000]))
    const failed = (taken = false) => {
      failing.add(id)
      if (!taken && !body.state && at().startsWith('/wizard')) wallSure = false
      if (straightFrom === id) touched.add(room()) // the page takes it for its own, and saves the room it shows
    }
    if (luck < 0.08) { failed(); say(`${id} save [${sent}] lost`); throw new TypeError('Failed to fetch') }
    if (luck > 0.14 && luck < 0.24) { failed(); say(`${id} save [${sent}] failed`); return json(500, {}) }
    const ok = !body.expected_updated_at || body.expected_updated_at === rooms[id].updated_at
    const [was, now] = [rooms[id].geometry?.walls[0].length ?? 0, body.geometry?.walls[0].length ?? 0]
    if (ok && !body.state && studioWalls.includes(was) && now !== was && studioWalls.indexOf(now) < studioWalls.indexOf(was))
      mixed ||= `a late save of the wizard put wall A back from ${was} to ${now}`
    if (ok && byWizard && id === 'A') {
      if (now === wall) wallSure = true
      else if (marks(body.state?.designState).some((m) => dropped.has(m))) wallSure = false // sent before it was dropped (1)
      if (!body.state) Object.keys(editedAt).filter((m) => m[0] === 'e' && editedAt[m] >= begun).forEach((m) => crossed.add(m))
    }
    if (!ok) failed()
    if (ok) rooms[id] = { ...rooms[id], geometry: body.geometry, state: body.state ?? rooms[id].state, updated_at: stamp() }
    if (ok) marks(body.state?.designState).forEach((m) => taken.add(m))
    if (ok && marks(body.state?.designState).some((m) => dropped.has(m))) theirsAt[id] = Date.now()
    say(`${id} save [${sent}] ${ok ? 'taken' : 'refused'}`)
    const said = rooms[id]
    await sleep(good ? 20 : pick([20, 300, 4000]))
    if (luck < 0.14) {
      say(`${id} save [${sent}] answer lost`)
      // For all the page knows another device saved then: an edit made before it may not be offered back (1).
      failed(ok)
      if (ok) { unsure = true; theirsAt[id] = Date.now() }
      throw new TypeError('Failed to fetch')
    }
    if (ok) failing.delete(id)
    return ok ? json(200, said) : json(409, { detail: 'changed' })
  }

  localStorage.clear()
  act(() => useRoomStore.getState().resetRoom())
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } })
  /** The 3D page asks for a save by itself too, with nothing edited (useLayoutPosBackfill), as do the room list
   *  and the AI builder at any moment. */
  let ask = async () => {}
  const save = () => { touched.add(room()); return ask() }
  const Scene = () => {
    const { onSave, roomReady } = useOutletContext<{ onSave: () => Promise<void>; roomReady: boolean }>()
    ask = onSave
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening, as there
    useEffect(() => { if (roomReady && rnd() < 0.3) { say('a save asked for on opening'); void save() } }, [roomReady])
    return <p>scene</p>
  }
  const router = createMemoryRouter([
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <Scene /> }] },
    { path: '/projects', element: <p>loyihalar</p> },
    { path: '/wizard', element: <WizardPage /> },
  ], { initialEntries: [!byWizard ? '/studio/A' : rnd() < 0.5 ? '/wizard?apartmentId=apt' : '/studio/B'] })
  const page = render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
  const at = () => router.state.location.pathname
  const shown = () => marks(useRoomStore.getState().designState)
  const room = () => at().slice(-1) as Id
  const inStudio = () => at().startsWith('/studio/') && useRoomStore.getState().roomId === room() && !!screen.queryByText('scene')
  const inDraft = (id: Id = 'A') => marks((readRoomDraft('u1', id)?.payload.state as { designState?: object } | undefined)?.designState)

  const wallShown = () => useRoomStore.getState().geometry.walls[0].length / 1000
  const drop = (all: string[], but: string[]) => all.filter((m) => !but.includes(m)).forEach((m) => dropped.add(m))
  const edits: Record<Id, number> = { A: 0, B: 0 }
  let theirs = 0

  const asked = () => (screen.queryByTestId('room-conflict') ? 'conflict' as const : screen.queryByTestId('room-draft-offer') ? 'draft' as const : null)
  const look = () => {
    if (mixed) fail(mixed)
    if (at().startsWith('/studio') && asked() === 'conflict' && !(theirs && room() === 'A') && !unsure) fail('asked about the person\'s own edits')
    watch()
    if (foreign) fail(foreign)
  }
  /** The edits kept on the device, as last seen there. (Saved meanwhile, perhaps, with the question about them still open.) */
  const kept: Record<Id, string[]> = { A: [], B: [] }
  const offered: Record<Id, boolean> = { A: false, B: false }
  let foreign = ''
  watch = () => {
    for (const id of ['A', 'B'] as const) if (inDraft(id).length) kept[id] = inDraft(id)
    if (!at().startsWith('/studio') || asked() !== 'draft') return
    if (readRoomDraft('u1', room())) offered[room()] = true
    else if (!offered[room()] && !kept[room()].length) foreign ||= `offered the edits of another room in ${room()}`
  }
  const press = async (label: string) => { say(label); fireEvent.click(screen.getByText(label)); await tick(50) }
  const reply = async (keep: boolean) => {
    const id = room()
    touched.add(id)
    if (id === 'A' && !keep) wallSure = false
    if (asked() === 'draft') {
      if (keep) { drop(marks((queryClient.getQueryData(['room', id]) as ServerRoom).state.designState), inDraft(id).length ? inDraft(id) : kept[id]); await press('Tiklash') }
      else { drop(inDraft(id), []); unsure = true; await press('Serverdagi nusxani qoldirish') }
    } else if (keep) { drop(onServer(id), shown()); replacing = id; await press('Mening nusxamni saqlash (ustiga yozish)') }
    else { drop(shown(), onServer(id)); await press('Boshqa qurilmadagi nusxani ochish') }
    if (id === 'A' && keep) { if (wall !== wallShown()) wallToCome = wall; wall = wallShown() }
  }

  /** From one room to the other by way of the projects: the studio's own buttons save first. */
  const go = async (to: string) => {
    say(to)
    if (to === '/studio/A' && (wizard || late || (byWizard && rooms.A.geometry?.walls[0].length !== wall))) unsure = true
    // By the browser's back and forward the page itself stays.
    if (at().startsWith('/studio') && to.startsWith('/studio') && rnd() < 0.8) { await act(() => router.navigate('/projects')); await tick(20) }
    if (at().startsWith('/studio') && at() !== to && to.startsWith('/studio')) {
      const unsaved = shown().filter((m) => !onServer(room()).includes(m))
      unsaved.forEach((m) => straight.add(m))
      if (unsaved.length || useRoomStore.getState().isDirty) { unsure = true; touched.add(to.slice(-1) as Id) }
    }
    if (at().startsWith('/studio') && to.startsWith('/studio') && failing.has(room())) touched.add(to.slice(-1) as Id)
    straightFrom = at().startsWith('/studio') && to.startsWith('/studio') && at() !== to ? room() : null
    await act(() => router.navigate(to))
    watch()
    const leave = screen.queryByText('Saqlamasdan chiqish')
    if (leave) { say('without saving'); await act(async () => { fireEvent.click(leave) }) }
  }
  const edit = () => {
    const mark = room() === 'A' ? `e${++edits.A}` : `b${++edits.B}`
    say(`edit ${mark} on [${shown().join(' ')}]`)
    editedAt[mark] = Date.now()
    touched.add(room())
    act(() => useRoomStore.getState().setDesignState({ [mark]: true } as never))
    if (byWizard && room() === 'A' && rnd() < 0.3) {
      wall = 4.5 + studioWalls.push(0) / 100
      studioWalls[studioWalls.length - 1] = wall
      say(`wall A is ${wall}`)
      act(() => useRoomStore.getState().setWallLength('A', Math.round(wall * 1000)))
    }
    return mark
  }

  const undo = () => {
    const button = screen.queryByLabelText<HTMLButtonElement>('Bekor qilish')
    if (!button || button.disabled) return
    const [was, wallWas] = [shown(), wallShown()]
    fireEvent.click(button)
    say(`undo: [${was.join(' ')}] to [${shown().join(' ')}]`)
    drop(was, shown())
    shown().forEach((m) => { if (!was.includes(m)) dropped.delete(m) })
    if (room() === 'A' && wallShown() !== wallWas) wall = wallShown()
  }

  if (byWizard) {
    if (at() === '/studio/B') {
      await tick(4000)
      for (let i = pick([1, 2]); i > 0; i--) { if (inStudio() && !asked()) edit(); await tick(pick([500, 2500])) }
      await go('/projects')
      await go('/wizard?apartmentId=apt')
    }
    await tick(1000)
    expect(drafts).not.toEqual({}) // else "Davom etish" never comes
    fireEvent.click(screen.getByText('Keyingi'))
    await tick(1750)
    const walls = async (times: number) => {
      for (; times > 0; times--) {
        wall = Math.round(10 * wall + 1) / 10
        say(`wall A is ${wall} in the wizard`)
        act(() => useRoomStore.getState().setWallLength('A', Math.round(wall * 1000)))
        await tick(pick([1750, 1750, 4000]))
      }
    }
    await walls(pick([0, 1, 1, 2]))
    if (rnd() < 0.3) {
      await go(pick(['/projects', '/studio/B']))
      await tick(pick([0, 500, 2500]))
      await go('/projects')
      await go('/wizard?apartmentId=apt')
      await tick(pick([500, 2500]))
      if (screen.queryByText('Davom etish')) {
        say('Davom etish')
        fireEvent.click(screen.getByText('Davom etish'))
        await tick(300)
        await walls(pick([0, 1, 1, 2]))
      }
    }
    await go(pick(['/projects', '/studio/B']))
    await tick(pick([0, 500, 1500, 3000]))
    if (inStudio() && !asked() && rnd() < 0.5) { edit(); await tick(pick([100, 1500, 3000])) }
    if (rnd() < 0.7) {
      await go('/studio/A')
      await tick(pick([0, 300, 3000]))
      if (rnd() < 0.5 && inStudio() && !asked()) { undo(); await tick(pick([100, 500])); undo() }
    }
  } else await tick(4000)
  for (let i = 0; i < 16; i++) {
    look()
    const what = rnd()
    if (asked()) {
      if (what < 0.5) await reply(rnd() < 0.6)
      else if (what < 0.75) await go(pick(['/projects', '/studio/B']))
    } else if (what < 0.42) {
      const again = screen.queryByText('Qayta urinish')
      if (inStudio() && again && rnd() < 0.6) { say('Qayta urinish'); await act(async () => { fireEvent.click(again) }) }
      else if (inStudio()) { if (rnd() < 0.15) undo(); else edit() }
    } else if (what < 0.8) {
      const to = pick(['/projects', '/studio/B', '/studio/A', '/studio/A'])
      if (to !== at()) await go(to)
    } else if (what < 0.86) {
      if (wizard || !made) continue
      const mark = `x${++theirs}`
      say(`the other device: ${mark}`)
      theirsAt.A = Date.now()
      if (rooms.A.geometry?.walls[0].length !== wall) wallSure = false // as with the edits (1)
      taken.add(mark)
      rooms.A = { ...rooms.A, state: { ...rooms.A.state, designState: { ...rooms.A.state.designState, [mark]: true } }, updated_at: stamp() }
    } else if (what < 0.92) {
      say('hidden')
      act(() => { window.dispatchEvent(new Event('pagehide')) })
    } else if (screen.queryByText('scene')) {
      say('a save asked for')
      await act(async () => { void save() })
    }
    await tick(pick([0, 100, 500, 1500, 2500, 4500]))
  }

  good = true
  say('quiet')
  if (at() !== '/studio/A') await go('/studio/A')
  await tick(45_000) // a save that failed is tried again after 30 s
  for (let i = 0; i < 5 && asked(); i++) { look(); await reply(true); await tick(6000) }
  look()
  const unsent = [...shown().filter((m) => !onServer().includes(m)), ...onServer().filter((m) => m[0] !== 'x' && !shown().includes(m))]
  if (useRoomStore.getState().isDirty && unsent.length && !unsent.some((m) => straight.has(m))) fail(`unsaved without a word: [${shown().join(' ')}], the server has [${onServer().join(' ')}]`)
  const last = edit()
  await tick(6000)
  if (!onServer().includes(last) && !asked()) fail(`the page does not save: ${last}`)
  for (let i = 0; i < 5 && asked(); i++) { look(); await reply(true); await tick(6000) }
  // The room as another visit finds it: read from the server, not from memory.
  await go('/studio/B')
  await tick(3000)
  for (let i = 0; i < 5 && asked(); i++) { look(); await reply(true); await tick(6000) }
  await tick(3000)
  queryClient.removeQueries({ queryKey: ['room', 'A'] })
  await go('/studio/A')
  await tick(3000)
  for (let i = 0; i < 5 && asked(); i++) { look(); await reply(true); await tick(6000) }
  await tick(35_000)

  say(`the end: server [${onServer().join(' ')}] page [${shown().join(' ')}] draft [${inDraft().join(' ')}]`)
  if (asked()) fail(`still asking: ${asked()}`)
  look()
  const all = (mark: string, n: number) => Array.from({ length: n }, (_, i) => `${mark}${i + 1}`)
  const missing = (id: Id, of: string[]) => of.filter((m) => !dropped.has(m) && !onServer(id).includes(m) && (taken.has(m) || (theirsAt[id] < editedAt[m] && !crossed.has(m))))
  const lost = [...missing('A', [...all('e', edits.A), ...all('x', theirs)]), ...missing('B', all('b', edits.B))]
  if (lost.some((m) => !straight.has(m))) fail(`lost without a word: ${lost.join(' ')}`)
  straightLost += lost.length ? 1 : 0
  if (useRoomStore.getState().isDirty || shown().join() !== onServer().join()) fail('the page and the server differ')
  if (byWizard && useRoomStore.getState().geometry.walls[0].length !== Math.round(rooms.A.geometry!.walls[0].length * 1000)) fail('the walls differ')
  if (wallSure && ![wall, wallToCome].includes(rooms.A.geometry!.walls[0].length)) fail(`wall A is ${rooms.A.geometry!.walls[0].length} m, not ${wall}`)
  if (readRoomDraft('u1', 'A') || readRoomDraft('u1', 'B')) fail('a draft is left')
  watch = () => {}
  page.unmount()
  queryClient.clear()
  await tick(1000)
}

it(`${RUNS} random orders of edits, leaving, opening again and saves`, async () => {
  const failed: string[] = []
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
    try { await run(seed) } catch (e) { watch = () => {}; failed.push((e as Error).message); cleanup(); await tick(60_000) }
  }
  if (import.meta.env.VITE_ROOM_ALL) console.log(`straight: ${straightLost}`)
  if (import.meta.env.VITE_ROOM_ALL) for (const f of failed) console.log(import.meta.env.VITE_ROOM_ALL === '2' ? `${f}\n` : f.split('\n')[0])
  expect(failed.length, `${failed.length} of ${RUNS} failed. The first:\n${failed[0]}`).toBe(0)
}, 60_000 + RUNS * 5000)
