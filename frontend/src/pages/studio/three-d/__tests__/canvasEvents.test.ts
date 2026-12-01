/** The studio canvas listens for no `dblclick` (phone QA #414 3a): iOS may hold taps for a page that does. */
import { describe, it, expect, vi } from 'vitest'
import { eventsWithoutDblClick } from '../canvasEvents'

describe('eventsWithoutDblClick', () => {
  it('keeps every r3f handler but the double click, and attaches no dblclick listener', () => {
    let state: Record<string, unknown> = { events: {}, internal: {} }
    const store = Object.assign(() => state, {
      getState: () => state,
      setState: (fn: (s: typeof state) => Partial<typeof state>) => { state = { ...state, ...fn(state) } },
    }) as never
    const m = eventsWithoutDblClick(store)
    expect(Object.keys(m.handlers!)).not.toContain('onDoubleClick')
    expect(Object.keys(m.handlers!)).toEqual(expect.arrayContaining(['onClick', 'onPointerDown', 'onPointerUp', 'onPointerMove']))
    state = { ...state, events: m, set: (fn: (s: typeof state) => Partial<typeof state>) => { state = { ...state, ...fn(state) } } }
    const el = document.createElement('div')
    const add = vi.spyOn(el, 'addEventListener')
    m.connect!(el)
    const types = add.mock.calls.map((c) => c[0])
    expect(types).toContain('pointerdown')
    expect(types).toContain('click')
    expect(types).not.toContain('dblclick')
  })
})
