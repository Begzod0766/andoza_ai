/**
 * One room at random on the real studio page (the check of PR #705): edits, the studio left and opened again,
 * directly or after another room, with its saves still on their way, slow and lost requests, answers that come
 * long after the server took the save, the tab hidden, another device's saves, saves the app asks for by itself, and
 * the questions answered at any moment, the studio left before the other copy has come too. Some rooms are made in
 * the wizard, and opened from the projects with its saves still on their way. Whatever the order, once it is quiet again and the last question is answered:
 *
 * 1. every edit the person did not drop is on the server, and so is every change of the other device they did not
 *    choose to replace. (One the server never had is not offered back when another device saved after it, or a
 *    save of this page whose answer was lost: shouldOfferDraft in lib/roomDraft);
 * 2. the page shows what the server holds, and nothing is left unsaved or kept on the device;
 * 3. "changed on another device" is never asked about the person's own edits (a lost answer and dropped edits
 *    aside, and a room opened before the wizard's save of it was answered, after which the page cannot tell);
 * 4. with a good connection an edit on the screen is on the server in seconds, or the person is asked.
 *
 * Known, about once in 7,000: the same contents saved twice, seconds long each (edits restored while their first save
 * was on its way, or saves with no edit), and the room left and opened again before the second answer: the next edit
 * is asked about, as if another device had saved. Nothing is lost.
 * And the wizard saves its walls over any version, so the other device waits here until it is done.
 *
 * More of them by hand: `VITE_ROOM_RUNS=2000 npx vitest run leaveAndReturn.random`, from a seed on with
 * VITE_ROOM_SEED. A failure names its seed.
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

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })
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
const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 250) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 250)) })
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Marks = Record<string, true>
type Walls = { walls: { length: number }[] }
type ServerRoom = { id: string; updated_at: string; geometry?: Walls; state: { name: string; designState: Marks } } & Record<string, unknown>
/** What was done to the room: e1, e2… the person's edits, x1, x2… the other device's. */
const marks = (design: object | undefined) => Object.keys(design ?? {}).filter((k) => /^[ex]\d+$/.test(k)).sort()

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
  const rooms: Record<string, ServerRoom> = { A: fresh('A'), B: fresh('B') }
  const byWizard = rnd() < 0.3
  const onServer = () => marks(rooms.A.state.designState)
  /** What the person chose to be without. */
  const dropped = new Set<string>()
  /** "Keep my copy" pressed: it goes over the room as it is read then. */
  let replacing = false
  /** Requests of the wizard not answered yet. */
  let wizard = 0
  /** The page cannot tell its own edits from another device's after these. */
  let unsure = false
  let good = false
  /** On the server at some time. */
  const taken = new Set<string>()
  const editedAt: Record<string, number> = {}
  let theirsAt = 0

  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = new URL(String(url), 'http://x').pathname
    if (path.includes('/draft-rooms')) return json(200, { id: 'draft', state: {} })
    if (init.method === 'POST' && path.endsWith('/apartments/apt/rooms')) {
      rooms.A = { ...rooms.A, ...JSON.parse(String(init.body)), updated_at: stamp() }
      say('the room is made')
      const said = rooms.A
      wizard++
      await sleep(pick([20, 1500, 4000]))
      wizard--
      return json(201, said)
    }
    const id = /\/rooms\/([AB])$/.exec(path)?.[1]
    if (!id) return json(200, [])
    if (init.method === 'PATCH' && !String(init.body).includes('"state"')) {
      wizard++
      try { return await saved(id, init) } finally { wizard-- }
    }
    return saved(id, init)
  })
  const saved = async (id: string, init: RequestInit): Promise<Response> => {
    if (init.method !== 'PATCH') {
      await sleep(good ? 20 : pick([20, 20, 300, 2000]))
      const read = rooms[id]
      if (id === 'A' && replacing) marks(read.state.designState).filter((m) => m.startsWith('x')).forEach((m) => dropped.add(m))
      if (id === 'A') replacing = false
      await sleep(good ? 20 : pick([20, 300, 1500]))
      return json(200, read)
    }
    const body = JSON.parse(String(init.body)) as { expected_updated_at?: string; geometry?: Walls; state?: ServerRoom['state'] }
    const sent = body.state ? marks(body.state.designState).join(' ') : 'the walls'
    const luck = good ? 1 : rnd()
    say(`${id} save [${sent}]${init.keepalive ? ' keepalive' : ''}`)
    await sleep(good ? 50 : pick([50, 600, 2500, 7000]))
    if (luck < 0.08) { say(`${id} save [${sent}] lost`); throw new TypeError('Failed to fetch') }
    const ok = !body.expected_updated_at || body.expected_updated_at === rooms[id].updated_at
    if (ok) rooms[id] = { ...rooms[id], geometry: body.geometry, state: body.state ?? rooms[id].state, updated_at: stamp() }
    if (ok) marks(body.state?.designState).forEach((m) => taken.add(m))
    say(`${id} save [${sent}] ${ok ? 'taken' : 'refused'}`)
    const said = rooms[id]
    await sleep(good ? 20 : pick([20, 300, 4000]))
    if (luck < 0.14) {
      say(`${id} save [${sent}] answer lost`)
      // For all the page knows another device saved then: an edit made before it may not be offered back (1).
      if (ok) { unsure = true; theirsAt = Date.now() }
      throw new TypeError('Failed to fetch')
    }
    return ok ? json(200, said) : json(409, { detail: 'changed' })
  }

  localStorage.clear()
  act(() => useRoomStore.getState().resetRoom())
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } })
  /** The 3D page asks for a save by itself too, with nothing edited (useLayoutPosBackfill), as do the room list
   *  and the AI builder at any moment. */
  let save = async () => {}
  const Scene = () => {
    const { onSave, roomReady } = useOutletContext<{ onSave: () => Promise<void>; roomReady: boolean }>()
    save = onSave
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening, as there
    useEffect(() => { if (roomReady && rnd() < 0.3) { say('a save asked for on opening'); void onSave() } }, [roomReady])
    return <p>scene</p>
  }
  const router = createMemoryRouter([
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <Scene /> }] },
    { path: '/projects', element: <p>loyihalar</p> },
    { path: '/wizard', element: <WizardPage /> },
  ], { initialEntries: [byWizard ? '/wizard?apartmentId=apt' : '/studio/A'] })
  const page = render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
  const at = () => router.state.location.pathname
  const shown = () => marks(useRoomStore.getState().designState)
  const inDraft = () => marks((readRoomDraft('u1', 'A')?.payload.state as { designState?: object } | undefined)?.designState)

  const drop = (all: string[], but: string[]) => all.filter((m) => !but.includes(m)).forEach((m) => dropped.add(m))
  let edits = 0
  let theirs = 0

  const asked = () => (screen.queryByTestId('room-conflict') ? 'conflict' as const : screen.queryByTestId('room-draft-offer') ? 'draft' as const : null)
  const look = () => {
    if (at() === '/studio/A' && asked() === 'conflict' && !theirs && !unsure) fail('asked about the person\'s own edits')
  }
  const press = async (label: string) => { say(label); fireEvent.click(screen.getByText(label)); await tick(50) }
  const reply = async (keep: boolean) => {
    if (asked() === 'draft') {
      if (keep) { drop(marks((queryClient.getQueryData(['room', 'A']) as ServerRoom).state.designState), inDraft()); await press('Tiklash') }
      else { drop(inDraft(), []); unsure = true; await press('Serverdagi nusxani qoldirish') }
    } else if (keep) { drop(onServer(), shown()); replacing = true; await press('Mening nusxamni saqlash (ustiga yozish)') }
    else { drop(shown(), onServer()); await press('Boshqa qurilmadagi nusxani ochish') }
  }

  /** From one room to the other by way of the projects: the studio's own buttons save first. */
  const go = async (to: string) => {
    say(to)
    if (to === '/studio/A' && wizard) unsure = true
    if (at().startsWith('/studio') && to.startsWith('/studio')) { await act(() => router.navigate('/projects')); await tick(20) }
    await act(() => router.navigate(to))
    const leave = screen.queryByText('Saqlamasdan chiqish')
    if (leave) { say('without saving'); await act(async () => { fireEvent.click(leave) }) }
  }
  const edit = () => {
    const mark = `e${++edits}`
    say(`edit ${mark} on [${shown().join(' ')}]`)
    editedAt[mark] = Date.now()
    act(() => useRoomStore.getState().setDesignState({ [mark]: true } as never))
    return mark
  }

  if (byWizard) {
    await tick(1000)
    fireEvent.click(screen.getByText('Keyingi'))
    await tick(1750)
    for (let i = pick([0, 1, 1, 2]); i > 0; i--) {
      act(() => useRoomStore.getState().setWallLength('A', 4000 + 100 * i))
      await tick(pick([1750, 1750, 4000]))
    }
    await go('/projects')
    await tick(pick([0, 500, 1500]))
    await go('/studio/A')
  } else await tick(4000)
  for (let i = 0; i < 16; i++) {
    look()
    const what = rnd()
    if (asked()) {
      if (what < 0.5) await reply(rnd() < 0.6)
      else if (what < 0.75) await go(pick(['/projects', '/studio/B']))
    } else if (what < 0.42) {
      if (at() === '/studio/A' && useRoomStore.getState().roomId === 'A' && screen.queryByText('scene')) {
        edit()
      }
    } else if (what < 0.8) {
      const to = pick(['/projects', '/studio/B', '/studio/A', '/studio/A'])
      if (to !== at()) await go(to)
    } else if (what < 0.86) {
      if (wizard) continue
      const mark = `x${++theirs}`
      say(`the other device: ${mark}`)
      theirsAt = Date.now()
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
  await tick(12_000)
  for (let i = 0; i < 5 && asked(); i++) { look(); await reply(true); await tick(6000) }
  const last = edit()
  await tick(6000)
  if (!onServer().includes(last) && !asked()) fail(`the page does not save: ${last}`)
  for (let i = 0; i < 5 && asked(); i++) { look(); await reply(true); await tick(6000) }
  // The room as another visit finds it: read from the server, not from memory.
  await go('/studio/B')
  await tick(3000)
  queryClient.removeQueries({ queryKey: ['room', 'A'] })
  await go('/studio/A')
  await tick(3000)
  for (let i = 0; i < 5 && asked(); i++) { look(); await reply(true); await tick(6000) }
  await tick(35_000)

  say(`the end: server [${onServer().join(' ')}] page [${shown().join(' ')}] draft [${inDraft().join(' ')}]`)
  if (asked()) fail(`still asking: ${asked()}`)
  const all = [...Array.from({ length: edits }, (_, i) => `e${i + 1}`), ...Array.from({ length: theirs }, (_, i) => `x${i + 1}`)]
  const lost = all.filter((m) => !dropped.has(m) && !onServer().includes(m) && (taken.has(m) || theirsAt < editedAt[m]))
  if (lost.length) fail(`lost without a word: ${lost.join(' ')}`)
  if (useRoomStore.getState().isDirty || shown().join() !== onServer().join()) fail('the page and the server differ')
  if (byWizard && useRoomStore.getState().geometry.walls[0].length !== Math.round(rooms.A.geometry!.walls[0].length * 1000)) fail('the walls differ')
  if (readRoomDraft('u1', 'A')) fail('a draft is left')
  page.unmount()
  queryClient.clear()
  await tick(1000)
}

it(`${RUNS} random orders of edits, leaving, opening again and saves`, async () => {
  const failed: string[] = []
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
    try { await run(seed) } catch (e) { failed.push((e as Error).message); cleanup(); await tick(60_000) }
  }
  if (import.meta.env.VITE_ROOM_ALL) for (const f of failed) console.log(import.meta.env.VITE_ROOM_ALL === '2' ? `${f}\n` : f.split('\n')[0])
  expect(failed.length, `${failed.length} of ${RUNS} failed. The first:\n${failed[0]}`).toBe(0)
}, 60_000 + RUNS * 5000)
