import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import { FakeMebelServer } from '@/pages/mebel/fakeMebelServer'
import type { MebelProject } from '@/lib/api'
import type { MebelDraft } from '../projectDraft'
import type { ProjectSaver } from '../projectSaver'

/*
 * One project open in two tabs at random, each with its own copy of the modules, sharing the device's storage:
 * sizes typed, the dropped ones typed again, pages left and opened again, tabs closed, edits left on the device
 * restored or dropped, the question answered; with saves that are slow, lost, unanswered, or taken by the server
 * long after the page heard of a failure. (Another device, "Kesildi" and a project opened from memory are in
 * projectSaver.random.test.ts, with one tab.) Whatever the order:
 *
 * 1. "saved" means the version the page goes by holds what the page shows;
 * 2. a dropped size comes back on no screen by itself: only typed or restored again, in either tab;
 * 3. the copy kept goes over nothing but what was dropped: not over that size typed again since;
 * 4. when it is quiet again, what the person did last stands, on the server and in both tabs.
 *
 * Not held against it, and only counted (`older`): a tab still open sends an edit of its own after it was
 * dropped in the other one, or after that one put the project back as the edit had found it. It was so before
 * the copies were kept, and the tab shows that edit as not saved yet.
 *
 * Known, and not among the first seeds (about 1 in 230 of the others):
 * - the question about the edits left is open in one tab until long after they were saved, or typed again, in the
 *   other; dropped then, they still name what their page had sent, or taken over, before (rules 2 and 3: 982, 12897).
 *   Some of these ended right before the two-tab fixes: with the size typed again just before the drop (30080, 32067);
 * - a tab reads the project a moment before the other one's copy kept is saved over the dropped size, and shows
 *   that size until it asks the server again (rule 2: 13338, 13630);
 * - the tabs were left with different sizes, and the other tab's one is saved after one of them was dropped, or chosen
 *   in a question (rule 4: 11056, 13489);
 * - a dropped size lands late, and the copy kept goes over it once its tab is opened again: right, but the model
 *   took the size for wanted again by then (rule 4: 11506, 13675).
 *
 * More of them by hand: `VITE_MEBEL_RUNS=5000 npx vitest run twoTabs.random`, from a seed on with
 * VITE_MEBEL_SEED. A failure names its seed.
 */
const RUNS = Number(import.meta.env.VITE_MEBEL_RUNS ?? 100)
const FIRST = Number(import.meta.env.VITE_MEBEL_SEED ?? 1)

/** Who asks the server: the tab, and the act behind the save (none: the copy kept). `at`: the last act by then. */
interface Asking { tab: number; act: number | null; at: number }
let asking: Asking = { tab: 0, act: null, at: 0 }
/** The person's acts, counted. */
let act = 0
/** The edits handed to a saver, by the person's act. */
let acts = new WeakMap<FurnitureProject, number>()
/** The pages of closed tabs. */
let closed = new Set<string>()

const load = async (tab: number) => {
  vi.resetModules()
  vi.doMock('@/lib/api', async (original) => {
    const api = await original<typeof import('@/lib/api')>()
    return {
      ...api,
      getMebelProject: (...a: Parameters<typeof api.getMebelProject>) => { asking = { tab, act: null, at: act }; return api.getMebelProject(...a) },
      saveMebelProject: (...a: Parameters<typeof api.saveMebelProject>) => { asking = { tab, act: acts.get(a[2]) ?? null, at: act }; return api.saveMebelProject(...a) },
    }
  })
  vi.doMock('../savesUnderWay', async (original) => {
    const saves = await original<typeof import('../savesUnderWay')>()
    return { ...saves, saveUnderWay: (id: string, writer: string) => (closed.has(writer) ? undefined : saves.saveUnderWay(id, writer)) }
  })
  const [saver, api, drafts, left, saves, opened] = await Promise.all([import('../projectSaver'), import('@/lib/api'),
    import('../projectDraft'), import('../leftEdits'), import('../savesUnderWay'), import('../openProject')])
  return { ...saver, ...api, ...drafts, ...left, ...saves, ...opened }
}
let modules: Awaited<ReturnType<typeof load>>[]
beforeAll(async () => { modules = [await load(0), await load(1)] })
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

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

interface Page { tab: number; writer: string; saver: ProjectSaver; shown: number; offered: MebelDraft | null }

/** How many times an older edit went over what was done since in the other tab. */
let older = 0

