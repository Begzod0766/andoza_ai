import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import { FakeMebelServer } from '@/pages/mebel/fakeMebelServer'
import { getMebelProject } from '@/lib/api'
import { fingerprint } from '../openProject'
import { createProjectSaver, type ProjectSaver } from '../projectSaver'
import { saveSettled, saveUnderWay } from '../savesUnderWay'
import { clearMebelDraft, clearMebelDrafts, readMebelDraft, readMebelDrafts, writeMebelDraft } from '../projectDraft'
import { stillSignedIn, useAuthStore, type AuthUser } from '@/store/authStore'

let server: FakeMebelServer
let saver: ProjectSaver
let base: FurnitureProject
const wide = (w: number): FurnitureProject => ({ ...base, cabinets: [{ ...base.cabinets[0], width: w }] })
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const puts = () => server.calls.filter((c) => c.startsWith('PUT')).length
const answer = (status: number) => new Response('{"detail":"x"}', { status, headers: { 'Content-Type': 'application/json' } })
const onLeft = vi.fn()

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  onLeft.mockClear()
  server = new FakeMebelServer()
  base = newProject('Oshxona')
  server.add('p1', base)
  vi.stubGlobal('fetch', server.fetch)
  saver = createProjectSaver({ id: 'p1', userId: 'u1', copy: await getMebelProject('p1'), onSaved: () => {}, onLeftUnsaved: onLeft })
  saver.start()
})
afterEach(() => { saver.stop(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('projectSaver', () => {
  it('waits longer between tries, and stops counting once one lands', async () => {
    server.offline = true
    saver.edit(wide(700), true)
    await tick(1000); expect(puts()).toBe(1)
    await tick(2000); expect(puts()).toBe(2)
    await tick(5000); expect(puts()).toBe(3)
    await tick(15_000); expect(puts()).toBe(4)
    await tick(14_000); expect(puts()).toBe(4)
    server.offline = false
    await tick(16_000)
    expect(server.width('p1')).toBe(700)
    expect(saver.state()).toBe('saved')
    server.offline = true
    saver.edit(wide(710), true)
    await tick(3000); expect(puts()).toBe(7)
  })

  it('the draft goes only when the newest edit is saved', async () => {
    let release = () => {}
    server.intercept = (m) => m === 'PUT' && puts() === 1 ? new Promise((r) => { release = () => r(undefined) }) : undefined
    saver.edit(wide(700), true)
    await tick(1000)
    saver.edit(wide(710), true)
    release()
    await tick(10)
    expect(server.width('p1')).toBe(700)
    expect(readMebelDraft('u1', 'p1')?.data.cabinets[0].width).toBe(710)
    await tick(1000)
    expect(server.width('p1')).toBe(710)
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })

  it('handed over during a save, it sends nothing more, and saveNow is true only if that save landed', async () => {
    for (const lands of [false, true]) {
      let release = (_: Response | undefined) => {}
      server.intercept = (m) => (m === 'PUT' ? new Promise((r) => { release = r }) : undefined)
      saver.edit(wide(lands ? 720 : 700), true)
      const done = saver.saveNow()
      await tick(10)
      const { writer } = readMebelDraft('u1', 'p1')!
      const before = puts()
      saveUnderWay('p1', writer)!.handOver()
      release(lands ? undefined : answer(500))
      expect(await done).toBe(lands)
      saver.stop()
      await tick(120_000)
      expect(puts()).toBe(before)
      localStorage.clear()
      saver = createProjectSaver({ id: 'p1', userId: 'u1', copy: await getMebelProject('p1'), onSaved: () => {}, onLeftUnsaved: onLeft })
      saver.start()
    }
    expect(onLeft).not.toHaveBeenCalled()
  })

  it('handed over during a save that is then refused for another device\'s: saveNow is false', async () => {
    let release = () => {}
    server.intercept = (m) => (m === 'PUT' ? new Promise((r) => { release = () => r(undefined) }) : undefined)
    saver.edit(wide(700), true)
    const done = saver.saveNow()
    await tick(10)
    saveUnderWay('p1', readMebelDraft('u1', 'p1')!.writer)!.handOver()
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = 650 })
    release()
    expect(await done).toBe(false) // or "Kesildi" would go on with 700
    expect(server.width('p1')).toBe(650)
  })

  it('saveNow is true only when the server holds what is shown', async () => {
    expect(await saver.saveNow()).toBe(true)
    saver.edit(wide(700), true)
    expect(await saver.saveNow()).toBe(true)
    expect(server.width('p1')).toBe(700)
    saver.edit(wide(10), false)
    expect(await saver.saveNow()).toBe(false)
    server.offline = true
    saver.edit(wide(720), true)
    const late = saver.saveNow()
    await tick(10)
    expect(await late).toBe(false)
  })

  it('saveNow also sends the edit made while a save was on its way', async () => {
    let release = () => {}
    server.intercept = (m) => m === 'PUT' && puts() === 1 ? new Promise((r) => { release = () => r(undefined) }) : undefined
    saver.edit(wide(700), true)
    await tick(1000)
    saver.edit(wide(710), true)
    const done = saver.saveNow()
    release()
    expect(await done).toBe(true)
    expect(server.width('p1')).toBe(710)
  })

  it.each([[422, 'refused'], [404, 'gone']])('a %i is not tried again by itself', async (code, state) => {
    server.intercept = (m) => (m === 'PUT' ? answer(code) : undefined)
    saver.edit(wide(700), true)
    await tick(600_000)
    expect(puts()).toBe(1)
    expect(saver.state()).toBe(state)
    expect(readMebelDraft('u1', 'p1')?.data.cabinets[0].width).toBe(700)
  })

  it('an edit after a refused one is sent, and clears the refusal', async () => {
    server.intercept = (m, _p, body) => (m === 'PUT' && body.data.cabinets[0].width === 700 ? answer(422) : undefined)
    saver.edit(wide(700), true)
    await tick(1000)
    saver.edit(wide(710), true)
    await tick(1000)
    expect(server.width('p1')).toBe(710)
    expect(saver.state()).toBe('saved')
  })

  it.each([500, 502, 429, 408])('a %i is tried again', async (code) => {
    server.intercept = (m) => (m === 'PUT' && puts() === 1 ? answer(code) : undefined)
    saver.edit(wide(700), true)
    await tick(1000)
    expect(saver.state()).toBe('error')
    await tick(2100)
    expect(server.width('p1')).toBe(700)
  })

  it('a project cut or saved unchanged elsewhere is not a conflict: only its version moved', async () => {
    server.editElsewhere('p1', () => {})
    saver.edit(wide(700), true)
    await tick(1100)
    expect(server.width('p1')).toBe(700)
    expect(saver.state()).toBe('saved')
  })

  it('a conflict stops the saves until the person answers, whatever they edit', async () => {
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    saver.edit(wide(700), true)
    await tick(1100)
    expect(saver.state()).toBe('conflict')
    expect(saver.conflict()?.data.cabinets[0].height).toBe(900)
    saver.edit(wide(710), true)
    await tick(300_000)
    expect(await saver.saveNow()).toBe(false)
    expect(server.okPuts()).toHaveLength(0)
    saver.keepMine()
    await tick(10)
    expect(server.width('p1')).toBe(710)
  })

  it('a third device saving while the question is open is asked about again', async () => {
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    saver.edit(wide(700), true)
    await tick(1100)
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 950 })
    saver.keepMine()
    await tick(10)
    expect(saver.state()).toBe('conflict')
    expect(saver.conflict()?.data.cabinets[0].height).toBe(950)
  })

  it('taking the other copy drops the edits and their draft', async () => {
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    saver.edit(wide(700), true)
    await tick(1100)
    expect(saver.takeTheirs()?.data.cabinets[0].height).toBe(900)
    expect(saver.state()).toBe('saved')
    expect(readMebelDraft('u1', 'p1')).toBeNull()
    saver.edit(wide(720), true)
    await tick(1100)
    expect(server.width('p1')).toBe(720)
  })

  it('a cut moves the version, not the content: nothing to show, and the next save passes', async () => {
    const cut = await server.fetch('http://x/api/v1/mebel/projects/p1/cut', { method: 'POST' })
    expect(saver.noteCopy(await cut.json())).toBe(false)
    saver.edit(wide(700), true)
    await tick(1100)
    expect(server.puts.map((p) => p.status)).toEqual([200])
  })

  it('a newer copy with someone else\'s edit is to be shown; with an edit here too, it is asked about', async () => {
    const older = await getMebelProject('p1')
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    expect(saver.noteCopy(await getMebelProject('p1'))).toBe(true)
    expect(saver.noteCopy(older)).toBe(false)
    saver.edit(wide(710), true)
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 910 })
    expect(saver.noteCopy(await getMebelProject('p1'))).toBe(false)
    await tick(1100)
    expect(saver.state()).toBe('conflict')
  })

  it('a server that refuses every version is not asked without a pause', async () => {
    server.intercept = (m) => (m === 'PUT' ? answer(409) : undefined)
    saver.edit(wide(700), true)
    await tick(1500)
    expect(puts()).toBeLessThan(6)
    expect(saver.state()).toBe('error')
  })

  it('a save the gateway gave up on may have landed: not a conflict', async () => {
    let first = true
    server.intercept = async (m, path, body) => {
      if (m !== 'PUT' || !first) return undefined
      first = false
      await server.fetch(`http://x/api/v1${path}`, { method: m, body: JSON.stringify(body) })
      return new Response('<html>', { status: 504, headers: { 'Content-Type': 'text/html' } })
    }
    saver.edit(wide(700), true)
    await tick(1100)
    saver.edit(wide(710), true)
    await tick(1100)
    expect(server.width('p1')).toBe(710)
    expect(saver.state()).toBe('saved')
  })

  it('answers lost several saves in a row do not end the saving', async () => {
    // the save lands and its answer does not come back; a refusal does
    let inside = false
    server.intercept = async (m, path, body) => {
      if (inside || m !== 'PUT' || body.data.cabinets[0].width > 730) return undefined
      inside = true
      const answered = await server.fetch(`http://x/api/v1${path}`, { method: m, body: JSON.stringify(body) })
      inside = false
      if (answered.ok) throw new TypeError('Failed to fetch')
      return answered
    }
    for (const w of [700, 710, 720, 730, 740]) { saver.edit(wide(w), true); await tick(1000) }
    await tick(60_000)
    expect(saver.state()).toBe('saved')
    expect(server.width('p1')).toBe(740)
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })

  describe('closing the tab with a save on its way and a newer edit behind it', () => {
    beforeEach(async () => {
      server.saveTakes = 3000
      saver.edit(wide(700), true)
      await tick(1000)
      saver.edit(wide(710), true)
    })

    it('the browser asks, the app itself does not: there the save goes on', async () => {
      expect(saver.atRisk(true)).toBe(true)
      expect(saver.atRisk()).toBe(false)
      await tick(20_000)
      expect(saver.atRisk(true)).toBe(false)
    })

    it('the newer edit goes the moment the first one is answered', async () => {
      window.dispatchEvent(new Event('pagehide'))
      await tick(3000)
      expect(server.width('p1')).toBe(700)
      expect(puts()).toBe(2)
      await tick(3000)
      expect(server.width('p1')).toBe(710)
      expect(server.puts[1].keepalive).toBe(true)
    })
  })

  it('leaving while a save is on its way still sends the edit made after it', async () => {
    let release = () => {}
    server.intercept = (m) => m === 'PUT' && puts() === 1 ? new Promise((r) => { release = () => r(undefined) }) : undefined
    saver.edit(wide(700), true)
    await tick(1000)
    saver.edit(wide(710), true)
    saver.stop()
    const opened = saveSettled('p1').then(() => server.width('p1'))
    release()
    expect(await opened).toBe(710)
    expect(onLeft).not.toHaveBeenCalled()
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })

  it('a sign-out\'s cleared drafts do not come back from a save still on its way', async () => {
    let release = () => {}
    server.intercept = (m) => m === 'PUT' ? new Promise((r) => { release = () => r(answer(500)) }) : undefined
    saver.edit(wide(700), true)
    saver.edit(wide(10), false)
    saver.stop()
    clearMebelDrafts()
    release()
    await tick(10)
    expect(readMebelDraft('u1', 'p1')).toBeNull()
  })

  it('closing the tab sends the waiting edit so that it outlives the page', async () => {
    saver.edit(wide(700), true)
    window.dispatchEvent(new Event('pagehide'))
    await tick(10)
    expect(server.puts[0]).toMatchObject({ keepalive: true, status: 200 })
  })

  it('after a sign-out in another tab, closing this one does not put the draft back', async () => {
    server.offline = true
    saver.edit(wide(700), true)
    clearMebelDrafts()
    window.dispatchEvent(new Event('pagehide'))
    await tick(10)
    expect(puts()).toBe(1)
    expect(readMebelDraft('u1', 'p1')).toBeNull()
    saver.edit(wide(710), true) // still open and typed in: kept as ever
    expect(readMebelDraft('u1', 'p1')?.data.cabinets[0].width).toBe(710)
  })

  it('leaving saves at once; a save that fails after that is told', async () => {
    saver.edit(wide(700), true)
    server.offline = true
    saver.stop()
    await tick(10)
    expect(puts()).toBe(1)
    expect(onLeft).toHaveBeenCalledTimes(1)
    await tick(600_000)
    expect(puts()).toBe(1)
    expect(readMebelDraft('u1', 'p1')?.data.cabinets[0].width).toBe(700)
  })

  it('opening the project again waits for the save on its way', async () => {
    let release = () => {}
    server.intercept = (m) => (m === 'PUT' ? new Promise((r) => { release = () => r(undefined) }) : undefined)
    saver.edit(wide(700), true)
    saver.stop()
    const order: string[] = []
    const opened = saveSettled('p1').then(() => order.push('opened'))
    await tick(100)
    order.push('landed'); release()
    await opened
    expect(order).toEqual(['landed', 'opened'])
    expect(server.width('p1')).toBe(700)
  })

  it('but not for ever', async () => {
    server.intercept = (m) => (m === 'PUT' ? new Promise(() => {}) : undefined)
    saver.edit(wide(700), true)
    saver.stop()
    const opened = saveSettled('p1')
    await tick(5000)
    await expect(opened).resolves.toBeUndefined()
  })

  it('React mounting twice (StrictMode) does not end the saving', async () => {
    saver.stop(); saver.start()
    saver.edit(wide(700), true)
    await tick(1100)
    expect(server.width('p1')).toBe(700)
  })

  it('with no account no draft is kept, and saving still works', async () => {
    const guest = createProjectSaver({ id: 'p1', userId: null, copy: await getMebelProject('p1'), onSaved: () => {} })
    guest.start()
    guest.edit(wide(700), true)
    expect(localStorage.length).toBe(0)
    expect(guest.keptOnDevice()).toBe(false)
    expect(await guest.saveNow()).toBe(true)
    guest.stop()
  })

  describe('the project open in a second tab', () => {
    let second: ProjectSaver
    beforeEach(async () => {
      second = createProjectSaver({ id: 'p1', userId: 'u1', copy: await getMebelProject('p1'), onSaved: () => {} })
      second.start()
    })
    afterEach(() => second.stop())

    it('its save does not take this one\'s unsaved edits off the device', async () => {
      saver.edit(wide(10), false)
      second.edit(wide(650), true)
      await tick(1100)
      expect(server.width('p1')).toBe(650)
      expect(saver.keptOnDevice()).toBe(true)
      expect(readMebelDraft('u1', 'p1')?.data.cabinets[0].width).toBe(10)
    })

    it('a slow save landing after the project was opened again leaves the new page\'s edits alone', async () => {
      let release = () => {}
      server.intercept = (m) => m === 'PUT' && puts() === 1 ? new Promise((r) => { release = () => r(undefined) }) : undefined
      saver.edit(wide(700), true)
      await tick(1000)
      saver.edit(wide(710), true)
      saver.stop()
      second.edit(wide(20), false)
      release()
      await tick(10)
      expect(server.width('p1')).toBe(710)
      expect(readMebelDraft('u1', 'p1')?.data.cabinets[0].width).toBe(20)
    })
  })

  it('edits whose draft was removed are not called kept', () => {
    saver.edit(wide(10), false)
    expect(saver.keptOnDevice()).toBe(true)
    clearMebelDrafts()
    expect(saver.keptOnDevice()).toBe(false)
  })

  it('restored edits have one draft: the page that restored them keeps it', async () => {
    writeMebelDraft({ userId: 'u1', projectId: 'p1', name: 'Oshxona', data: wide(10), baseUpdatedAt: null, known: [], editedAt: 1, writer: 'gone' })
    saver.takeOver(readMebelDraft('u1', 'p1')!)
    expect(readMebelDrafts('u1', 'p1')).toHaveLength(1)
    saver.edit(wide(700), true)
    expect(readMebelDrafts('u1', 'p1').map((d) => d.data.cabinets[0].width)).toEqual([700])
    await tick(1100)
    expect(readMebelDrafts('u1', 'p1')).toEqual([])
  })
})

