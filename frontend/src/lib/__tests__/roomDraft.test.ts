import { beforeEach, describe, expect, it } from 'vitest'
import {
  claimRoomDrafts, clearAllRoomDrafts, clearRoomDraft, draftStanding, markRoomDraft, readRoomDraft, roomDraftKey,
  shouldOfferDraft, writeRoomDraft, ROOM_DRAFT_PREFIX,
} from '@/lib/roomDraft'
import { DEFAULT_DESIGN_STATE, persistableDesignState } from '@/store/roomStore'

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

// D-1 and D-4 of the check of PR #721: what the question says of the two copies, and which one it advises.
describe('draftStanding', () => {
  const T1 = '2026-12-20T09:59:00.000000+00:00'
  const draft = { v: 1 as const, userId: 'u1', roomId: 'r1', writer: 'tab', isDirty: true as const, payload: PAYLOAD, baseUpdatedAt: T0, editedAt: 0 }

  it.each([['long before', -1e9], ['long after', 1e9]])("the server's copy is the one edited: not changed, and it has none of this (its clock %s this one)", (_, ms) => {
    for (const sent of [undefined, true]) {
      expect(draftStanding({ ...draft, sent, editedAt: Date.parse(T0) + ms }, { updated_at: T0 })).toEqual({ changed: false, maybeSaved: false })
    }
  })

  it.each([['before', 1e9], ['after', -1e9]])('another one: changed, were it saved %s the edit by the clocks', (_, ms) => {
    const d = { ...draft, editedAt: Date.parse(T1) + ms }
    expect(draftStanding(d, { updated_at: T1 })).toEqual({ changed: true, maybeSaved: false })
    expect(draftStanding({ ...d, sent: true }, { updated_at: T1 })).toEqual({ changed: true, maybeSaved: true })
  })

  it('no copy to compare with (offline): changed only if a save was refused', () => {
    expect(draftStanding(draft, null)).toEqual({ changed: false, maybeSaved: false })
    expect(draftStanding({ ...draft, sent: true }, null)).toEqual({ changed: false, maybeSaved: true })
    expect(draftStanding({ ...draft, conflict: true }, null)).toEqual({ changed: true, maybeSaved: false })
  })

  it('kept before it was noted whether a save was sent: it may have been', () => {
    expect(draftStanding({ ...draft, writer: undefined }, { updated_at: T1 })).toEqual({ changed: true, maybeSaved: true })
  })
})

describe('the note that a save was sent', () => {
  it('stays across later edits, until it is answered', () => {
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { sent: true })
    writeRoomDraft('u1', 'r1', T0, { ...PAYLOAD, name: 'B' })
    expect(readRoomDraft('u1', 'r1')?.sent).toBe(true)
    markRoomDraft('u1', 'r1', { conflict: true })
    expect(readRoomDraft('u1', 'r1')).toMatchObject({ sent: true, conflict: true, payload: { name: 'B' } })
    markRoomDraft('u1', 'r1', { sent: false })
    expect(readRoomDraft('u1', 'r1')?.sent).toBeUndefined()
  })

  it('goes with a confirmed save: an edit made after it was sent has not been sent', () => {
    const t = Date.parse(T0)
    writeRoomDraft('u1', 'r1', T0, PAYLOAD, { editedAt: t + 2000, sent: true })
    clearRoomDraft('u1', 'r1', t + 1000, '2026-12-20T10:00:01Z')
    expect(readRoomDraft('u1', 'r1')).toMatchObject({ baseUpdatedAt: '2026-12-20T10:00:01Z' })
    expect(readRoomDraft('u1', 'r1')?.sent).toBeUndefined()
  })
})
