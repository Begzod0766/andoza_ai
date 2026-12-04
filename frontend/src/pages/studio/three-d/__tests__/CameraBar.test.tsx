/**
 * The bottom-left camera row (QA 2026-11-05 re-check R3, R5 and QA #18).
 *
 * jsdom has no layout, so these pin the structure the layout comes from:
 *  - R5: the camera list used to be a column INSIDE the row, so opening it
 *    widened the row's first item to the widest chip and the row re-wrapped —
 *    "My renders" dropped a line and the same tap point hit another button.
 *    The list is now laid over the row (absolutely placed above the button),
 *    and the row's own items do not change when it opens.
 *  - R3: the row's right edge comes from `cameraRowRightInset`.
 *  - QA #18: a fixed camera says that it is fixed.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { CameraBar, type CameraBarProps } from '../CameraBar'
import { RENDER_ASPECTS } from '@/lib/roomCameras'
import i18n from '@/i18n'

function props(over: Partial<CameraBarProps> = {}): CameraBarProps {
  return {
    listOpen: false, onToggleList: vi.fn(), onPick: vi.fn(),
    panorama: false, cameraStation: null,
    aspect: RENDER_ASPECTS[0], onAspect: vi.fn(),
    onRender360: vi.fn(), onRenderStill: vi.fn(),
    savedCount: 3, onOpenGallery: vi.fn(),
    viewLocked: false, onToggleLock: vi.fn(),
    showMoveRooms: true, moveRoomsOn: false, onToggleMoveRooms: vi.fn(),
    onOpenAi: vi.fn(),
    flatShown: true,
    ...over,
  }
}

const row = () => screen.getByTestId('camera-row')
/** The row's own items, by the name of each one's own button, in order. */
const rowItems = () => Array.from(row().children).map((el) => {
  const own = el.matches('button') ? el : el.querySelector(':scope > button')
  return own?.getAttribute('aria-label') ?? own?.getAttribute('title') ?? el.textContent
})