// The recheck of 2026-12-31 (saving-1): the limits stopped at the first request, and the session refresh
// behind it was waited for without one.
describe('the session refresh is never answered', () => {
  const never = (signal?: AbortSignal | null) =>
    new Promise<Response>((_, lost) => { signal?.addEventListener('abort', () => lost(signal.reason)) })
  let refresh: (signal?: AbortSignal | null) => Promise<Response>
  /** Every `method` finds the session run out, after `ms`, until a refresh is answered. */
  const expired = (method: string, ms = 0) => {
    let over = true
    refresh = never
    server.intercept = async (m, path, _b, signal) => {
      if (path === '/auth/refresh') { const r = await refresh(signal); over = !r.ok; return r }
      if (m !== method || !over) return undefined
      await new Promise((r) => { setTimeout(r, ms) })
      return answer(401)
    }
  }

  it('a save counts as failed after 30 s, and goes again once the network is well', async () => {
    expired('PUT')
    saver.edit(wide(700), true)
    await tick(1000)
    expect(saver.state()).toBe('saving')
    await tick(30_000)
    expect(saver.state()).toBe('error')
    saver.edit(wide(710), true)
    refresh = async () => answer(200)
    await tick(30_000)
    expect(server.width('p1')).toBe(710)
    expect(saver.state()).toBe('saved')
  })

  it('also when the save took half that time to be turned away', async () => {
    expired('PUT', 15_000)
    saver.edit(wide(700), true)
    await tick(31_000)
    expect(saver.state()).toBe('error')
    expect(readMebelDraft('u1', 'p1')?.data.cabinets[0].width).toBe(700)
  })

  it('asking for the version ends after 10 s, with the page as it was', async () => {
    expired('GET')
    const asked = saver.isCurrent().then(() => 'answered', () => 'gave up')
    await tick(10_000)
    expect(await Promise.race([asked, Promise.resolve('waiting')])).toBe('gave up')
    expect(saver.state()).toBe('saved')
  })
})

