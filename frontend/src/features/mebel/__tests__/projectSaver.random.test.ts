import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import { FakeMebelServer } from '@/pages/mebel/fakeMebelServer'
import { getMebelProject, type MebelProject } from '@/lib/api'
import { sameProject } from '../openProject'
import { createProjectSaver, type ProjectSaver } from '../projectSaver'
import { clearMebelDraft, readMebelDrafts } from '../projectDraft'

/*
 * One page and one other device at random: sizes typed, the server asked for its version, saves from
 * the other device (new sizes, and the former one put back), slow, lost and hanging requests, the page
 * killed and its edits restored, the question answered at any moment. Whatever the order:
 *
 * 1. "saved" means the version the page goes by holds what the page shows;
 * 2. nothing the other device saved is replaced before the person has seen it;
 * 3. the question is never open while a save of this page is on its way;
 * 4. when it is quiet again the page and the server hold the same.
 *
 * More of them by hand: `VITE_MEBEL_RUNS=20000 npx vitest run projectSaver.random`, from a seed on
 * with VITE_MEBEL_SEED. A failure names its seed.
 */
const RUNS = Number(import.meta.env.VITE_MEBEL_RUNS ?? 200)
const FIRST = Number(import.meta.env.VITE_MEBEL_SEED ?? 1)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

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
const widthOf = (p: { data: FurnitureProject }) => p.data.cabinets[0].width

