import { describe, expect, it } from 'vitest'
import type { UserModelOut } from '@/lib/api'
import type { UserFurnitureEntry } from '@/store/types'
import { edited, isMade, isPart, mergeShelf, serverIdOf } from '../userShelf'

const row = (id: string, over: Partial<UserModelOut> = {}): UserModelOut => ({
  id, name: `Model ${id}`, category: 'divan', placement: 'pol', price_uzs: 1_000_000, scale: 1,
  size_w_m: 2, size_d_m: 0.9, size_h_m: 0.8, has_textures: true, url: `https://x/${id}.glb`,
  thumbnail_url: null, content_type: 'model/gltf-binary', size_bytes: 10, created_at: '2027-01-01T00:00:00Z',
  mebel_project_id: null, mebel_part: null, version: 1, is_empty: false, price_incomplete: false, has_base: false,
  ...over,
})
/** A row's size, as an entry has it. */
const SIZE = { w: 2, d: 0.9, h: 0.8 }
/** What a row says that can be edited, as an entry has it. */
const SAID = { category: 'divan', placement: 'pol', priceUzs: 1_000_000 } as const
const made = (id: string, over: Partial<UserModelOut> = {}) =>
  row(id, { mebel_part: 'floor', mebel_project_id: 'p1', version: 3, has_base: true, ...over })
