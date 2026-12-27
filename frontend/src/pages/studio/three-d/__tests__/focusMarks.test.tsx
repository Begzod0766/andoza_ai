import { StrictMode } from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, renderHook, act } from '@testing-library/react'
import { FocusButton } from '../SiblingRoomLayout'
import { keepFocusOnNextSwitch, useRoomFocus } from '../useRoomFocus'

describe('room marks', () => {
  it('a mark shows its room name, cut at 16 with the full name in its title', () => {
    render(<FocusButton focused={false} onClick={() => {}} name="Yotoqxona bolalar uchun katta" />)
    const mark = screen.getByRole('button')
    expect(mark).toHaveTextContent('Yotoqxona bolala…')
    expect(mark.getAttribute('title')).toContain('Yotoqxona bolalar uchun katta')
  })

  it('the active room\'s mark is styled apart from the others', () => {
    const { rerender } = render(<FocusButton focused={false} onClick={() => {}} name="Oshxona" />)
    const plain = screen.getByRole('button').getAttribute('data-active')
    rerender(<FocusButton focused={false} onClick={() => {}} name="Oshxona" active />)
    expect(screen.getByRole('button').getAttribute('data-active')).toBe('true')
    expect(plain).not.toBe('true')
  })
})

describe('useRoomFocus', () => {
  it('opens focused on the room; a switch to another room focuses that one, even from the flat view', () => {
    const { result, rerender } = renderHook(({ id }) => useRoomFocus(id, ''), { initialProps: { id: 'r1' } })
    expect(result.current[0]).toBe('r1')
    act(() => result.current[1](null)) // the user opens the whole flat
    expect(result.current[0]).toBeNull()
    rerender({ id: 'r2' })
    expect(result.current[0]).toBe('r2')
  })

  it('?focus=0 opens the flat', () => {
    const { result } = renderHook(() => useRoomFocus('r1', '?focus=0'))
    expect(result.current[0]).toBeNull()
  })
})

describe('a neighbouring room\'s mark opens that room', () => {
  // Prod (2026-11-07): a sibling's mark only showed that room alone, while the header, the stages and
  // every edit stayed on the room in the URL. "Flat" then "Room" went back to that other room.
  it('a mark of a room not shown alone opens it; the mark of the one shown alone goes back to the flat', async () => {
    const { siblingMarkTap } = await import('@/lib/roomFocus')
    expect(siblingMarkTap(null, 'mehmonxona')).toBe('open')
    expect(siblingMarkTap('room', 'mehmonxona')).toBe('open')
    expect(siblingMarkTap('mehmonxona', 'mehmonxona')).toBe('flat')
  })
})

describe('a tap on a neighbouring room (2026-12-19)', () => {
  it('opens it in the flat view: only its focus button shows a room alone', () => {
    const { result, rerender } = renderHook(({ id }) => useRoomFocus(id, ''), { initialProps: { id: 'r1' } })
    act(() => result.current[1](null)) // the whole flat is showing
    keepFocusOnNextSwitch() // the neighbour r2 is tapped
    rerender({ id: 'r2' })
    expect(result.current[0]).toBeNull()
    // The next switch, from the ⋮ list or a focus button, focuses the room again as before.
    rerender({ id: 'r3' })
    expect(result.current[0]).toBe('r3')
  })

  it('hands a room shown alone over to the room opened', () => {
    const { result, rerender } = renderHook(({ id }) => useRoomFocus(id, ''), { initialProps: { id: 'r1' } })
    expect(result.current[0]).toBe('r1')
    keepFocusOnNextSwitch()
    rerender({ id: 'r2' })
    expect(result.current[0]).toBe('r2')
  })

  // StudioPage takes the 3D page down while the next room loads, so the room opened gets a new page
  // (flatViewAfterSwitch.test.tsx has the real one).
  it.each([['', undefined], [' (StrictMode)', StrictMode]])('stays in the flat view on a new page too%s', (_, wrapper) => {
    const first = renderHook(() => useRoomFocus('r1', ''), { wrapper })
    act(() => first.result.current[1](null))
    keepFocusOnNextSwitch()
    first.unmount()
    const second = renderHook(() => useRoomFocus('r2', ''), { wrapper })
    expect(second.result.current[0]).toBeNull()
    // Once: a room opened later, not by a tap on it, is shown alone again.
    second.unmount()
    expect(renderHook(() => useRoomFocus('r3', ''), { wrapper }).result.current[0]).toBe('r3')
  })

  it('hands a room shown alone over on a new page too', () => {
    const first = renderHook(() => useRoomFocus('r1', ''))
    keepFocusOnNextSwitch()
    first.unmount()
    expect(renderHook(() => useRoomFocus('r2', '')).result.current[0]).toBe('r2')
  })
})