async function run(seed: number) {
  const rnd = dice(seed)
  const chance = (p: number) => rnd() < p
  const log: string[] = []
  const say = (what: string) => { log.push(what) }
  const fail = (why: string) => { throw new Error(`seed ${seed}: ${why}\n${log.join('\n')}`) }

  localStorage.clear()
  const server = new FakeMebelServer()
  const base = newProject('Oshxona')
  const wide = (w: number): FurnitureProject => ({ ...base, cabinets: [{ ...base.cabinets[0], width: w }] })
  server.add('p1', base)
  const row = () => server.rows.get('p1')!

  /** Every version the server has held. `seen`: the person knows of it (or it is this page's own). */
  const history = [{ at: row().updated_at, width: 600, own: false, seen: true }]
  const at = (v: string | null) => history.find((h) => h.at === v)
  const last = () => history[history.length - 1]
  /** The person sees the copy of that version; saving it again unchanged makes nothing new to see. */
  const see = (v: string | null | undefined) => {
    for (let i = history.findIndex((h) => h.at === v), w = history[i].width; history[i]?.width === w; i++) history[i].seen = true
  }

  let unseen: string | null = null
  server.onLanded = ({ updated_at }) => {
    const before = last()
    say(`  server: ${server.width('p1')} from the page, over ${before.width}`)
    if (!before.seen) unseen ??= `the other device's ${before.width} was replaced unseen`
    history.push({ at: updated_at, width: server.width('p1'), own: true, seen: true })
  }

  let quiet = false
  let life = 0
  let onTheWay = 0
  const net = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const mine = life
    const isSave = init.method === 'PUT'
    const slow = () => sleep(quiet ? 10 : chance(0.7) ? rnd() * 400 : rnd() * 5000)
    const fate = quiet || chance(0.75) ? 'ok' : chance(0.4) ? 'lost' : chance(0.7) ? 'unanswered' : 'hangs'
    if (isSave) onTheWay += 1
    const trip = async () => {
      await (fate === 'hangs' ? sleep(rnd() * 60_000) : slow())
      if (fate === 'lost') throw new TypeError('Failed to fetch')
      const answered = await server.fetch(input, init)
      await slow()
      if (fate === 'unanswered') throw new TypeError('Failed to fetch')
      return answered
    }
    const givenUp = new Promise<never>((_, no) => { init.signal?.addEventListener('abort', () => no(new TypeError('aborted'))) })
    try {
      return await Promise.race([trip(), givenUp])
    } finally {
      // A page that was killed hears of nothing any more.
      if (mine !== life) await new Promise(() => {})
      if (isSave) onTheWay -= 1
    }
  }
  vi.stubGlobal('fetch', net)

  let saver: ProjectSaver
  let shown = 0
  /** The server's copy they kept when they dropped their own edits. The dropped save may land late all
   *  the same: whoever puts that copy back then replaces nothing they have not seen. */
  let chosen: number | null = null
  let typed = 1000
  let others = 5000

  const check = () => {
    if (unseen) fail(unseen)
    if (onTheWay > 0 && saver.conflict()) fail('the question is open while a save is on its way')
    if (saver.state() === 'saved' && at(saver.version())?.width !== shown) fail(`says saved with ${shown} on screen, version ${at(saver.version())?.width}`)
  }
  const wait = async (ms: number) => {
    const slice = quiet ? 1000 : 50
    for (let left = ms; left > 0; left -= slice) { await vi.advanceTimersByTimeAsync(Math.min(slice, left)); check() }
  }
  const type = (w: number) => { say(`type ${w}`); shown = w; saver.edit(wide(w), w > 100) }
  const elsewhere = () => {
    const before = last()
    // The former size put back; one this page had sent and never heard of cannot be told from its own.
    const back = before.own && chance(0.6) ? history[history.length - 2].width : null
    const w = back ?? (chance(0.15) ? before.width : (others += 1))
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
    say(`  server: ${w} from the other device`)
    history.push({ at: row().updated_at, width: w, own: false, seen: (w === before.width && before.seen) || (before.own && w === chosen) })
  }
  /** As useMebelProject after a copy was chosen. */
  const readAgain = () => {
    getMebelProject('p1').then((now) => {
      if (saver.noteCopy(now)) { shown = widthOf(now); see(now.updated_at); say(`shown: ${shown}`) }
    }, () => {})
  }
  const answer = () => {
    const theirs = saver.conflict()
    if (!theirs) return
    see(theirs.updated_at)
    if (chance(0.5)) { say('answer: mine'); saver.keepMine(); return }
    say(`answer: theirs, ${widthOf(theirs)}`)
    shown = widthOf(saver.takeTheirs()!)
    readAgain()
  }
  const ask = () => { say('ask the server'); void saver.isCurrent().catch(() => {}) }

  const open = async () => {
    let copy: MebelProject | null = null
    while (!copy) {
      let over = false
      getMebelProject('p1').then((p) => { copy = p }, () => {}).finally(() => { over = true })
      while (!over) await vi.advanceTimersByTimeAsync(100)
    }
    copy = copy as MebelProject
    saver = createProjectSaver({ id: 'p1', userId: 'u1', copy, onSaved: () => {} })
    saver.start()
    chosen = null
    shown = widthOf(copy)
    see(copy.updated_at)
    say(`open: ${shown}`)
    // as useMebelProject: a draft the server has after all goes, the newest of the others is offered
    const drafts = readMebelDrafts('u1', 'p1')
    drafts.filter((d) => sameProject(d, copy!)).forEach((d) => clearMebelDraft('u1', 'p1', d.writer))
    const left = drafts.find((d) => !sameProject(d, copy!))
    if (!left) return
    await wait(rnd() * 3000)
    if (chance(0.3)) elsewhere()
    await wait(rnd() * 1000)
    if (chance(0.25)) {
      say('drop the draft')
      clearMebelDraft('u1', 'p1', left.writer)
      chosen = shown
      if (last().width === chosen) last().seen = true
      readAgain()
      return
    }
    say(`restore ${widthOf(left)}`)
    saver.takeOver(left)
    type(widthOf(left))
  }
  /** The phone kills the browser: the last event, then no answer and no timer reaches the page. */
  const kill = () => {
    say('killed')
    window.dispatchEvent(new Event('pagehide'))
    const device = { ...localStorage }
    life += 1
    onTheWay = 0
    saver.stop()
    localStorage.clear()
    for (const [k, v] of Object.entries(device)) localStorage.setItem(k, v)
  }

  await open()
  for (let step = 0; step < 30; step++) {
    const r = rnd()
    if (r < 0.35) type((typed += 1))
    else if (r < 0.4) type(1 + Math.floor(rnd() * 99))
    else if (r < 0.6) ask()
    else if (r < 0.8) elsewhere()
    else if (r < 0.86) { kill(); await wait(chance(0.5) ? 100 : rnd() * 5000); await open() }
    if (chance(0.5)) answer()
    check()
    await wait(chance(0.6) ? rnd() * 1500 : rnd() * 8000)
  }

  quiet = true
  if (shown <= 100) type((typed += 1))
  let same = false
  for (let i = 0; i < 6; i++) {
    await wait(70_000)
    answer()
    await wait(5000)
    saver!.isCurrent().then((yes) => { same = yes }, () => { same = false })
    await wait(1000)
  }
  if (same !== true || saver!.state() !== 'saved' || shown !== server.width('p1')) {
    fail(`at the end: page ${shown} ${saver!.state()}, server ${server.width('p1')}`)
  }
  saver!.stop()
}

it(`${RUNS} random orders of edits, checks, other saves, delays and answers`, async () => {
  const failed: string[] = []
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
    try { await run(seed) } catch (e) { failed.push((e as Error).message) }
    vi.clearAllTimers()
  }
  expect(failed.length, `${failed.length} of ${RUNS} failed. The first:\n${failed[0]}`).toBe(0)
}, 60_000 + RUNS * 100)