const entry = (id: string, over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry => ({
  id, name: `Entry ${id}`, emoji: '📦', blobId: id, modelPath: `blob:${id}`, scale: 1,
  sizeM: { w: 1, d: 1, h: 1 }, hasTextures: false, ...over,
})
const madeEntry = (id: string, over: Partial<UserFurnitureEntry> = {}) => entry(id, {
  name: `Model ${id}`, serverId: id, blobId: `${id}:v3`, version: 3, mebelPart: 'floor', mebelProjectId: 'p1',
  priceUzs: 1_000_000, priceIncomplete: false, hasBase: true, ...over,
})

describe('an ordinary model', () => {
  // The same entry, and not an equal one: a new one is a set() of the store, which ends in a write over what
  // another tab has kept since. It used to stay so whatever the row said (Codex, 2027-01-02, finding 8).
  it('already linked, by its server id or its own id, is the very same one when its row says nothing new', () => {
    const a = entry('local-a', { serverId: 'a', ...SAID }), b = entry('b', SAID)
    const { shelf, empty, stale } = mergeShelf([a, b], [row('a'), row('b')])
    expect(shelf).toHaveLength(2)
    expect(shelf[0]).toBe(a)
    expect(shelf[1]).toBe(b)
    expect([empty, stale]).toEqual([[], []])
  })

  it('takes the price, the kind and the place another device gave it, and nothing else', () => {
    const a = entry('local-a', { serverId: 'a', ...SAID }), b = entry('b', SAID)
    const told = { price_uzs: 900_000, category: 'shkaf', placement: 'devor', name: 'Boshqa nom', url: 'https://x/other.glb', size_w_m: 3 }
    const { shelf } = mergeShelf([a, b], [row('a', told), row('b', told)])
    const news = { priceUzs: 900_000, category: 'shkaf', placement: 'devor' }
    expect(shelf).toEqual([{ ...a, ...news }, { ...b, ...news }])
  })

  it('keeps what the server was never told: no device can empty it', () => {
    const a = entry('a', { serverId: 'a', ...SAID })
    expect(mergeShelf([a], [row('a', { price_uzs: null, category: null, placement: null })]).shelf[0]).toBe(a)
  })

  it('keeps an edit made here that the server has not confirmed, and takes the rest', () => {
    const a = edited(entry('a', { serverId: 'a', ...SAID }), { priceUzs: 5 })
    expect(a).toMatchObject({ priceUzs: 5, unsent: { priceUzs: expect.any(Number) } })
    const { shelf } = mergeShelf([a], [row('a', { price_uzs: 900_000, category: 'shkaf' })])
    expect(shelf[0]).toEqual({ ...a, category: 'shkaf' })
  })

  it('links up with the entry of the same name and size that lost its link', () => {
    const lost = entry('local', { name: 'Divan', sizeM: { w: 2.0004, d: 0.9, h: 0.8 } })
    const { shelf } = mergeShelf([lost], [row('s1', { name: 'Divan' })])
    expect(shelf).toEqual([{ ...lost, serverId: 's1', remoteUrl: 'https://x/s1.glb', ...SAID }])
  })

  // Codex, 2027-01-02, finding 1: the name alone gave it another model's id, and deleting it here deleted that model.
  it.each([['wider', { w: 2.01, d: 0.9, h: 0.8 }], ['lower', { w: 2, d: 0.9, h: 0.7 }], ['of no known size', { w: 0, d: 0, h: 0 }]])(
    'of the same name but %s is another model: both stand on the shelf', (_, sizeM) => {
      const other = entry('local', { name: 'Divan', sizeM })
      const { shelf } = mergeShelf([other], [row('s1', { name: 'Divan' })])
      expect(shelf.map((e) => [e.id, e.serverId])).toEqual([['local', undefined], ['s1', 's1']])
      expect(shelf[0]).toBe(other)
    })

  it('two rows of one name link to one entry only; the other is a model of its own', () => {
    const { shelf } = mergeShelf([entry('local', { name: 'Divan', sizeM: SIZE })], [row('s1', { name: 'Divan' }), row('s2', { name: 'Divan' })])
    expect(shelf.map((e) => [e.id, e.serverId])).toEqual([['local', 's1'], ['s2', 's2']])
  })

  it('takes the twin an old double merge left off the shelf', () => {
    const original = entry('local', { serverId: 's1', ...SAID }), twin = entry('s1', { serverId: 's1' })
    expect(mergeShelf([original, twin], [row('s1')]).shelf).toEqual([original])
    expect(mergeShelf([twin, original], [row('s1')]).shelf).toEqual([original])
  })

  it('not seen before is added, its file to be fetched when needed', () => {
    const { shelf } = mergeShelf([], [row('s1', { thumbnail_url: 'https://x/s1.jpg' })])
    expect(shelf).toEqual([{
      id: 's1', name: 'Model s1', emoji: '📦', blobId: 's1', modelPath: '', serverId: 's1', remoteUrl: 'https://x/s1.glb',
      thumbnailUrl: 'https://x/s1.jpg', scale: 1, sizeM: { w: 2, d: 0.9, h: 0.8 }, hasTextures: true,
      category: 'divan', placement: 'pol', priceUzs: 1_000_000,
    }])
    expect(isMade(shelf[0])).toBe(false)
  })
})

describe('a part taken off a model', () => {
  const marked = entry('part', { name: 'Stul', part: true, sizeM: SIZE })
  const old = entry('part', { name: 'Stul', emoji: '🧩', sizeM: SIZE }) // from before the mark

  it.each([['marked as one', marked], ['known by its sign only', old]])('%s is linked to no model, whatever its name and size', (_, part) => {
    expect(isPart(part)).toBe(true)
    const { shelf } = mergeShelf([part], [row('s1', { name: 'Stul' })])
    expect(shelf.map((e) => [e.id, e.serverId])).toEqual([['part', undefined], ['s1', 's1']])
    expect(shelf[0]).toBe(part)
  })

  it.each([['marked as one', marked], ['known by its sign only', old]])('%s and linked by an earlier guess is let go of, and the model has its own place', (_, part) => {
    const wrong = { ...part, serverId: 's1', remoteUrl: 'https://x/s1.glb' }
    expect(serverIdOf(wrong)).toBeUndefined() // nor is a delete sent before the list is read
    const { shelf } = mergeShelf([wrong], [row('s1', { name: 'Stul' })])
    expect(shelf.map((e) => [e.id, e.serverId, e.remoteUrl])).toEqual([['part', undefined, undefined], ['s1', 's1', 'https://x/s1.glb']])
    expect(mergeShelf(shelf, [row('s1', { name: 'Stul' })]).shelf[0]).toBe(shelf[0])
  })

  it('is told from a model by more than its name', () => {
    expect(isPart(entry('a', { name: 'Stul' }))).toBe(false)
    expect(serverIdOf(entry('a', { serverId: 's1' }))).toBe('s1')
  })
})

describe('an edit made here', () => {
  it('is marked once for each thing edited', () => {
    const kind = edited(edited(entry('a', { serverId: 's1' }), { priceUzs: 5 }), { category: 'shkaf' })
    const e = edited(kind, { priceUzs: 7 })
    expect(e).toMatchObject({ priceUzs: 7, category: 'shkaf', unsent: { priceUzs: expect.any(Number), category: kind.unsent!.category } })
    expect(Object.keys(e.unsent!)).toHaveLength(2)
    // each edit has a time of its own, however fast they come
    expect([kind.unsent!.priceUzs! < kind.unsent!.category!, kind.unsent!.category! < e.unsent!.priceUzs!]).toEqual([true, true])
  })

  it.each([
    ['a part', entry('a', { part: true, serverId: 's1' })],
    ['a model the server does not have', entry('a')],
    ['a made piece, which is edited on /mebel only', madeEntry('m')],
  ])('of %s has nowhere to go, and is not marked', (_, e) => {
    expect(edited(e, { priceUzs: 5 })).toEqual({ ...e, priceUzs: 5 })
  })
})

describe('a made piece', () => {
  it('that is empty is on no shelf', () => {
    expect(mergeShelf([madeEntry('m')], [made('m', { is_empty: true, url: '', version: 4 })]))
      .toEqual({ shelf: [], empty: ['m'], emptyVersions: { m: 4 }, stale: [] })
  })

  it('ignores out-of-order versions, including on either side of an empty row', () => {
    const off = mergeShelf([], [made('m', { version: 4, is_empty: true })])
    for (const version of [3, 4]) {
      expect(mergeShelf([], [made('m', { version })], off.empty, off.emptyVersions)).toEqual(off)
    }
    const on = mergeShelf([], [made('m', { version: 5 })], off.empty, off.emptyVersions)
    expect(on.empty).toEqual([])
    expect(on.emptyVersions).toBeUndefined()
    expect(mergeShelf(on.shelf, [made('m', { version: 4, is_empty: true })])).toEqual(on)
  })

  it('not seen before is added with what it is made of, its file kept per version', () => {
    const { shelf, empty, stale } = mergeShelf([], [made('m', { price_incomplete: true })])
    expect(shelf).toHaveLength(1)
    expect(shelf[0]).toMatchObject({
      id: 'm', serverId: 'm', blobId: 'm:v3', modelPath: '', remoteUrl: 'https://x/m.glb', version: 3,
      mebelPart: 'floor', mebelProjectId: 'p1', priceIncomplete: true, hasBase: true, sizeM: { w: 2, d: 0.9, h: 0.8 },
    })
    expect(isMade(shelf[0])).toBe(true)
    expect([empty, stale]).toEqual([[], []])
  })

  it('of the same version takes the words of its row, and its file stays', () => {
    const e = madeEntry('m')
    const { shelf, stale } = mergeShelf([e], [made('m', {
      name: 'Yangi nom', price_uzs: null, mebel_project_id: null, price_incomplete: true, has_base: false, url: 'https://x/other.glb',
    })])
    expect(shelf).toEqual([{
      ...e, name: 'Yangi nom', priceUzs: undefined, mebelProjectId: undefined, priceIncomplete: true, hasBase: false,
    }])
    expect(stale).toEqual([])
    expect(mergeShelf([e], [made('m')]).shelf[0]).toBe(e) // nothing new: the same entry
  })

  it('of another version is left as it is until its file is here', () => {
    const e = madeEntry('m'), r = made('m', { version: 4, name: 'Yangi nom', size_w_m: 3 })
    const { shelf, empty, stale } = mergeShelf([e], [r])
    expect(shelf[0]).toBe(e)
    expect(empty).toEqual([])
    expect(stale).toEqual([r])
  })

  it('kept as an ordinary model by an app older than this is refreshed whole', () => {
    const e = entry('m', { serverId: 'm' }), r = made('m')
    expect(mergeShelf([e], [r])).toEqual({ shelf: [e], empty: [], stale: [r] })
  })

  it('the answer does not name is on no shelf', () => {
    expect(mergeShelf([madeEntry('m')], [])).toEqual({ shelf: [], empty: ['m'], stale: [] })
  })

  it('named like a model still uploading does not link to it', () => {
    const uploading = entry('local', { name: 'Oshxona', sizeM: SIZE })
    const { shelf } = mergeShelf([uploading], [made('m', { name: 'Oshxona' })])
    expect(shelf[0]).toBe(uploading)
    expect(shelf[1]).toMatchObject({ id: 'm', serverId: 'm', mebelPart: 'floor' })
  })
})

describe('the whole shelf', () => {
  it('keeps a pending upload edit and a detached part while a made piece is emptied and refilled', () => {
    const part = entry('part', { part: true, name: 'Stul', sizeM: SIZE })
    const upload = edited(entry('local', { serverId: 'u' }), { priceUzs: 420_000 })
    const rows = [row('u', { category: 'shkaf' }), row('other', { name: 'Stul' })]
    const off = mergeShelf([part, upload, madeEntry('m')], [...rows, made('m', { is_empty: true, version: 4 })])
    const late = mergeShelf(off.shelf, [...rows, made('m')], off.empty, off.emptyVersions)
    expect(late.emptyVersions).toEqual({ m: 4 })
    expect(late.shelf.map(e => e.id)).toEqual(['part', 'local', 'other'])
    const on = mergeShelf(late.shelf, [...rows, made('m', { version: 5 })], late.empty, late.emptyVersions)
    expect(on.shelf[0]).toBe(part)
    expect(serverIdOf(on.shelf[0])).toBeUndefined()
    expect(on.shelf[1]).toMatchObject({ priceUzs: 420_000, unsent: upload.unsent, category: 'shkaf' })
    expect(on.shelf[3]).toMatchObject({ id: 'm', version: 5, blobId: 'm:v5' })
    expect(on.empty).toEqual([])
  })

  const current = [
    entry('part', { emoji: '🧩' }), madeEntry('m1'), entry('local', { serverId: 's1' }), entry('lost', { name: 'Divan', sizeM: SIZE }),
    madeEntry('gone'), madeEntry('m2'), entry('offline', { serverId: 'not-in-answer' }),
  ]
  const rows = [row('new'), row('s1'), row('s2', { name: 'Divan' }), made('m1', { price_uzs: 5 }), made('m2', { version: 9 }), made('m3', { is_empty: true, url: '' })]

  it('keeps its order, and everything that is only here', () => {
    const { shelf } = mergeShelf(current, rows)
    expect(shelf.map((e) => e.id)).toEqual(['part', 'm1', 'local', 'lost', 'm2', 'offline', 'new'])
    expect(shelf[0]).toBe(current[0])
    expect(shelf[5]).toBe(current[6])
  })

  it('merged twice is as merged once', () => {
    const once = mergeShelf(current, rows)
    const twice = mergeShelf(once.shelf, rows, once.empty)
    expect(twice).toEqual(once)
    twice.shelf.forEach((e, i) => expect(e).toBe(once.shelf[i]))
    expect(once.empty).toEqual(['m3', 'gone'])
  })

  it('forgets that a piece was empty once it has a file again', () => {
    const { shelf, empty } = mergeShelf([], [made('m')], ['m', 'other'])
    expect(shelf.map((e) => e.id)).toEqual(['m'])
    expect(empty).toEqual(['other'])
  })

  it('leaves what it was given alone', () => {
    const before = structuredClone({ current, rows })
    mergeShelf(current, rows)
    expect({ current, rows }).toEqual(before)
  })
})
