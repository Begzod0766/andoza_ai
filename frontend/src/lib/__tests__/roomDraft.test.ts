import { beforeEach, describe, expect, it } from 'vitest'
import {
  claimRoomDrafts, clearAllRoomDrafts, clearRoomDraft, draftStanding, markRoomDraft, readRoomDraft, roomDraftKey,
  sentOf, shouldOfferDraft, writeRoomDraft, ROOM_DRAFT_PREFIX,
} from '@/lib/roomDraft'
import { leftOutOf } from '@/lib/draftPictures'
import { DEFAULT_DESIGN_STATE, persistableDesignState } from '@/store/roomStore'
import type { DesignState } from '@/store/types'

const PAYLOAD = { name: 'Oshxona', state: { furniture: [{ id: 'f1' }] } }
const T0 = '2026-12-20T09:00:00.000000+00:00'

beforeEach(() => localStorage.clear())

describe('roomDraft', () => {
  it('is kept per account and per room, with its base updated_at', () => {
    expect(writeRoomDraft('u1', 'r1', T0, PAYLOAD, { editedAt: 5 })).toBe(true)
    const d = readRoomDraft('u1', 'r1')
    expect(d).toMatchObject({ roomId: 'r1', userId: 'u1', isDirty: true, baseUpdatedAt: T0, editedAt: 5, payload: PAYLOAD })
    expect(localStorage.getItem(roomDraftKey('u1', 'r1'))).not.toBeNull()
    expect(readRoomDraft('u1', 'r2')).toBeNull()
  })

  it('restores a draft left by a previous build with a boolean sent flag', () => {
    const key = roomDraftKey('u1', 'r1')
    writeRoomDraft('u1', 'r1', T0, PAYLOAD)
    const old = { ...readRoomDraft('u1', 'r1'), sent: true }
    localStorage.setItem(key, JSON.stringify(old))
    const draft = readRoomDraft('u1', 'r1')!
    expect(draftStanding(draft, { updated_at: 'T1' })).toEqual({ changed: true, maybeSaved: true })
    expect(writeRoomDraft('u1', 'r1', T0, PAYLOAD, draft)).toBe(true)
    expect(readRoomDraft('u1', 'r1')?.payload).toEqual(PAYLOAD)
  })

  it('another account on the same device never sees it', () => {
    writeRoomDraft('u1', 'r1', T0, PAYLOAD)
    expect(readRoomDraft('u2', 'r1')).toBeNull()
    // A value copied under the other account's key is refused too.
    localStorage.setItem(roomDraftKey('u2', 'r1'), localStorage.getItem(roomDraftKey('u1', 'r1'))!)
    expect(readRoomDraft('u2', 'r1')).toBeNull()
  })

  it('a sign-in as someone else clears the drafts, the wizard one included', () => {
    expect(claimRoomDrafts('u1')).toBe(false)
    writeRoomDraft('u1', 'r1', T0, PAYLOAD)
    localStorage.setItem(ROOM_DRAFT_PREFIX, '{"state":{}}')
    expect(claimRoomDrafts('u1')).toBe(false)
    expect(readRoomDraft('u1', 'r1')).not.toBeNull()
    expect(claimRoomDrafts('u2')).toBe(true)
    expect(readRoomDraft('u1', 'r1')).toBeNull()
    expect(localStorage.getItem(ROOM_DRAFT_PREFIX)).toBeNull()
  })

  it('sign-out clears every room draft and nothing else', () => {
    writeRoomDraft('u1', 'r1', T0, PAYLOAD)
    writeRoomDraft('u1', 'r2', T0, PAYLOAD)
    localStorage.setItem(ROOM_DRAFT_PREFIX, '{}')
    localStorage.setItem('uy-tamir-auth', 'keep')
    clearAllRoomDrafts()
    expect(readRoomDraft('u1', 'r1')).toBeNull()
    expect(readRoomDraft('u1', 'r2')).toBeNull()
    expect(localStorage.getItem(ROOM_DRAFT_PREFIX)).toBeNull()
    expect(localStorage.getItem('uy-tamir-auth')).toBe('keep')
  })

  it('a confirmed save clears it, but not an edit made after that save started', () => {
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { editedAt: 200 })
    clearRoomDraft('u1', 'r1', 100) // the save carried edits up to 100: 200 is still unsaved
    expect(readRoomDraft('u1', 'r1')).not.toBeNull()
    clearRoomDraft('u1', 'r1', 200)
    expect(readRoomDraft('u1', 'r1')).toBeNull()
  })

  it('keeps the conflict mark across later edits', () => {
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { conflict: true })
    writeRoomDraft('u1', 'r1', T0, { ...PAYLOAD, name: 'B' })
    expect(readRoomDraft('u1', 'r1')?.conflict).toBe(true)
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { conflict: false })
    expect(readRoomDraft('u1', 'r1')?.conflict).toBeUndefined()
  })
})

