import { beforeEach, describe, expect, it } from 'vitest'
import {
  claimRoomDrafts, clearAllRoomDrafts, clearRoomDraft, readRoomDraft, roomDraftKey,
  shouldOfferDraft, writeRoomDraft, ROOM_DRAFT_PREFIX,
} from '@/lib/roomDraft'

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

  it('offers a draft edited after the server copy was saved', () => {
    const editedAt = Date.parse(T0) + 60_000
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: null, editedAt }, { updated_at: T0, state: {} })).toBe(true)
  })

  it('does not offer one older than a copy saved elsewhere since', () => {
    const editedAt = Date.parse(T0) - 60_000
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: '2026-12-19T00:00:00Z', editedAt }, { updated_at: T0, state: {} })).toBe(false)
  })

  it('always offers one whose save was refused (409)', () => {
    const editedAt = Date.parse(T0) - 60_000
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: 'x', editedAt, conflict: true }, { updated_at: T0, state: {} })).toBe(true)
  })

  it('does not offer what the server already has', () => {
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: T0, editedAt: 0 }, { updated_at: T0, state: PAYLOAD.state, name: 'Oshxona' })).toBe(false)
  })

  it('nothing to offer without a draft or a server copy', () => {
    expect(shouldOfferDraft(null, { updated_at: T0 })).toBe(false)
    expect(shouldOfferDraft({ ...base, baseUpdatedAt: T0, editedAt: 0 }, null)).toBe(false)
  })
})
