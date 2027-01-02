/**
 * The price, the kind and the place of an own model follow the server, so that a change made on another device
 * comes here (Codex, 2027-01-02, finding 8). An edit made here stays until the server has it, and is sent again
 * if it could not be: the next list would undo it without a word.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { UserModelOut } from '@/lib/api'
import { EDIT_TIMEOUT_MS, sendModelEdits } from '@/lib/modelEdits'
import { queryClient } from '@/lib/queryClient'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'

vi.mock('@/lib/modelDb', () => ({
  getModelFromDb: async () => new ArrayBuffer(8), saveModelToDb: async () => {}, deleteModelFromDb: async () => {}, arrayBufferToBlobUrl: () => 'blob:x',
}))

import { useRestoreUserModels } from '../useRestoreUserModels'

let server: UserModelOut[]
let patches: string[]
/** Set: the next answers wait for it. */
let holdList: Promise<void> | null
let holdPatch: Promise<void> | null
let offline: boolean
/** What the server answers a patch with when it is not to have it. */
let refuses: (patch: Record<string, unknown>) => number | undefined

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 15)) })
const focus = async () => { act(() => { window.dispatchEvent(new Event('focus')) }); await settle() }
const shelf = () => useRoomStore.getState().userFurniture
const a = () => shelf().find((e) => e.id === 'a')!
/** As the card does it. */
const setPrice = (price: number) => act(() => { useRoomStore.getState().setUserFurniturePrice('a', price); void sendModelEdits('a') })
/** Nothing is left waiting for the next test. */
let release: (() => void)[] = []
function held() {
  let go = () => {}
  const until = new Promise<void>((r) => { go = r; release.push(r) })
  return { until, go: async () => { go(); await settle() } }
}

beforeEach(async () => {
  localStorage.clear()
  queryClient.clear()
  queryClient.setDefaultOptions({ queries: { staleTime: 300_000, retry: false } })
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ furniture: [], isDirty: false })
  server = [{
    id: 'a', name: 'Divan', category: 'divan', placement: 'pol', price_uzs: 600_000, scale: 1, size_w_m: 1, size_d_m: 1, size_h_m: 1,
    has_textures: false, url: 'https://files/a.glb', thumbnail_url: null, content_type: 'model/gltf-binary', size_bytes: 1, created_at: '2027-01-01T00:00:00Z',
  }]
  patches = []
  holdList = holdPatch = null
  offline = false
  refuses = () => undefined
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const id = /\/user-models\/(\w+)$/.exec(String(input))?.[1]
    if (offline) throw new TypeError('Failed to fetch')
    if (init?.method === 'PATCH' && id) {
      patches.push(String(init.body))
      const status = refuses(JSON.parse(String(init.body)))
      if (status) return json(status, { detail: 'no' })
      server = server.map((r) => (r.id === id ? { ...r, ...JSON.parse(String(init.body)) } : r))
      const answer = json(200, server.find((r) => r.id === id))
      await holdPatch
      return answer
    }
    if (!String(input).endsWith('/user-models')) return json(200, {})
    const answer = json(200, server)
    await holdList
    return answer
  }))
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  renderHook(() => useRestoreUserModels(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider> })
  await settle()
  expect(a().priceUzs).toBe(600_000)
})
afterEach(async () => { release.splice(0).forEach((go) => go()); await settle(); cleanup(); vi.unstubAllGlobals(); useAuthStore.setState({ user: null, isAuthenticated: false }) })

it('what another device changed is here when the person comes back', async () => {
  server = server.map((r) => ({ ...r, price_uzs: 900_000, category: 'shkaf', placement: 'devor' }))
  await focus()
  expect(a()).toMatchObject({ priceUzs: 900_000, category: 'shkaf', placement: 'devor' })
  expect(useRoomStore.getState().isDirty).toBe(false)
  expect(patches).toEqual([])
})