// Found by the random orders: the page opened again went on counting the former page's save as its own
// unanswered one after it had landed, and the same size put back elsewhere later was replaced unseen.
it('a save taken over from the page before is settled once it lands', async () => {
  let release = () => {}
  server.intercept = (m) => (m === 'PUT' && puts() === 1 ? new Promise((r) => { release = () => r(undefined) }) : undefined)
  let again: ProjectSaver | undefined
  const copy = await getMebelProject('p1')
  const left = createProjectSaver({ id: 'p1', userId: 'u1', copy, onSaved: (saved) => { if (saved) again?.noteCopy(saved) } })
  left.start()
  left.edit(wide(701), true)
  await tick(1000)
  left.stop()
  again = createProjectSaver({ id: 'p1', userId: 'u1', copy, onSaved: () => {} })
  again.start()
  again.takeOver(readMebelDraft('u1', 'p1')!)
  again.edit(wide(702), true)
  release()
  await tick(10)
  expect(server.width('p1')).toBe(701)
  let lost = false
  server.intercept = async (m, _p, body) => {
    if (m !== 'PUT' || lost) return undefined
    lost = true // lands, and its answer does not come back
    server.editElsewhere('p1', (p) => { p.cabinets[0].width = body.data.cabinets[0].width })
    throw new TypeError('Failed to fetch')
  }
  await tick(1000)
  expect(server.width('p1')).toBe(702)
  server.editElsewhere('p1', (p) => { p.cabinets[0].width = 701 }) // put back on another device
  again.edit(wide(703), true)
  await tick(10_000)
  expect(server.width('p1')).toBe(701)
  expect(again.conflict()).not.toBeNull()
  again.stop()
})

