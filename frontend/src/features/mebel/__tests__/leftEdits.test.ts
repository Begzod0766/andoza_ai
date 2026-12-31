import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newProject, type FurnitureProject } from '@/features/mebel/engine'
import type { MebelProject } from '@/lib/api'
import { changedSince, editsLeft } from '../leftEdits'
import { fingerprint } from '../openProject'
import { readMebelDraft, writeMebelDraft } from '../projectDraft'
import { saveBegan } from '../savesUnderWay'

const base = newProject('Oshxona')
const wide = (w: number): FurnitureProject => ({ ...base, cabinets: [{ ...base.cabinets[0], width: w }] })
const mark = (w: number) => fingerprint({ name: 'Oshxona', data: wide(w) })
const [v1, v2, v3] = ['2027-01-01T08:00:01+00:00', '2027-01-01T08:00:01.250000+00:00', '2027-01-01T08:00:02+00:00']
const copy = { id: 'p1', name: 'Oshxona', data: wide(600), updated_at: v2 } as MebelProject
/** A draft of a page: the width on its screen, the version it was made on, and the widths it had sent unanswered. */
const left = (writer: string, w: number, { on = v2, sent = [] as number[], editedAt = 1 } = {}) =>
  writeMebelDraft({ userId: 'u1', projectId: 'p1', name: 'Oshxona', data: wide(w), baseUpdatedAt: on, known: [600, ...sent].map(mark), editedAt, writer })
const found = () => {
  const edits = editsLeft('u1', 'p1', copy)
  return edits && [edits.draft.writer, edits.goOn ? 'goes on' : 'offered']
}
const kept = (writer: string) => readMebelDraft('u1', 'p1', writer) !== null

beforeEach(() => localStorage.clear())

describe('the edits a project finds on this device as it opens', () => {
  it('none', () => expect(found()).toBeNull())

  it('one the server does not have is offered', () => {
    left('a', 700)
    expect(found()).toEqual(['a', 'offered'])
  })

  it('one the server has goes', () => {
    left('a', 600)
    expect(found()).toBeNull()
    expect(kept('a')).toBe(false)
  })

  it('but not while a size sent before it may still land on that version: it is saved once more', () => {
    left('a', 600, { sent: [701] })
    expect(found()).toEqual(['a', 'goes on'])
  })

  it('on another version none of those can land', () => {
    left('a', 600, { on: v1, sent: [701] })
    expect(found()).toBeNull()
  })

  // saver-6 of the recheck of PR #703: the project could not be read, and opened from memory.
  describe('and the copy at hand is older than the one they were made on', () => {
    it('equal to it, they are gone on from: that is not what the server has now', () => {
      left('a', 600, { on: v3 })
      expect(found()).toEqual(['a', 'goes on'])
      expect(kept('a')).toBe(true)
    })

    it('other than it, they are offered, and nobody is said to have changed the project since', () => {
      left('a', 700, { on: v3 })
      expect(found()).toEqual(['a', 'offered'])
      expect(changedSince(readMebelDraft('u1', 'p1')!, copy)).toBe(false)
    })

    it('left a moment ago, their save still on its way, they are gone on from', () => {
      left('a', 700, { on: v3 })
      saveBegan({ projectId: 'p1', writer: 'a', done: Promise.resolve(), handOver() {} })
      expect(found()).toEqual(['a', 'goes on'])
    })
  })

  // Kept, it would be offered as unsaved once the newer one is saved.
  it('nor is it kept behind a newer one', () => {
    left('a', 600, { sent: [701] })
    left('b', 650, { editedAt: 2 })
    expect(found()).toEqual(['b', 'offered'])
    expect(kept('a')).toBe(false)
  })

  it('the page of one that goes is told to send nothing more', () => {
    const handOver = vi.fn()
    left('a', 600, { on: v1, sent: [701] })
    saveBegan({ projectId: 'p1', writer: 'a', done: Promise.resolve(), handOver })
    expect(found()).toBeNull()
    expect(handOver).toHaveBeenCalledTimes(1)
  })
})
