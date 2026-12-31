import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import { FakeMebelServer } from '@/pages/mebel/fakeMebelServer'
import { getMebelProject, type MebelProject } from '@/lib/api'
import { dropEdits, editsLeft, mayBeReplaced } from '../leftEdits'
import { isNewer, sameProject } from '../openProject'
import { createProjectSaver, type ProjectSaver } from '../projectSaver'
import { readMebelDrafts, type MebelDraft } from '../projectDraft'
import { saveUnderWay } from '../savesUnderWay'

/*
 * One page and one other device at random: sizes typed and put back, the server asked for its version,
 * saves from the other device (new sizes, and the former one put back), slow, lost and hanging requests,
 * "Kesildi" and the labels pressed at any moment, the project left and opened again with its saves still
 * on their way, twice in a row too with the page in between unable to save, or from memory while it cannot
 * be read, answers that come long after, the page killed and its edits restored or dropped, the question
 * answered at any moment. Whatever the order:
 *
 * 1. "saved" means the version the page goes by holds what the page shows;
 * 2. nothing the other device saved is replaced before the person has seen it;
 * 3. the question is never open while a save of this page is on its way;
 * 4. when it is quiet again the page and the server hold the same;
 * 5. the page never goes back to an older size of the person's own by itself, and a project opened again
 *    shows or offers the last one, and goes on offering it until it is answered;
 * 6. "Kesildi" and the labels go on only with the project that was on screen as they were pressed;
 * 7. with the edits of an earlier page dropped, nothing is asked until the person does something else.
 *
 * More of them by hand: `VITE_MEBEL_RUNS=20000 npx vitest run projectSaver.random`, from a seed on
 * with VITE_MEBEL_SEED. A failure names its seed.
 */