describe('shouldOfferDraft', () => {
  const base = { v: 1 as const, userId: 'u1', roomId: 'r1', isDirty: true as const, payload: PAYLOAD }

  it('offers a draft made on the copy the server still has', () => {
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: T0, editedAt: 0 }, { updated_at: T0, state: {} })).toBe(true)
  })

  // The time said nothing of whether the server ever had it: an edit made with no connection was dropped without
  // a word once another device had saved the room after it (finding 3 of 2027-01-02).
  it.each([['before', 60_000], ['after', -60_000]])('offers what the server does not have, its copy saved %s the edit', (_, later) => {
    const editedAt = Date.parse(T0) + later
    for (const baseUpdatedAt of [null, '2026-12-19T00:00:00Z', T0]) {
      for (const conflict of [undefined, true]) {
        expect(shouldOfferDraft({ ...base, baseUpdatedAt, editedAt, conflict }, { updated_at: T0, state: {} })).toBe(true)
      }
    }
  })

  it('does not offer what the server already has', () => {
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: T0, editedAt: 0 }, { updated_at: T0, state: PAYLOAD.state, name: 'Oshxona' })).toBe(false)
  })

  it('the server gives the keys in an order of its own (JSONB): the same is the same', () => {
    const state = { geometry: { walls: [{ id: 'A', length: 4000 }] }, ceilingHeight: 2700, name: 'Oshxona', lights: [] }
    const stored = { name: 'Oshxona', lights: [], geometry: { walls: [{ length: 4000, id: 'A' }] }, ceilingHeight: 2700 }
    const draft = { ...base, baseUpdatedAt: T0, editedAt: 0, payload: { name: 'Oshxona', state } }
    expect(shouldOfferDraft(draft, { updated_at: T0, state: stored, name: 'Oshxona' })).toBe(false)
    expect(shouldOfferDraft(draft, { updated_at: T0, state: { ...stored, geometry: { walls: [{ length: 4001, id: 'A' }] } }, name: 'Oshxona' })).toBe(true)
  })

  it('a picture too big for the device is not in the draft, and is no difference', () => {
    const picture = `data:image/png;base64,${'A'.repeat(600_000)}`
    const design = { ...DEFAULT_DESIGN_STATE, floorTexture: picture }
    const draft = { ...base, baseUpdatedAt: T0, editedAt: 0, payload: { name: 'A', state: { designState: persistableDesignState(design) } } }
    expect(shouldOfferDraft(draft, { updated_at: T0, state: { designState: design }, name: 'A' })).toBe(false)
    expect(shouldOfferDraft(draft, { updated_at: T0, state: { designState: { ...design, ventFan: !design.ventFan } }, name: 'A' })).toBe(true)
  })

  // E-3 of the recheck of PR #721: the draft had the wall bare either way, and such an edit went without a word.
  describe('an edit of such a picture alone', () => {
    const big = (letter: string) => `data:image/jpeg;base64,${letter.repeat(70_000)}`
    const lay = (url: string, more: object = {}) => ({ kind: 'texture' as const, url, color: '#fff', repeatX: 1, repeatY: 1, ...more })
    const room = (B: object, floorTexture: string | null = big('F')) =>
      ({ ...DEFAULT_DESIGN_STATE, floorTexture, wallCoverings: { ...DEFAULT_DESIGN_STATE.wallCoverings, B } }) as DesignState
    const copy = { updated_at: T0, name: 'A', state: { designState: room(lay(big('B'))) } }
    const draftOf = (d: DesignState, more: object = { writer: 'tab', leftOut: leftOutOf(d) }) =>
      ({ ...base, baseUpdatedAt: T0, editedAt: 0, payload: { name: 'A', state: { designState: persistableDesignState(d) } }, ...more })

    it.each([
      ['taken off a wall', room({ kind: 'plaster' })], ['another put in its place', room(lay(big('C')))], ['laid another way', room(lay(big('B'), { repeatX: 2 }))],
      ['taken off the floor', room(lay(big('B')), null)], ['another put on the floor', room(lay(big('B')), big('G'))],
    ])('%s: is asked about', (_, d) => expect(shouldOfferDraft(draftOf(d), copy)).toBe(true))

    it('none: nothing is asked, in whatever order the server gives the keys', () => {
      const d = room(lay(big('B')))
      expect(shouldOfferDraft(draftOf(d), copy)).toBe(false)
      const turned = { repeatY: 1, repeatX: 1, color: '#fff', url: big('B'), kind: 'texture' }
      expect(shouldOfferDraft(draftOf(d), { ...copy, state: { designState: room(turned) } })).toBe(false)
      // kept whole, as the wizard keeps them
      expect(shouldOfferDraft({ ...draftOf(d), leftOut: undefined, payload: { name: 'A', state: { designState: d } } }, copy)).toBe(false)
    })

    it('kept before it was noted what a draft is without: nobody can tell, and nothing is asked', () => {
      expect(shouldOfferDraft(draftOf(room({ kind: 'plaster' }, null), {}), { ...copy, state: { designState: room(lay(big('B')), null) } })).toBe(false)
    })
  })

  it('a product picked for a wall or the floor is in `surfaces` only, and is a difference', () => {
    const draft = { ...base, baseUpdatedAt: T0, editedAt: 0, payload: { ...PAYLOAD, surfaces: { floor: 'm-1' } } }
    const copy = { updated_at: T0, state: PAYLOAD.state, name: 'Oshxona' }
    expect(shouldOfferDraft(draft, { ...copy, surfaces: {} })).toBe(true)
    expect(shouldOfferDraft(draft, { ...copy, surfaces: null })).toBe(true)
    expect(shouldOfferDraft(draft, { ...copy, surfaces: { floor: 'm-1' } })).toBe(false)
    expect(shouldOfferDraft({ ...draft, payload: { ...PAYLOAD, surfaces: {} } }, { ...copy, surfaces: null })).toBe(false)
  })

  it('a name given since is a difference', () => {
    const draft = { ...base, baseUpdatedAt: T0, editedAt: 0 }
    expect(shouldOfferDraft(draft, { updated_at: T0, state: PAYLOAD.state, name: 'Zal' })).toBe(true)
  })

  it('nothing to offer without a draft or a server copy', () => {
    expect(shouldOfferDraft(null, { updated_at: T0 })).toBe(false)
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: T0, editedAt: 0 }, null)).toBe(false)
  })
})