// The recheck of 2026-12-31 (accounts-3): the person agreed to drop the edits, and the one behind a slow
// save was sent all the same. With no session its 401 loaded the sign-in form anew, over what was typed.
describe('a sign-out while the last save of a page left is on its way', () => {
  let release: () => void
  const signIn = () => useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  const leave = async () => {
    signIn()
    saver.stop()
    saver = createProjectSaver({
      id: 'p1', userId: 'u1', copy: await getMebelProject('p1'), onSaved: () => {}, onLeftUnsaved: onLeft, signedIn: stillSignedIn(),
    })
    saver.start()
    server.intercept = (m) => (m === 'PUT' && puts() === 1 ? new Promise((r) => { release = () => r(undefined) }) : undefined)
    saver.edit(wide(701), true)
    await tick(1000)
    saver.edit(wide(702), true)
    saver.stop()
    server.calls = server.calls.filter((c) => c.startsWith('PUT'))
  }
  const signOut = () => useAuthStore.getState().logout()

  it('the edit behind it is not sent', async () => {
    await leave()
    signOut()
    release()
    await tick(60_000)
    expect(server.calls).toEqual(['PUT /mebel/projects/p1'])
    expect(server.width('p1')).toBe(701)
    expect(onLeft).not.toHaveBeenCalled()
  })

  it('nor after the same person signed in again: they had agreed to drop it', async () => {
    await leave()
    signOut()
    signIn()
    release()
    await tick(60_000)
    expect(server.width('p1')).toBe(701)
  })

  it('nor from a device that keeps no drafts', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key) => { if (key.includes('draft')) throw new Error('full') })
    await leave()
    signOut()
    release()
    await tick(60_000)
    full.mockRestore()
    expect(server.calls).toEqual(['PUT /mebel/projects/p1'])
  })

  it('refused for a newer version: that is not looked up either', async () => {
    await leave()
    server.editElsewhere('p1', (p) => { p.cabinets[0].height = 900 })
    signOut()
    release()
    await tick(60_000)
    expect(server.calls).toEqual(['PUT /mebel/projects/p1'])
    expect(onLeft).not.toHaveBeenCalled()
  })

  it('with nobody signed out it still goes', async () => {
    await leave()
    release()
    await tick(1000)
    expect(server.width('p1')).toBe(702)
  })

  // small-1 of the recheck of PR #700: the project opened again removes a draft the server has.
  it('also when its draft is gone: that alone is no sign-out', async () => {
    await leave()
    clearMebelDraft('u1', 'p1')
    release()
    await tick(1000)
    expect(server.width('p1')).toBe(702)
  })

  it('and when the session ran out and the same person is back: they agreed to drop nothing', async () => {
    await leave()
    useAuthStore.getState().logout({ keepDrafts: true })
    signIn()
    release()
    await tick(1000)
    expect(server.width('p1')).toBe(702)
  })
})