async function run(seed: number) {
  const rnd = dice(seed)
  const chance = (p: number) => rnd() < p
  const log: string[] = []
  const start = Date.now()
  const say = (what: string) => { log.push(`${((Date.now() - start) / 1000).toFixed(1)}  ${what}`) }
  let broken: string | null = null
  const wrong = (why: string) => { broken ??= why; say(`WRONG: ${why}`) }

  localStorage.clear()
  acts = new WeakMap()
  closed = new Set()
  const server = new FakeMebelServer()
  const base = newProject('Oshxona')
  const wide = (w: number): FurnitureProject => ({ ...base, cabinets: [{ ...base.cabinets[0], width: w }] })
  server.add('p1', base)
  const row = () => server.rows.get('p1')!
  const versions = new Map([[row().updated_at, 600]])
  const sizes = new Map<string, number>([[modules[0].fingerprint({ name: base.name, data: base }), 600]])

  /** For each size: the last act that typed, restored or chose it, the last that dropped it, and the last that
   *  kept it in place of another. */
  act = 0
  const wanted = new Map<number, number>([[600, 0]])
  const wantedAt = new Map<number, number>()
  const dropped = new Map<number, number>()
  const kept = new Map<number, number>()
  const isDropped = (w: number) => (dropped.get(w) ?? -1) > (wanted.get(w) ?? -1)
  /** Until the next edit: with one on its way in place of the copy kept, the project is as the server has it. */
  const isGone = (w: number) => (dropped.get(w) ?? -1) > Math.max(edited, kept.get(w) ?? -1) && !settled.has(w)
  let edited = 0
  /** Dropped here when the other tab had been told that it is saved: the project has it, or the copy kept goes
   *  over it. */
  const settled = new Set<number>()
  /** The act that what the server holds came from. */
  let holds = 0
  /** The last act when a copy kept was saved. */
  let putBack = -1
  /** What the last act left the project at. */
  let wish = 600
  const want = (w: number) => { edited = ++act; wanted.set(w, act); wantedAt.set(w, Date.now()); wish = w; either.clear(); overruled.delete(w); settled.delete(w) }
  /** What may stand as well, where the two tabs were told different things. */
  const either = new Set<number>()
  /** Seen in the question, and the page's own chosen over it. */
  const overruled = new Set<number>()

  const pages: (Page | null)[] = [null, null]
  const life = [0, 0]
  /** The newest copy in each tab's memory. */
  const remembered: (MebelProject | null)[] = [null, null]
  let quiet = false
  /** Saves fail until then. */
  let down = 0

  const landed = (w: number, over: number, by: Asking) => {
    say(`  server: ${w} over ${over}, ${by.act === null ? 'the copy kept' : 'an edit'} of tab ${by.tab + 1}`)
    versions.set(row().updated_at, w)
    const held = holds
    if (by.act === null) putBack = act
    if (by.act !== null || w !== over) holds = by.act ?? kept.get(w) ?? 0
    if (w === over) return
    if (by.act === null && held > (dropped.get(over) ?? -1) && !overruled.has(over)) wrong(`the copy kept, ${w}, went over ${over}, which was not dropped since`)
    if (by.act === null) return
    // The tab it was typed in is open, and sent it after the other one dropped it, or put this back.
    const sentAfterDrop = isGone(w) && by.at >= dropped.get(w)! && (putBack >= dropped.get(w)! || !modules[0].readKeptCopies('u1', 'p1').some((k) => k.known.slice(1).some((m) => sizes.get(m) === w)))
    if (sentAfterDrop || (over === wish && by.act < (wanted.get(over) ?? 0))) { older += 1; say('  (older than what was done since)'); want(w) }
  }
  vi.stubGlobal('fetch', async (input: RequestInfo, init: RequestInit = {}): Promise<Response> => {
    const by = asking
    const mine = life[by.tab]
    const put = init.method === 'PUT' ? widthOf(JSON.parse(String(init.body)) as { data: FurnitureProject }) : null
    const fate = quiet || chance(0.6) ? 'ok' : chance(0.3) ? 'lost' : chance(0.5) ? 'unanswered' : 'late'
    const slow = () => sleep(quiet ? 10 : chance(0.7) ? rnd() * 400 : rnd() * 9000)
    const reach = async () => {
      const before = server.width('p1')
      const answer = await server.fetch(input, { ...init, signal: null })
      if (put !== null && answer.ok) landed(put, before, by)
      return answer
    }
    const trip = async () => {
      if (put === null) { await sleep(quiet ? 10 : rnd() * 300); const a = await reach(); await sleep(quiet ? 10 : rnd() * 300); return a }
      if (Date.now() < down) throw new TypeError('Failed to fetch')
      await slow()
      if (fate === 'late') { setTimeout(() => void reach(), rnd() * 20_000) }
      if (fate === 'lost' || fate === 'late') throw new TypeError('Failed to fetch')
      const answer = await reach()
      await slow()
      if (fate === 'unanswered') throw new TypeError('Failed to fetch')
      return answer
    }
    const givenUp = new Promise<never>((_, no) => { init.signal?.addEventListener('abort', () => no(new TypeError('aborted'))) })
    try { return await Promise.race([trip(), givenUp]) } finally {
      if (mine !== life[by.tab]) await new Promise(() => {}) // the tab was closed: it hears of nothing
    }
  })

  const check = () => {
    for (const p of pages) {
      if (p?.saver.state() === 'saved' && versions.get(p.saver.version()!) !== p.shown) wrong(`tab ${p.tab + 1} says saved with ${p.shown}, its version has ${versions.get(p.saver.version()!)}`)
    }
    if (broken) throw new Error(`seed ${seed}: ${broken}\n${log.join('\n')}`)
  }
  const wait = async (ms: number) => { for (let left = ms; left > 0; left -= 500) { await vi.advanceTimersByTimeAsync(Math.min(500, left)); check() } }

  /** Another copy comes on the screen by itself. */
  const show = (p: Page, w: number) => {
    say(`tab ${p.tab + 1} shows ${w} by itself`)
    if (w !== p.shown && isGone(w)) wrong(`${w}, dropped, came back in tab ${p.tab + 1}`)
    p.shown = w
  }
  const edit = (p: Page, w: number) => {
    const project = wide(w)
    sizes.set(modules[0].fingerprint({ name: base.name, data: project }), w)
    acts.set(project, wanted.get(w) ?? 0)
    p.shown = w
    p.saver.edit(project, true)
  }
  const type = (p: Page, w: number) => { want(w); say(`tab ${p.tab + 1}: type ${w}`); edit(p, w) }

  /** As useMebelProject: the answer to a save, or the project read, goes to the page open in that tab. */
  const saved = (tab: number, copy?: MebelProject) => {
    const m = modules[tab]
    if (!copy || (remembered[tab] && m.isNewer(remembered[tab]!.updated_at, copy.updated_at ?? null))) return
    remembered[tab] = copy
    const p = pages[tab]
    if (!p) return
    if (p.saver.noteCopy(copy)) show(p, widthOf(copy))
    if (p.offered && m.sameProject(p.offered, copy)) {
      const draft = p.offered
      p.offered = null
      if (m.mayBeReplaced(draft, copy)) { p.saver.takeOver(draft); edit(p, widthOf(draft)) } else m.dropEdits(draft)
    }
  }
  const readAgain = (tab: number) => {
    const mine = life[tab]
    modules[tab].getMebelProject('p1').then((now) => { if (mine === life[tab]) saved(tab, now) }, () => {})
  }
  const open = async (tab: number) => {
    const m = modules[tab]
    for (let ms = 0; ms < 5000 && mineOnTheWay(tab); ms += 100) await wait(100)
    let copy: MebelProject | null = null
    m.getMebelProject('p1').then((c) => { copy = c }, () => {})
    while (!copy) await wait(100)
    const memory = remembered[tab]
    if (memory && m.isNewer(memory.updated_at, (copy as MebelProject).updated_at ?? null)) copy = memory
    const read: MebelProject = remembered[tab] = copy
    const name = rnd()
    const mine = life[tab]
    vi.spyOn(Math, 'random').mockReturnValueOnce(name)
    const saver = m.createProjectSaver({
      id: 'p1', userId: 'u1', copy: read,
      onSaved: (now) => { if (mine === life[tab]) saved(tab, now) },
      onTheirs: (theirs) => {
        if (mine !== life[tab]) return
        if (saver.noteCopy(theirs) && pages[tab] === page) show(page, widthOf(theirs))
        saved(tab, theirs)
      },
    })
    const page: Page = { tab, writer: name.toString(36).slice(2), saver, shown: -1, offered: null }
    const left = m.editsLeft('u1', 'p1', read)
    if (left?.goOn) {
      say(`tab ${tab + 1} opens, and goes on from ${widthOf(left.draft)}`)
      saver.takeOver(left.draft)
      edit(page, widthOf(left.draft))
    } else {
      const kept = saver.keepOn()
      say(`tab ${tab + 1} opens${kept ? `, kept in place of ${widthOf(read)}` : ''}${left ? `, ${widthOf(left.draft)} is offered` : ''}`)
      show(page, widthOf(kept ?? read))
      page.offered = left?.draft ?? null
    }
    saver.start()
    pages[tab] = page
    writers[tab].push(page.writer)
  }
  const writers: string[][] = [[], []]
  const mineOnTheWay = (tab: number) => writers[tab].some((w) => modules[tab].saveUnderWay('p1', w))
  const leave = (p: Page, close: boolean) => {
    say(`tab ${p.tab + 1}: ${close ? 'closed' : 'left'}`)
    p.saver.stop()
    pages[p.tab] = null
    if (!close) return
    life[p.tab] += 1
    remembered[p.tab] = null
    writers[p.tab].forEach((w) => closed.add(w))
    writers[p.tab] = []
  }
  /** The edits left on the device are restored or dropped. */
  const answerOffer = (p: Page, drop: boolean) => {
    const draft = p.offered!
    p.offered = null
    const w = widthOf(draft)
    if (!drop) {
      want(w)
      say(`tab ${p.tab + 1}: restore ${w}`)
      p.saver.takeOver(draft)
      edit(p, w)
      return
    }
    const now = modules[p.tab].readMebelDraft('u1', 'p1', draft.writer)
    act += 1
    either.clear()
    either.add(p.shown)
    const { known, editedAt } = now ?? draft
    // and what its page had sent before that, unless it was typed again since
    const sent = known.slice(1).map((k) => sizes.get(k)!).filter((g) => (wantedAt.get(g) ?? 0) <= editedAt)
    const told = now?.baseUpdatedAt !== draft.baseUpdatedAt
    if (told) either.add(w)
    for (const g of [w, widthOf(now ?? draft), ...sent]) {
      if (g === p.shown) continue
      dropped.set(g, act)
      if (told) settled.add(g); else settled.delete(g)
    }
    kept.set(p.shown, act)
    const has = server.width('p1')
    const other = pages[1 - p.tab]
    // An edit of the other tab's own is still to be saved; or the project was saved since this page was opened:
    // the person asked for the server's copy.
    wish = other?.saver.edited() && !isGone(other.shown) ? other.shown : isGone(has) ? p.shown : has
    if (isDropped(p.shown)) modules[p.tab].readKeptCopies('u1', 'p1').forEach((k) => either.add(widthOf(k)))
    say(`tab ${p.tab + 1}: drop ${w}, keep ${p.shown}${now ? '' : ' (saved by now)'}`)
    p.saver.drop(draft)
    readAgain(p.tab)
  }
  const answer = (p: Page) => {
    const theirs = p.saver.conflict()
    if (!theirs) return
    if (chance(0.5)) {
      want(p.shown)
      overruled.add(widthOf(theirs))
      say(`tab ${p.tab + 1}: mine, ${p.shown}, over ${widthOf(theirs)}`)
      p.saver.keepMine()
      return
    }
    p.saver.takeTheirs()
    want(widthOf(theirs))
    wish = server.width('p1') // it may have moved on since the question
    say(`tab ${p.tab + 1}: theirs, ${widthOf(theirs)}, not ${p.shown}`)
    p.shown = widthOf(theirs)
    remembered[p.tab] = theirs
    readAgain(p.tab)
  }

  let typed = 1000
  await open(0)
  for (let step = 0; step < 25; step++) {
    const tab = chance(0.5) ? 0 : 1
    const p = pages[tab]
    const r = rnd()
    if (chance(0.15)) { down = Date.now() + rnd() * 25_000; say('saves fail for a while') }
    if (!p) { if (chance(0.7)) await open(tab) }
    else if (p.offered) { if (chance(0.7)) answerOffer(p, chance(0.7)) }
    else if (p.saver.conflict()) { if (chance(0.7)) answer(p) }
    else if (r < 0.3) type(p, (typed += 1))
    else if (r < 0.45 && dropped.size) type(p, [...dropped.keys()][Math.floor(rnd() * dropped.size)])
    else if (r < 0.8) leave(p, chance(0.4))
    await wait(1 + (chance(0.6) ? rnd() * 1500 : rnd() * 8000))
  }

  say('quiet')
  quiet = true
  down = 0
  for (let i = 0; i < 8; i++) {
    for (const tab of [0, 1]) {
      if (!pages[tab]) await open(tab)
      await wait(100)
      if (pages[tab]!.offered) answerOffer(pages[tab]!, chance(0.5))
      await wait(70_000)
      answer(pages[tab]!)
      await wait(5000)
      void pages[tab]!.saver.isCurrent().catch(() => {})
      await wait(1000)
      answer(pages[tab]!)
      await wait(5000)
    }
  }
  const ends = [server.width('p1'), ...pages.map((p) => p!.shown)]
  if (either.has(ends[0])) wish = ends[0]
  if (ends.some((w) => w !== wish) || pages.some((p) => p!.saver.state() !== 'saved')) wrong(`${wish} was the last, at the end: server and tabs ${ends.join(', ')}; ${pages.map((p) => p!.saver.state()).join(', ')}`)
  pages.forEach((p) => p!.saver.stop())
  check()
}

it(`${RUNS} random orders in two tabs`, async () => {
  const failed: string[] = []
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
    try { await run(seed) } catch (e) { failed.push((e as Error).message) }
    vi.clearAllTimers()
  }
  if (import.meta.env.VITE_MEBEL_RUNS) console.log(failed.map((f) => `## ${f.split('\n')[0]}`).concat(`## older: ${older}`).join('\n'))
  expect(failed.length, `${failed.length} of ${RUNS} failed. The first:\n${failed[0]}`).toBe(0)
}, 60_000 + RUNS * 200)