// D-1 and D-4 of the check of PR #721, and E-1 of its recheck: what the question says of the two copies, and which
// one it advises.
describe('draftStanding', () => {
  const T1 = '2026-12-20T09:59:00.000000+00:00'
  const draft = { v: 1 as const, userId: 'u1', roomId: 'r1', writer: 'tab', isDirty: true as const, payload: PAYLOAD, baseUpdatedAt: T0, editedAt: 0 }
  const itself = [sentOf(PAYLOAD)]
  const before = { ...PAYLOAD, name: 'Before' }

  it.each([['long before', -1e9], ['long after', 1e9]])("the server's copy is the one edited: not changed, and it has none of this (its clock %s this one)", (_, ms) => {
    for (const sent of [undefined, itself]) {
      expect(draftStanding({ ...draft, sent, editedAt: Date.parse(T0) + ms }, { updated_at: T0 })).toEqual({ changed: false, maybeSaved: false })
    }
  })

  it.each([['before', 1e9], ['after', -1e9]])('another one: changed, were it saved %s the edit by the clocks', (_, ms) => {
    const d = { ...draft, editedAt: Date.parse(T1) + ms }
    expect(draftStanding(d, { updated_at: T1 })).toEqual({ changed: true, maybeSaved: false })
    expect(draftStanding({ ...d, sent: itself }, { updated_at: T1 })).toEqual({ changed: true, maybeSaved: true })
  })

  it('an earlier save of these edits, whose answer never came: nobody changed it, and the later ones never arrived', () => {
    const d = { ...draft, sent: [sentOf({ ...PAYLOAD, name: 'Long before' }), sentOf(before), ...itself] }
    expect(draftStanding(d, { ...before, updated_at: T1 })).toEqual({ changed: false, maybeSaved: false })
    expect(draftStanding({ ...d, conflict: true }, { ...before, updated_at: T1 })).toEqual({ changed: false, maybeSaved: false })
    expect(draftStanding({ ...d, sent: itself }, { ...before, updated_at: T1 })).toEqual({ changed: true, maybeSaved: true })
  })

  it('only an edit before the last one was sent: this one never arrived, whoever changed the room', () => {
    expect(draftStanding({ ...draft, sent: [sentOf(before)] }, { ...before, name: 'Theirs', updated_at: T1 })).toEqual({ changed: true, maybeSaved: false })
    expect(draftStanding({ ...draft, sent: [sentOf(before)] }, null)).toEqual({ changed: false, maybeSaved: false })
  })

  it('no copy to compare with (offline): changed only if a save was refused', () => {
    expect(draftStanding(draft, null)).toEqual({ changed: false, maybeSaved: false })
    expect(draftStanding({ ...draft, sent: itself }, null)).toEqual({ changed: false, maybeSaved: true })
    expect(draftStanding({ ...draft, conflict: true }, null)).toEqual({ changed: true, maybeSaved: false })
  })

  it('kept before it was noted whether a save was sent: it may have been', () => {
    expect(draftStanding({ ...draft, writer: undefined }, { updated_at: T1 })).toEqual({ changed: true, maybeSaved: true })
  })
})