// The recheck of PR #703 (saver-7): the copy kept is saved again, and counts as nobody's edit.
const elsewhere = (w: number) => server.editElsewhere('p1', (p) => { p.cabinets[0].width = w })
/** Drops 701 of an earlier page, sent without an answer over the version it was made on. */
const drop701 = (baseUpdatedAt = saver.version()) => {
  const draft = {
    userId: 'u1', projectId: 'p1', name: 'Oshxona', data: wide(701), baseUpdatedAt, writer: 'w', editedAt: 1,
    known: [600, 701].map((w) => fingerprint({ name: 'Oshxona', data: wide(w) })),
  }
  writeMebelDraft(draft)
  saver.drop(draft)
}

describe('the edits of an earlier page are dropped with no connection, and the project is read again before that copy is saved', () => {
  const dropped = async () => {
    server.offline = true
    drop701()
    await tick(100)
    server.offline = false
    expect([saver.state(), saver.atRisk(), saver.atRisk(true), readMebelDrafts('u1', 'p1')]).toEqual(['saved', false, false, []])
  }

  it('another device\'s size is to be shown, and nothing is sent over it', async () => {
    await dropped()
    elsewhere(650)
    expect(saver.noteCopy(await getMebelProject('p1'))).toBe(true)
    await tick(120_000)
    expect(await saver.saveNow()).toBe(true)
    expect([server.width('p1'), server.puts.length, saver.state()]).toEqual([650, 0, 'saved'])
  })

  it('the dropped edits did land: they are not shown, and the copy kept goes over them', async () => {
    await dropped()
    elsewhere(701)
    expect(saver.noteCopy(await getMebelProject('p1'))).toBe(false)
    expect([saver.state(), saver.atRisk(true)]).toEqual(['error', false])
    await tick(3000)
    expect([server.width('p1'), saver.state()]).toEqual([600, 'saved'])
  })

  it('"save my copy", asked for that page, keeps the copy on the screen', async () => {
    await dropped()
    elsewhere(701)
    saver.noteCopy(await getMebelProject('p1'))
    elsewhere(650)
    expect(await saver.isCurrent()).toBe(false)
    saver.keepMine()
    await tick(100)
    expect([server.width('p1'), saver.state()]).toEqual([600, 'saved'])
  })
})

