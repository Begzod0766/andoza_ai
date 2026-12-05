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
    view: 'overview', onView: vi.fn(), showViews: true, onSnapshot: vi.fn(), onRender: vi.fn(), onResetView: vi.fn(),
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
    // 5 ready views, «this view», «✨ Render», the 360 and the 4 corner cameras.
    expect(within(list).getAllByRole('button')).toHaveLength(12)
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
  it('7A: the 360 camera offers the render and says it costs a credit', () => {
    const onRender360 = vi.fn()
    render(<CameraBar {...props({ panorama: true, onRender360 })} />)
    const ai = screen.getByRole('button', { name: 'Render — kredit sarflanadi' })
    expect(ai).toHaveTextContent('Render')
    expect(within(ai).getByText('kredit')).toBeInTheDocument()
    fireEvent.click(ai)
    expect(onRender360).toHaveBeenCalledTimes(1)
  })

  it('7A: a fixed camera\'s still is free, so its button names no credit', () => {
    render(<CameraBar {...props({ cameraStation: 1 })} />)
    expect(screen.getByRole('button', { name: 'Rasmga olish' })).not.toHaveTextContent('kredit')
    expect(screen.queryByRole('button', { name: 'Render — kredit sarflanadi' })).toBeNull()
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
    fireEvent.click(screen.getByTitle('Saqlangan renderlar'))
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
    expect(screen.getByRole('button', { name: 'Render — kredit sarflanadi' })).toBeInTheDocument()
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

// Tester item 6 (spec 2026-12-04, 6A + 6b): the camera list has two groups — the ready views,
// which turn the free camera, and the cameras a picture is taken from.
describe('the camera list: ready views and picture cameras', () => {
  const list = () => screen.getByTestId('camera-list')
  const group = (name: string) => within(list()).getByRole('group', { name })

  it('two groups in order: «Ko\'rinish» (5 views) then «Rasm uchun»', () => {
    render(<CameraBar {...props({ listOpen: true })} />)
    const groups = within(list()).getAllByRole('group').map((g) => g.getAttribute('aria-label'))
    expect(groups).toEqual(["Ko'rinish", 'Rasm uchun'])
    expect(within(group("Ko'rinish")).getAllByRole('button').map((b) => b.textContent)).toEqual(
      ['Umumiy', 'Old devor', 'Chap devor', "O'ng devor", 'Yuqoridan'],
    )
  })

  it('a view marks itself pressed and is handed up when tapped', () => {
    const onView = vi.fn()
    render(<CameraBar {...props({ listOpen: true, view: 'left', onView })} />)
    const views = group("Ko'rinish")
    expect(within(views).getByRole('button', { name: 'Chap devor' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(views).getByRole('button', { name: 'Umumiy' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(within(views).getByRole('button', { name: 'Yuqoridan' }))
    expect(onView).toHaveBeenCalledWith('top')
  })

  it('no view is pressed while a picture camera is chosen', () => {
    render(<CameraBar {...props({ listOpen: true, panorama: true, view: 'overview' })} />)
    for (const b of within(group("Ko'rinish")).getAllByRole('button')) expect(b).toHaveAttribute('aria-pressed', 'false')
  })

  it('hides the views where they mean nothing (move-rooms mode)', () => {
    render(<CameraBar {...props({ listOpen: true, showViews: false })} />)
    expect(within(list()).queryByRole('group', { name: "Ko'rinish" })).toBeNull()
  })

  it('6b: «Shu ko\'rinishni rasmga olish» comes first among the picture cameras and takes the still', () => {
    const onSnapshot = vi.fn()
    render(<CameraBar {...props({ listOpen: true, onSnapshot })} />)
    const pics = within(group('Rasm uchun')).getAllByRole('button')
    expect(pics[0]).toHaveAccessibleName("Shu ko'rinishni rasmga olish")
    fireEvent.click(pics[0])
    expect(onSnapshot).toHaveBeenCalledTimes(1)
  })

  it('«✨ Render» comes right after it, says «1 kredit» and only calls onRender — no picture, no camera pick', () => {
    const onRender = vi.fn(), onPick = vi.fn(), onSnapshot = vi.fn()
    render(<CameraBar {...props({ listOpen: true, onRender, onPick, onSnapshot })} />)
    const pics = within(group('Rasm uchun')).getAllByRole('button')
    expect(pics[1]).toHaveTextContent('Render')
    expect(pics[1]).toHaveTextContent('1 kredit')
    fireEvent.click(pics[1])
    expect(onRender).toHaveBeenCalledTimes(1)
    expect(onPick).not.toHaveBeenCalled()
    expect(onSnapshot).not.toHaveBeenCalled()
  })

  it('the picture cameras: the 360 and the four corners, each still standing at its camera', () => {
    const onPick = vi.fn()
    render(<CameraBar {...props({ listOpen: true, onPick })} />)
    const pics = group('Rasm uchun')
    fireEvent.click(within(pics).getByRole('button', { name: /Atrofga qarash/ }))
    expect(onPick).toHaveBeenLastCalledWith(null)
    fireEvent.click(within(pics).getByRole('button', { name: /3-kamera/ }))
    expect(onPick).toHaveBeenLastCalledWith(3)
  })

  it('every list button is at least 44 px', () => {
    render(<CameraBar {...props({ listOpen: true })} />)
    for (const b of within(list()).getAllByRole('button')) expect(b.className).toMatch(/\b(h-11|w-11)\b/)
  })
})

// Tester item 6: back to the opening view in one tap, once the camera has left it.
describe('the reset-view button (⟲)', () => {
  const reset = () => screen.queryByRole('button', { name: "Boshlang'ich ko'rinish" })

  it('is not there while the opening view is on screen', () => {
    render(<CameraBar {...props({ view: 'overview' })} />)
    expect(reset()).toBeNull()
  })

  it.each([['a ready view', 'front'], ['a camera the user moved', null]] as const)(
    'shows after %s and brings the opening view back', (_n, view) => {
      const onResetView = vi.fn()
      render(<CameraBar {...props({ view, onResetView })} />)
      fireEvent.click(reset()!)
      expect(onResetView).toHaveBeenCalledTimes(1)
    })

  it('not at a picture camera (it has its own way out), and it steps aside under the open list', () => {
    const { rerender } = render(<CameraBar {...props({ view: null, cameraStation: 2 })} />)
    expect(reset()).toBeNull()
    rerender(<CameraBar {...props({ view: null, listOpen: true })} />)
    expect(reset()!.className).toMatch(/\binvisible\b/)
  })

  it('is 44 px on a phone too', () => {
    render(<CameraBar {...props({ view: null, compact: true })} />)
    expect(reset()!.className).toMatch(/\bh-11\b/)
  })
})