describe('CameraBar', () => {
  it('opens the camera list over the row without changing the row', () => {
    const { rerender } = render(<CameraBar {...props()} />)
    const closed = rowItems()

    rerender(<CameraBar {...props({ listOpen: true })} />)

    const list = screen.getByTestId('camera-list')
    expect(list.className).toMatch(/\babsolute\b/)
    expect(list.className).toMatch(/\bbottom-full\b/)
    // The list is not one of the row's items, and the items are as they were.
    expect(Array.from(row().children)).not.toContain(list)
    expect(rowItems()).toEqual(closed)
    expect(within(list).getAllByRole('button')).toHaveLength(5)
  })

  it('stops short of Flat and the arc while they are on screen', () => {
    render(<CameraBar {...props()} />)
    expect(screen.getByTestId('camera-bar').className).toContain('right-[13.5rem]')
    expect(screen.getByTestId('camera-bar').className).not.toMatch(/(^| )right-4( |$)/)
  })

  it('has the full width once a camera is chosen and the corners step aside', () => {
    render(<CameraBar {...props({ cameraStation: 2 })} />)
    expect(screen.getByTestId('camera-bar').className).toMatch(/(^| )right-4( |$)/)
  })

  it('a fixed camera says it is fixed, and its "Take picture" takes the still', () => {
    const onRenderStill = vi.fn()
    render(<CameraBar {...props({ cameraStation: 3, onRenderStill })} />)
    expect(screen.getByText(/qotirilgan/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Rasmga olish' }))
    expect(onRenderStill).toHaveBeenCalledTimes(1)
  })

  // Tester item 7 (spec 2026-12-04, 7A): one word "Render" named two things — the paid AI picture
  // and the free still. Each button now says which it is, and the paid one says it costs a credit.
  it('7A: the 360 camera offers the AI picture and says it costs a credit', () => {
    const onRender360 = vi.fn()
    render(<CameraBar {...props({ panorama: true, onRender360 })} />)
    const ai = screen.getByRole('button', { name: 'AI rasm — kredit sarflanadi' })
    expect(ai).toHaveTextContent('AI rasm')
    expect(within(ai).getByText('kredit')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Render' })).toBeNull()
    fireEvent.click(ai)
    expect(onRender360).toHaveBeenCalledTimes(1)
  })

  it('7A: a fixed camera\'s still is free, so its button names no credit', () => {
    render(<CameraBar {...props({ cameraStation: 1 })} />)
    expect(screen.getByRole('button', { name: 'Rasmga olish' })).not.toHaveTextContent('kredit')
    expect(screen.queryByRole('button', { name: /AI rasm/ })).toBeNull()
  })

  it('the 360 camera and the free view carry no such hint', () => {
    const { rerender } = render(<CameraBar {...props({ panorama: true })} />)
    expect(screen.queryByText(/qotirilgan/)).toBeNull()
    rerender(<CameraBar {...props()} />)
    expect(screen.queryByText(/qotirilgan/)).toBeNull()
  })

  it('opens the gallery from "My renders"', () => {
    const onOpenGallery = vi.fn()
    render(<CameraBar {...props({ onOpenGallery })} />)
    fireEvent.click(screen.getByTitle('Saqlangan rasmlar'))
    expect(onOpenGallery).toHaveBeenCalledTimes(1)
  })

  // QA 2026-11-06 1.2 (#174): on a phone the row wraps upward, so "My renders",
  // the 9:16 toggle and the "fixed" hint stand ABOVE the camera button — right
  // where the list rises. While the list is open everything but the camera
  // button is hidden in place (`invisible`: no reflow, and no taps reach it),
  // so the list opens over empty space instead of over other buttons.
  it.each([
    ['a fixed camera', { cameraStation: 2 }],
    ['the 360 camera', { panorama: true }],
    ['the free view', {}],
  ])('hides the rest of the bottom panel while the list is open (%s)', (_name, over) => {
    const { rerender } = render(<CameraBar {...props(over)} />)
    const bar = screen.getByTestId('camera-bar')
    const others = () => [
      ...Array.from(row().children).slice(1),
      ...Array.from(bar.children).filter((el) => el !== row()),
    ]
    expect(others().length).toBeGreaterThan(1)
    for (const el of others()) expect(el.getAttribute('class')).not.toMatch(/\binvisible\b/)

    rerender(<CameraBar {...props({ ...over, listOpen: true })} />)
    // The camera button and its list stay; nothing else in the panel shows.
    expect(row().children[0].className).not.toMatch(/\binvisible\b/)
    expect(row().children[0]).toContainElement(screen.getByTestId('camera-list'))
    for (const el of others()) expect(el.getAttribute('class')).toMatch(/\binvisible\b/)
  })
})

// The AI designer came out of the ⋮ menu to stand beside the move-rooms button (2026-11-22).
describe('the AI designer button', () => {
  const ai = () => screen.getByRole('button', { name: i18n.t('ai.builder_title') })

  it('stands right after the move-rooms button and opens the designer', () => {
    const p = props()
    render(<CameraBar {...p} />)
    const buttons = Array.from(row().children)
    const aiIdx = buttons.findIndex((el) => el === ai())
    expect(aiIdx).toBeGreaterThan(0)
    expect(buttons[aiIdx - 1].getAttribute('aria-pressed')).not.toBeNull() // the move-rooms toggle
    fireEvent.click(ai())
    expect(p.onOpenAi).toHaveBeenCalled()
  })

  it('follows the lock when there is no move-rooms button (a one-room flat)', () => {
    render(<CameraBar {...props({ showMoveRooms: false })} />)
    expect(ai()).toBeInTheDocument()
  })

  it('steps aside with the rest of the row while the camera list is open', () => {
    render(<CameraBar {...props({ listOpen: true })} />)
    expect(ai().className).toMatch(/\binvisible\b/)
  })
})

// The phone (spec 2026-12-01): the camera, the AI designer and the lock go up into the header
// (PhoneTopTools); what is left of the row stands under the header, away from the thumb, so
// Render is never tapped by accident.
describe('CameraBar on a phone (compact)', () => {
  it('compact_no_top_tools: leaves the camera, the lock and the AI designer to the header', () => {
    render(<CameraBar {...props({ compact: true })} />)
    expect(screen.queryByRole('button', { name: i18n.t('studio.three_d.kameralar') })).toBeNull()
    expect(screen.queryByRole('button', { name: i18n.t('ai.builder_title') })).toBeNull()
    expect(document.querySelector('[data-tour="lock"]')).toBeNull()
    expect(document.querySelector('[data-tour="camera"]')).toBeNull()
  })

  it('compact_under_header: stands under the header, not at the foot of the screen', () => {
    render(<CameraBar {...props({ compact: true, panorama: true })} />)
    const bar = screen.getByTestId('camera-bar')
    expect(bar.className).toMatch(/\btop-16\b/)
    expect(bar.className).not.toMatch(/\bbottom-5\b/)
    expect(row().className).not.toMatch(/flex-wrap-reverse/)
    expect(screen.getByRole('button', { name: 'AI rasm — kredit sarflanadi' })).toBeInTheDocument()
  })

  it('compact_clears_flat: stops short of the Kvartira toggle at the top right', () => {
    const { rerender } = render(<CameraBar {...props({ compact: true })} />)
    expect(screen.getByTestId('camera-bar').className).toContain('right-[9.5rem]')
    rerender(<CameraBar {...props({ compact: true, cameraStation: 2 })} />)
    expect(screen.getByTestId('camera-bar').className).toMatch(/(^| )right-3( |$)/)
  })

  it('compact_hides_under_list: steps aside while the camera list drops over it', () => {
    render(<CameraBar {...props({ compact: true, cameraStation: 2, listOpen: true })} />)
    for (const el of Array.from(row().children)) expect(el.getAttribute('class')).toMatch(/\binvisible\b/)
    expect(screen.getByText(/qotirilgan/).className).toMatch(/\binvisible\b/)
  })
})