it.each([true, false])('the copy kept is refused for another device\'s: that one is for the page to show, if it is still open (%s)', async (stays) => {
  saver.stop()
  const onTheirs = vi.fn()
  saver = createProjectSaver({ id: 'p1', userId: 'u1', copy: await getMebelProject('p1'), onSaved: () => {}, onTheirs })
  saver.start()
  const opened = saver.version()
  let release = () => {}
  server.intercept = (m) => (m === 'PUT' ? new Promise((r) => { release = () => r(undefined) }) : undefined)
  drop701()
  await tick(10)
  if (!stays) saver.stop()
  elsewhere(650)
  release()
  await tick(1000)
  expect(onTheirs).toHaveBeenCalledTimes(stays ? 1 : 0)
  expect([saver.version(), saver.conflict(), server.width('p1')]).toEqual([opened, null, 650])
})

// saver-8: dropped on a page opened from memory, on an older version than theirs.
it('the project was read since the drop: the same size from another device later is that device\'s own', async () => {
  drop701(new Date(Date.parse(saver.version()!) + 1).toISOString())
  elsewhere(650)
  expect(saver.noteCopy(await getMebelProject('p1'))).toBe(true)
  elsewhere(701)
  expect(saver.noteCopy(await getMebelProject('p1'))).toBe(true)
  await tick(60_000)
  expect([server.width('p1'), server.puts.length, saver.state()]).toEqual([701, 0, 'saved'])
})