describe('an edit that could not be sent', () => {
  it('is not undone by the next list, and goes with it; after that the server is followed again', async () => {
    offline = true
    setPrice(700_000)
    await settle()
    expect(patches).toEqual([])
    offline = false
    holdPatch = held().until // the answer does not come yet
    await focus()
    expect(a().priceUzs).toBe(700_000)
    expect(patches).toEqual(['{"price_uzs":700000}'])
    expect(server[0]).toMatchObject({ price_uzs: 700_000, category: 'divan' })
  })

  it('after it went, is the server\'s: a later change elsewhere comes here', async () => {
    offline = true
    setPrice(700_000)
    await settle()
    offline = false
    await focus()
    expect(a().unsent).toBeUndefined()
    server = server.map((r) => ({ ...r, price_uzs: 800_000 }))
    await focus()
    expect(a().priceUzs).toBe(800_000)
    expect(patches).toHaveLength(1)
  })

  it('for want of an answer holds back no later one', async () => {
    vi.useFakeTimers()
    try {
      holdPatch = held().until
      setPrice(700_000)
      await act(() => vi.advanceTimersByTimeAsync(EDIT_TIMEOUT_MS))
      holdPatch = null
      setPrice(800_000)
      await act(() => vi.advanceTimersByTimeAsync(10))
      expect(patches).toEqual(['{"price_uzs":700000}', '{"price_uzs":800000}'])
      expect(a().unsent).toBeUndefined()
    } finally { vi.useRealTimers() }
  })

  it('outlives a reload', async () => {
    offline = true
    setPrice(700_000)
    await settle()
    expect(JSON.parse(localStorage.getItem('andoza-ai-room-draft')!).state.userFurniture[0]).toMatchObject({ priceUzs: 700_000, unsent: { priceUzs: expect.any(Number) } })
  })
})

describe('an edit the server has', () => {
  it('is not undone by a list asked for before it', async () => {
    const list = held()
    holdList = list.until
    act(() => { window.dispatchEvent(new Event('focus')) })
    await settle()
    setPrice(700_000)
    await settle()
    expect(a().unsent).toBeUndefined()
    await list.go()
    expect(a().priceUzs).toBe(700_000)
  })

  it('nor by the list kept from before it, when another room is opened', async () => {
    setPrice(700_000)
    await settle()
    act(() => { const { userFurniture } = useRoomStore.getState(); useRoomStore.getState().resetRoom(); useRoomStore.setState({ userFurniture }) })
    await settle()
    expect(a().priceUzs).toBe(700_000)
  })
})

it('a price typed digit by digit goes one request at a time, the last one last', async () => {
  const first = held()
  holdPatch = first.until
  setPrice(7)
  setPrice(70)
  setPrice(700)
  await settle()
  expect(patches).toEqual(['{"price_uzs":7}'])
  holdPatch = null
  await first.go()
  expect(patches).toEqual(['{"price_uzs":7}', '{"price_uzs":700}'])
  expect(a()).toMatchObject({ priceUzs: 700 })
  expect(a().unsent).toBeUndefined()
  expect(server[0].price_uzs).toBe(700)
})

// M-2 of the check of PR #721: a price of 12.5 was refused (422), held back every later edit of that model, and was
// sent again each time the person came back.
describe('an edit the server refuses', () => {
  const setKind = (kind: 'shkaf') => act(() => { useRoomStore.getState().setUserFurnitureCategory('a', kind); void sendModelEdits('a') })

  it.each([422, 400, 403, 413])('%i: holds back no other, is not sent again, and the server is followed', async (status) => {
    refuses = (p) => ('price_uzs' in p ? status : undefined)
    offline = true
    setPrice(12.5)
    setKind('shkaf')
    await settle()
    offline = false
    await focus()
    expect(server[0]).toMatchObject({ category: 'shkaf', price_uzs: 600_000 })
    expect(a().unsent).toBeUndefined()
    const sent = patches.length
    await focus()
    await focus()
    expect(patches).toHaveLength(sent)
    expect(a()).toMatchObject({ category: 'shkaf', priceUzs: 600_000 })
  })

  it('and one typed in its place meanwhile goes', async () => {
    refuses = (p) => (p.price_uzs === 12.5 ? 422 : undefined)
    setPrice(12.5)
    setPrice(12_500)
    await settle()
    expect(server[0].price_uzs).toBe(12_500)
    expect(a().unsent).toBeUndefined()
  })

  it.each([401, 408, 429, 500, 503])('%i: not a word about the edit, which waits and goes later', async (status) => {
    refuses = () => status
    setPrice(700_000)
    await settle()
    expect(a().unsent).toEqual({ priceUzs: expect.any(Number) })
    refuses = () => undefined
    await focus()
    expect(server[0].price_uzs).toBe(700_000)
    expect(a().unsent).toBeUndefined()
  })
})