describe('sentOf', () => {
  const PIC = 'data:image/png;base64,' + 'A'.repeat(70_000)
  const lay = (url: string) => ({ kind: 'texture' as const, url, repeatX: 1, repeatY: 1 })
  const design = (B: object) => ({ ...DEFAULT_DESIGN_STATE, wallCoverings: { ...DEFAULT_DESIGN_STATE.wallCoverings, B } }) as DesignState

  it('the same of what was sent and of the copy the server gives back: the keys in another order, none picked as null', () => {
    const sent = { name: 'A', state: { ceilingHeight: 2700, furniture: [{ x: 1, y: 2 }] }, surfaces: {} }
    expect(sentOf({ surfaces: null, state: { furniture: [{ y: 2, x: 1 }], ceilingHeight: 2700 }, name: 'A' })).toEqual(sentOf(sent))
    for (const other of [{ name: 'B' }, { state: { ceilingHeight: 2701, furniture: [{ x: 1, y: 2 }] } }, { surfaces: { A: { material_id: 'm' } } }]) {
      expect(sentOf({ ...sent, ...other })).not.toEqual(sentOf(sent))
    }
  })

  it('the same of a draft without a picture too big for this device, but not of the room with it taken off or another put', () => {
    const full = design(lay(PIC))
    const kept = { name: 'A', state: { designState: persistableDesignState(full) } }
    const sent = sentOf({ name: 'A', state: { designState: full } })
    expect(sentOf(kept, leftOutOf(full))).toEqual(sent)
    expect(sentOf(kept)).not.toEqual(sent)
    expect(sentOf(kept, leftOutOf(design(lay(PIC.replace(/A$/, 'B')))))).not.toEqual(sent)
    const d = { v: 1 as const, userId: 'u1', roomId: 'r1', writer: 'tab', isDirty: true as const, payload: kept, baseUpdatedAt: T0, editedAt: 0, sent: [sent] }
    expect(draftStanding({ ...d, leftOut: leftOutOf(full) }, { updated_at: 'T1' })).toEqual({ changed: true, maybeSaved: true })
    expect(draftStanding(d, { updated_at: 'T1' })).toEqual({ changed: true, maybeSaved: false })
  })
})

describe('the note of the saves sent', () => {
  const X = { mark: 'x', walls: { ceiling: 2700, walls: {} } }

  it('stays across later edits, until they are answered', () => {
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { sent: [X] })
    writeRoomDraft('u1', 'r1', T0, { ...PAYLOAD, name: 'B' })
    expect(readRoomDraft('u1', 'r1')?.sent).toEqual([X])
    markRoomDraft('u1', 'r1', { conflict: true })
    expect(readRoomDraft('u1', 'r1')).toMatchObject({ sent: [X], conflict: true, payload: { name: 'B' } })
    markRoomDraft('u1', 'r1', { sent: [] })
    expect(readRoomDraft('u1', 'r1')?.sent).toBeUndefined()
  })

  it('each once, the last twenty', () => {
    const m = (i: number) => ({ ...X, mark: `m${i}` })
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { sent: [...Array.from({ length: 25 }, (_, i) => m(i)), m(24)] })
    expect(readRoomDraft('u1', 'r1')?.sent).toEqual(Array.from({ length: 20 }, (_, i) => m(i + 5)))
  })

  it('goes with a confirmed save: an edit made after it was sent has not been sent', () => {
    const t = Date.parse(T0)
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { editedAt: t + 2000, sent: [X] })
    clearRoomDraft('u1', 'r1', t + 1000, '2026-12-20T10:00:01Z')
    expect(readRoomDraft('u1', 'r1')).toMatchObject({ baseUpdatedAt: '2026-12-20T10:00:01Z' })
    expect(readRoomDraft('u1', 'r1')?.sent).toBeUndefined()
  })
})