const RUNS = Number(import.meta.env.VITE_MEBEL_RUNS ?? 200)
const FIRST = Number(import.meta.env.VITE_MEBEL_SEED ?? 1)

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

  /** Every version the server has held. `seen`: the person knows of it (or it is this page's own);
   *  `late`: from a page since killed. */
  const history = [{ at: row().updated_at, width: 600, own: false, seen: true, late: false }]
  const at = (v: string | null) => history.find((h) => h.at === v)
  const last = () => history[history.length - 1]
  /** The person sees the copy of that version; saving it again unchanged makes nothing new to see. */
  const see = (v: string | null | undefined) => {
    for (let i = history.findIndex((h) => h.at === v), w = history[i].width; history[i]?.width === w; i++) history[i].seen = true
  }

  /** What went wrong where the saver would catch the error. */
  let broken: string | null = null
  /** Sizes sent from here since the last save that was answered: the same from the other device is
   *  nothing new to the person. */
  let sent: { width: number }[] = []
  server.onLanded = ({ updated_at }) => {
    const before = last()
    say(`  server: ${server.width('p1')} from the page, over ${before.width}`)
    if (!before.seen && !sent.some((s) => s.width === before.width)) broken ??= `the other device's ${before.width} was replaced unseen`
    history.push({ at: updated_at, width: server.width('p1'), own: true, seen: true, late: landing !== life })
  }

  let quiet = false
  /** How many of the next saves are long on their way: the project is opened again before they land. */
  let late = 0
  /** The connection is down: what is sent now fails, what is on its way goes on. */
  let down = false
  /** The project cannot be read until then; its saves go through. */
  let unread = 0
  let life = 0
  /** The life of the page whose request the server is answering. */
  let landing = 0
  /** The pages opened since the browser was last killed, as their drafts name them; the last is open. */
  let pages: string[] = []
  const onTheWay = (writer: string) => pages.includes(writer) && saveUnderWay('p1', writer) !== undefined
  const net = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const mine = life
    const put = init.method === 'PUT' ? { width: widthOf(JSON.parse(String(init.body)) as { data: FurnitureProject }) } : null
    if (put) sent.push(put)
    if (down || (!init.method && Date.now() < unread)) throw new TypeError('Failed to fetch')
    const slow = () => sleep(quiet ? 10 : chance(0.7) ? rnd() * 400 : rnd() * 12_000)
    const fate = quiet || chance(0.75) ? 'ok' : chance(0.4) ? 'lost' : chance(0.7) ? 'unanswered' : 'hangs'
    const long = put && late > 0 && !quiet
    if (long) late -= 1
    const trip = async () => {
      await (long ? sleep(5000 + rnd() * 22_000) : fate === 'hangs' ? sleep(rnd() * 60_000) : slow())
      if (fate === 'lost') throw new TypeError('Failed to fetch')
      landing = mine
      const answered = await server.fetch(input, init)
      if (answered.ok && init.method === 'POST') {
        const before = last()
        history.push({ ...before, at: row().updated_at })
        row().cut_at = null // another time it is pressed for another layout
        say(`  server: ${before.width} marked as cut`)
      }
      await (put && chance(0.15) ? sleep(rnd() * 28_000) : slow())
      if (fate === 'unanswered') throw new TypeError('Failed to fetch')
      if (put && answered.ok && mine === life) sent = sent.slice(sent.indexOf(put) + 1)
      return answered
    }
    const givenUp = new Promise<never>((_, no) => { init.signal?.addEventListener('abort', () => no(new TypeError('aborted'))) })
    try {
      return await Promise.race([trip(), givenUp])
    } finally {
      // A page that was killed hears of nothing any more.
      if (mine !== life) await new Promise(() => {})
    }
  }
  vi.stubGlobal('fetch', net)

  let saver: ProjectSaver
  let shown = 0
  /** The person's last size: typed, chosen, or left in a draft. */
  let mine = 0
  /** The project was left, and is not open again yet. */
  let away = false
  /** The newest copy in this browser's memory: read, or the answer to a save (rememberSaved). */
  let remembered: MebelProject | null = null
  /** The edits offered to the person, until they answer. */
  let offered: MebelDraft | null = null
  /** The server's copy they kept when they dropped their own edits. The dropped save may land late all
   *  the same: whoever puts that copy back then replaces nothing they have not seen. */
  let chosen: number | null = null
  /** They dropped them, and have done nothing since. */
  let dropped = false
  /** What they kept then, which the page they left may still be saving over the dropped ones. */
  let kept: number | null = null
  /** The page they did it on. A later one shows what the server holds: that copy is kept nowhere else. */
  let keptOn = ''
  /** The project on each page's screen, a new object with every change of it. */
  const screens = new WeakMap<ProjectSaver, object>()
  let typed = 1000
  let others = 5000

  const check = () => {
    if (broken) fail(broken)
    if (onTheWay(pages[pages.length - 1]) && saver.conflict()) fail('the question is open while a save is on its way')
    if (dropped && saver.conflict()) fail('asked about edits that were dropped')
    if (saver.state() === 'saved' && at(saver.version())?.width !== shown) fail(`says saved with ${shown} on screen, version ${at(saver.version())?.width}`)
  }
  const wait = async (ms: number) => {
    const slice = quiet ? 1000 : 50
    for (let left = ms; left > 0; left -= slice) { await vi.advanceTimersByTimeAsync(Math.min(slice, left)); check() }
  }
  const type = (w: number) => { say(`type ${w}`); dropped = false; kept = null; shown = mine = w; screens.set(saver, {}); saver.edit(wide(w), w > 100) }
  const elsewhere = () => {
    const before = last()
    // The former size put back; one this page had sent and never heard of cannot be told from its own.
    const back = before.own && chance(0.6) ? history[history.length - 2].width : null
    const w = back ?? (chance(0.15) ? before.width : (others += 1))
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
    say(`  server: ${w} from the other device`)
    history.push({ at: row().updated_at, width: w, own: false, late: false, seen: (w === before.width && before.seen) || (before.own && w === chosen) })
  }
  /** As useMebelProject after a copy was chosen. */
  const readAgain = () => {
    const from = saver
    getMebelProject('p1').then((now) => {
      if (saver === from && !away && saver.noteCopy(now)) { shown = widthOf(now); screens.set(saver, {}); see(now.updated_at); say(`shown: ${shown}`) }
    }, () => {})
  }
  const answer = () => {
    const theirs = saver.conflict()
    if (!theirs) return
    see(theirs.updated_at)
    if (chance(0.5)) { say('answer: mine'); saver.keepMine(); return }
    say(`answer: theirs, ${widthOf(theirs)}`)
    shown = mine = widthOf(saver.takeTheirs()!)
    if (!remembered || isNewer(theirs.updated_at, remembered.updated_at ?? null)) remembered = theirs
    screens.set(saver, {})
    readAgain()
  }
  const ask = () => { say('ask the server'); dropped = false; void saver.isCurrent().catch(() => {}) }

  /** As useMebelProject's onSaved, and its reading again: whichever page's save it was, the open one hears
   *  of it. */
  const saved = (copy?: MebelProject) => {
    if (!copy || (remembered && isNewer(remembered.updated_at, copy.updated_at ?? null))) return
    remembered = copy
    if (saver.noteCopy(copy)) {
      const own = at(copy.updated_at)!.own // or the other device's, met by a page left behind
      // An answer older than what the server has by now can still show edits that were dropped.
      const overtaken = kept !== null && (copy.updated_at !== row().updated_at || keptOn !== pages[pages.length - 1])
      if (own && !offered && !overtaken && widthOf(copy) !== mine && widthOf(copy) !== kept) broken ??= `${widthOf(copy)}, an earlier size, came on screen by itself in place of ${mine}`
      shown = widthOf(copy)
      screens.set(saver, {})
      if (!offered) mine = shown
      see(copy.updated_at)
      say(`shown: ${shown}`)
    }
    if (offered && sameProject(offered, copy)) {
      if (shown !== widthOf(offered)) broken ??= `the question about ${widthOf(offered)} went away by itself, with ${shown} on screen`
      const [draft, again] = [offered, mayBeReplaced(offered, copy)]
      offered = null
      if (again) {
        saver.takeOver(draft)
        type(widthOf(draft))
      } else dropEdits(draft)
    }
  }

  /** The project opened from memory is read again until the server answers. */
  const readUntilAnswered = async (from: ProjectSaver) => {
    while (saver === from && !away) {
      await sleep(chance(0.5) ? 15_000 : Math.max(0, unread - Date.now()))
      const now = await getMebelProject('p1').catch(() => null)
      if (now && saver === from && !away) { say(`read again: ${widthOf(now)}`); saved(now); return }
    }
  }

  /** "Kesildi" (`cut`) or the labels, as MebelProjectPage does them. */
  const press = async (cut: boolean) => {
    if (shown <= 100) return // neither can be pressed then
    const [from, asked] = [saver, shown]
    dropped = false
    say(`press ${cut ? 'Kesildi' : 'labels'} with ${asked}`)
    const screen = screens.get(from)
    if (!(await from.saveNow()) || !(await from.isCurrent().catch(() => false)) || screens.get(from) !== screen) return
    const holds = at(from.version())?.width
    if (holds !== asked) broken ??= `goes on with ${asked}, the server's copy has ${holds}`
    if (!cut) return
    const done = await net('http://x/api/v1/mebel/projects/p1/cut', { method: 'POST', body: JSON.stringify({ expected_updated_at: from.version() }) }).catch(() => null)
    if (done?.ok) saved(await done.json() as MebelProject)
  }

  /** `again`: in the same browser, by a page that went by that version. */
  const open = async (again?: { from: string | null }) => {
    // as useMebelProject: the last page's saves first, for five seconds
    for (let ms = 0; ms < 5000 && pages.some(onTheWay); ms += 50) await vi.advanceTimersByTimeAsync(50)
    let copy: MebelProject | null = null
    if (remembered && !quiet && chance(0.4)) { unread = Date.now() + rnd() * (chance(0.5) ? 4000 : 40_000); say('it cannot be read') }
    let fromMemory = false
    while (!copy) {
      let over = false
      getMebelProject('p1').then((p) => { copy = p }, () => {}).finally(() => { over = true })
      while (!over) await vi.advanceTimersByTimeAsync(100)
      if (!copy && remembered) { copy = remembered; fromMemory = true }
    }
    copy = copy as MebelProject
    const memory = remembered as MebelProject | null
    if (memory && isNewer(memory.updated_at, copy.updated_at ?? null)) copy = memory
    remembered = copy
    const name = rnd()
    pages.push(name.toString(36).slice(2))
    vi.spyOn(Math, 'random').mockReturnValueOnce(name)
    const made = createProjectSaver({
      id: 'p1', userId: 'u1', copy, onSaved: saved,
      onTheirs: (theirs) => {
        if (made.noteCopy(theirs) && made === saver && !away) {
          shown = mine = widthOf(theirs)
          screens.set(saver, {})
          see(theirs.updated_at)
          say(`shown instead: ${shown}`)
        }
        saved(theirs)
      },
    })
    saver = made
    saver.start()
    chosen = null
    dropped = false
    shown = widthOf(copy)
    const read = at(copy.updated_at)!
    const news = (!read.own || read.late) && copy.updated_at !== again?.from
    see(copy.updated_at)
    say(`open: ${shown}${fromMemory ? ' from memory' : ''}`)
    if (fromMemory) void readUntilAnswered(saver)
    const drafts = readMebelDrafts('u1', 'p1')
    const left = editsLeft('u1', 'p1', copy)
    // (a copy kept is on the server or nowhere: its save may not have gone through)
    if (again && !news && kept === null && shown !== mine && !drafts.some((d) => widthOf(d) === mine)) fail(`opened again with ${shown}, ${mine} is lost`)
    away = false
    mine = left ? widthOf(left.draft) : shown
    if (!left) return
    if (left.goOn) {
      say(`go on from ${widthOf(left.draft)}`)
      saver.takeOver(left.draft)
      type(widthOf(left.draft))
      return
    }
    offered = left.draft
    say(`offered: ${widthOf(offered)}`)
    await wait(chance(0.8) ? rnd() * 3000 : rnd() * 20_000)
    if (chance(0.3)) elsewhere()
    await wait(rnd() * 1000)
    if (!offered) return
    offered = null
    if (chance(0.25)) {
      say('drop the draft')
      dropped = true
      saver.drop(left.draft)
      chosen = kept = mine = shown
      keptOn = pages[pages.length - 1]
      if (last().width === chosen) last().seen = true
      readAgain()
      return
    }
    say(`restore ${widthOf(left.draft)}`)
    saver.takeOver(left.draft)
    type(widthOf(left.draft))
  }
  /** The phone kills the browser: the last event, then no answer and no timer reaches the page. */
  const kill = () => {
    say('killed')
    window.dispatchEvent(new Event('pagehide'))
    const device = { ...localStorage }
    life += 1
    pages = []
    remembered = null
    saver.stop()
    localStorage.clear()
    for (const [k, v] of Object.entries(device)) localStorage.setItem(k, v)
  }

  /** The size the server holds as far as this page knows, typed again. */
  const putBack = () => type(at(saver.version())!.width)
  /** To the list and back, within one browser: what was sent goes on. */
  const leave = async () => {
    late = chance(0.5) ? 1 : 0
    if (chance(0.7)) { type((typed += 1)); await wait(rnd() * 2000) }
    if (chance(0.3)) void press(chance(0.5))
    if (chance(0.6)) putBack()
    for (let more = true; more; more = chance(0.35)) {
      down = chance(0.3)
      if (down) { say('the connection is down'); await wait(rnd() * 2000) }
      say('left')
      saver.stop()
      away = true
      mine = shown
      await wait(chance(0.7) ? rnd() * 500 : rnd() * 8000)
      down = false
      await open({ from: saver.version() })
      if (chance(0.3)) await wait(rnd() * 1500)
    }
  }

  await open()
  for (let step = 0; step < 30; step++) {
    const r = rnd()
    if (r < 0.35) type((typed += 1))
    else if (r < 0.4) type(1 + Math.floor(rnd() * 99))
    else if (r < 0.45) void press(chance(0.5))
    else if (r < 0.6) ask()
    else if (r < 0.8) elsewhere()
    else if (r < 0.86) { kill(); await wait(chance(0.5) ? 100 : rnd() * 5000); await open() }
    else if (r < 0.9) putBack()
    else await leave()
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
    dropped = false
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
