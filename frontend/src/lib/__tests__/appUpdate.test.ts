import { afterEach, describe, expect, it, vi } from 'vitest'
import { onBeforeReload } from '../safeReload'
import { appUpdate, buildOf, entryScriptOf, inStudio, newVersionFound } from '../appUpdate'

afterEach(() => appUpdate.reset())

const PAGE = (hash: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="/assets/index-${hash}.js"></script></head></html>`

describe('which build a page runs', () => {
  it('reads the entry script out of index.html', () => {
    expect(entryScriptOf(PAGE('I_aIjOm1'))).toBe('/assets/index-I_aIjOm1.js')
    expect(entryScriptOf('<html><body><h1>Yangilanmoqda…</h1></body></html>')).toBeNull()
  })

  it('compares this page with the one the server hands out now', async () => {
    document.head.innerHTML = PAGE('LAcHfBIi').replace(/<\/?(html|head)>|<!doctype html>/g, '')
    const fetchNew = vi.fn(async () => new Response(PAGE('I_aIjOm1')))
    const fetchSame = vi.fn(async () => new Response(PAGE('LAcHfBIi')))
    const fetch502 = vi.fn(async () => new Response('<h1>Yangilanmoqda…</h1>', { status: 502 }))
    expect(await buildOf(fetchNew)).toBe('old')
    expect(await buildOf(fetchSame)).toBe('current')
    expect(await buildOf(fetch502)).toBe('unknown')
    expect(await buildOf(vi.fn(async () => { throw new TypeError('offline') }))).toBe('unknown')
    expect(fetchNew).toHaveBeenCalledWith('/', { cache: 'no-store' })
  })
})

describe('a new version found', () => {
  it('knows the studio by its address', () => {
    expect(inStudio('/studio/abc/ichkarida')).toBe(true)
    expect(inStudio('/projects')).toBe(false)
    expect(inStudio('/smeta/abc')).toBe(false)
  })

  it('outside the studio an old page takes it at once, as before', async () => {
    const apply = vi.fn()
    await newVersionFound(apply, { pathname: '/projects', build: async () => 'old' })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(appUpdate.get()).toBe(false)
  })

  it('in the studio it never reloads by itself: it offers the update', async () => {
    const apply = vi.fn()
    await newVersionFound(apply, { pathname: '/studio/r1/ichkarida', build: async () => 'old' })
    expect(apply).not.toHaveBeenCalled()
    expect(appUpdate.get()).toBe(true)
    appUpdate.apply()
    expect(apply).toHaveBeenCalledTimes(1)
  })

  // A /mebel project being edited registers itself, as the studio does (audit 2026-12-31, editor-4).
  it('where a page keeps work before a reload, the update is offered too', async () => {
    const apply = vi.fn()
    const off = onBeforeReload(() => true)
    await newVersionFound(apply, { pathname: '/mebel/p1', build: async () => 'old' })
    expect(apply).not.toHaveBeenCalled()
    expect(appUpdate.get()).toBe(true)
    off()
    await newVersionFound(apply, { pathname: '/mebel', build: async () => 'old' })
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('in the studio an unknown build is offered too, outside it nothing happens', async () => {
    const apply = vi.fn()
    await newVersionFound(apply, { pathname: '/projects', build: async () => 'unknown' })
    expect(apply).not.toHaveBeenCalled()
    await newVersionFound(apply, { pathname: '/studio/r1/ichkarida', build: async () => 'unknown' })
    expect(appUpdate.get()).toBe(true)
  })

  it('a page that already runs the new build is left alone (the worker takes over when the app closes)', async () => {
    const apply = vi.fn()
    for (const pathname of ['/projects', '/studio/r1/ichkarida']) {
      await newVersionFound(apply, { pathname, build: async () => 'current' })
    }
    expect(apply).not.toHaveBeenCalled()
    expect(appUpdate.get()).toBe(false)
  })
})

// Phone QA 2026-11-28 (#405, #398): the iOS WebView has no service worker, so onNeedRefresh never
// came and a real deploy never showed the banner. The page asks the server itself which build it
// hands out: every few minutes, and when the app comes back to the front.
describe('watchForNewBuild', () => {
  it('checks every few minutes while the page is shown, and once a newer build is out says so once', async () => {
    vi.useFakeTimers()
    const { watchForNewBuild, BUILD_CHECK_MS } = await import('../appUpdate')
    let b: 'current' | 'old' = 'current'
    const build = vi.fn(async () => b)
    const found = vi.fn()
    const stop = watchForNewBuild({ build, found })
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(build).toHaveBeenCalledTimes(1)
    expect(found).not.toHaveBeenCalled()
    b = 'old'
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(found).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS * 3)
    expect(build).toHaveBeenCalledTimes(2)
    expect(found).toHaveBeenCalledTimes(1)
    stop()
    vi.useRealTimers()
  })

  it('checks when the app comes back to the front, not while it is hidden', async () => {
    vi.useFakeTimers()
    const { watchForNewBuild, BUILD_CHECK_MS } = await import('../appUpdate')
    const build = vi.fn(async () => 'old' as const)
    const found = vi.fn()
    let state: DocumentVisibilityState = 'hidden'
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state)
    const stop = watchForNewBuild({ build, found })
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(build).not.toHaveBeenCalled()
    state = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(found).toHaveBeenCalledTimes(1)
    stop()
    vis.mockRestore()
    vi.useRealTimers()
  })

  it('an unknown answer (the server being updated) is asked again later', async () => {
    vi.useFakeTimers()
    const { watchForNewBuild, BUILD_CHECK_MS } = await import('../appUpdate')
    const answers: ('unknown' | 'old')[] = ['unknown', 'old']
    const build = vi.fn(async () => answers.shift() ?? 'old')
    const found = vi.fn()
    const stop = watchForNewBuild({ build, found })
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(found).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(found).toHaveBeenCalledTimes(1)
    stop()
    vi.useRealTimers()
  })

  it('by default: in the studio the update is offered (a plain reload), and a worker\'s own offer is kept', async () => {
    vi.useFakeTimers()
    const { watchForNewBuild, BUILD_CHECK_MS } = await import('../appUpdate')
    window.history.pushState({}, '', '/studio/r1/ichkarida')
    const swApply = vi.fn()
    appUpdate.offer(swApply)
    const stop = watchForNewBuild({ build: async () => 'old' })
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    appUpdate.apply()
    expect(swApply).toHaveBeenCalledTimes(1)
    appUpdate.reset()
    const stop2 = watchForNewBuild({ build: async () => 'old' })
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(appUpdate.get()).toBe(true)
    stop(); stop2()
    window.history.pushState({}, '', '/')
    vi.useRealTimers()
  })
})

// Phone QA 2026-11-29 (#409, iPhone 17 Pro): back from the background the banner did not come; it
// came only once the 5-minute timer ran. The iOS WebView does not always send visibilitychange,
// and its timers stop in the background. Coming back is noticed every way it shows (visible, focus,
// pageshow, a timer that slept), and checked at once — but not more often than every throttle.
describe('watchForNewBuild on coming back', () => {
  it('checks at once on focus and on pageshow, too', async () => {
    vi.useFakeTimers()
    const { watchForNewBuild } = await import('../appUpdate')
    for (const fire of [() => window.dispatchEvent(new Event('focus')), () => window.dispatchEvent(new Event('pageshow'))]) {
      const build = vi.fn(async () => 'old' as const)
      const found = vi.fn()
      const stop = watchForNewBuild({ build, found })
      fire()
      await vi.advanceTimersByTimeAsync(0)
      expect(found).toHaveBeenCalledTimes(1)
      stop()
    }
    vi.useRealTimers()
  })

  it('not more often than the throttle, however many times the app comes back', async () => {
    vi.useFakeTimers()
    const { watchForNewBuild, BUILD_RECHECK_MS } = await import('../appUpdate')
    const build = vi.fn(async () => 'current' as const)
    const stop = watchForNewBuild({ build, found: vi.fn() })
    const back = () => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')) }
    back(); await vi.advanceTimersByTimeAsync(0)
    expect(build).toHaveBeenCalledTimes(1)
    back(); await vi.advanceTimersByTimeAsync(BUILD_RECHECK_MS - 1_000)
    back(); await vi.advanceTimersByTimeAsync(0)
    expect(build).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    back(); await vi.advanceTimersByTimeAsync(0)
    expect(build).toHaveBeenCalledTimes(2)
    stop()
    vi.useRealTimers()
  })

  it('notices a timer that slept (the app was in the background without a word) and checks', async () => {
    vi.useFakeTimers()
    const { watchForNewBuild, RESUME_TICK_MS } = await import('../appUpdate')
    let t = 1_000_000
    const build = vi.fn(async () => 'old' as const)
    const found = vi.fn()
    const stop = watchForNewBuild({ build, found, now: () => t })
    t += RESUME_TICK_MS
    await vi.advanceTimersByTimeAsync(RESUME_TICK_MS)
    expect(build).not.toHaveBeenCalled() // an ordinary tick
    t += 60_000 + RESUME_TICK_MS // asleep for a minute, then the next tick
    await vi.advanceTimersByTimeAsync(RESUME_TICK_MS)
    expect(found).toHaveBeenCalledTimes(1)
    stop()
    vi.useRealTimers()
  })
})
