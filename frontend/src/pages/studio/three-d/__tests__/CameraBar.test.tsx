/**
 * The camera row under the header (spec 2026-12-01) and the camera list (tester item 6).
 *
 * jsdom has no layout, so these pin the structure the layout comes from: the camera, the lock and
 * the AI designer are in the header (PhoneTopTools), what is left stands under it and steps aside
 * while the list drops over it (QA 2026-11-06 1.2, #174), and a fixed camera says that it is fixed
 * (QA #18).
 */
import { afterEach, describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { CameraBar, CameraList, type CameraBarProps } from '../CameraBar'
import { RENDER_ASPECTS } from '@/lib/roomCameras'
import i18n from '@/i18n'

function props(over: Partial<CameraBarProps> = {}): CameraBarProps {
  return {
    listOpen: false, onToggleList: vi.fn(), onPick: vi.fn(),
    panorama: false, cameraStation: null,
    aspect: RENDER_ASPECTS[0], onAspect: vi.fn(),
    onRender360: vi.fn(), onRenderStill: vi.fn(),
    savedCount: 3, onOpenGallery: vi.fn(),
    flatShown: true,
    view: 'overview', onView: vi.fn(), showViews: true, onSnapshot: vi.fn(), onRender: vi.fn(),
    ...over,
  }
}

const row = () => screen.getByTestId('camera-row')

describe('CameraBar', () => {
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

  it.each([
    [null, '360° dan chiqish'],
    [2, 'Kameradan chiqish'],
  ] as const)('returns to the free view from station %s without opening the menu', (station, label) => {
    const onPick = vi.fn()
    const { rerender } = render(<CameraBar {...props({ panorama: station === null, cameraStation: station, onPick })} />)
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(onPick).toHaveBeenCalledWith(station)
    rerender(<CameraBar {...props()} />)
    expect(screen.queryByRole('button', { name: label })).toBeNull()
  })

  it('opens the gallery from "My renders" once a camera is chosen (the free view has it as a ⋮ row)', () => {
    const onOpenGallery = vi.fn()
    const { rerender } = render(<CameraBar {...props({ onOpenGallery })} />)
    expect(screen.queryByTitle('Saqlangan renderlar')).toBeNull()
    rerender(<CameraBar {...props({ onOpenGallery, cameraStation: 2 })} />)
    fireEvent.click(screen.getByTitle('Saqlangan renderlar'))
    expect(onOpenGallery).toHaveBeenCalledTimes(1)
  })
})

// The phone (spec 2026-12-01): the camera, the AI designer and the lock go up into the header
// (PhoneTopTools); what is left of the row stands under the header, away from the thumb, so
// Render is never tapped by accident.
describe('CameraBar under the header', () => {
  it('no_top_tools: leaves the camera, the lock and the AI designer to the header', () => {
    render(<CameraBar {...props()} />)
    expect(screen.queryByRole('button', { name: i18n.t('studio.three_d.kameralar') })).toBeNull()
    expect(screen.queryByRole('button', { name: i18n.t('ai.builder_title') })).toBeNull()
    expect(document.querySelector('[data-tour="lock"]')).toBeNull()
    expect(document.querySelector('[data-tour="camera"]')).toBeNull()
  })

  it('under_header: stands under the header, not at the foot of the screen', () => {
    render(<CameraBar {...props({ panorama: true })} />)
    const bar = screen.getByTestId('camera-bar')
    expect(bar.className).toMatch(/\btop-16\b/)
    expect(bar.className).toContain('pt-6')
    expect(bar.className).not.toMatch(/\bbottom-5\b/)
    expect(row().className).not.toMatch(/flex-wrap-reverse/)
    expect(screen.getByRole('button', { name: 'Render — kredit sarflanadi' })).toBeInTheDocument()
  })

  it('clears_flat: stops short of the Kvartira toggle at the top right', () => {
    const { rerender } = render(<CameraBar {...props()} />)
    expect(screen.getByTestId('camera-bar').className).toContain('right-[9.5rem]')
    rerender(<CameraBar {...props({ cameraStation: 2 })} />)
    expect(screen.getByTestId('camera-bar').className).toMatch(/(^| )right-3( |$)/)
  })

  it('hides_under_list: steps aside while the camera list drops over it', () => {
    render(<CameraBar {...props({ cameraStation: 2, listOpen: true })} />)
    for (const el of Array.from(row().children)) expect(el.getAttribute('class')).toMatch(/\binvisible\b/)
    expect(screen.getByText(/qotirilgan/).className).toMatch(/\binvisible\b/)
  })
})

// Tester item 6 (spec 2026-12-04, 6A + 6b): the camera list has two groups — the ready views,
// which turn the free camera, and the cameras a picture is taken from.
describe('the camera list: ready views and picture cameras', () => {
  const renderList = (over: Partial<CameraBarProps> = {}) => {
    const p = props(over)
    return render(<CameraList place="fixed" onPick={p.onPick} panorama={p.panorama} cameraStation={p.cameraStation}
      view={p.view} onView={p.onView} showViews={p.showViews} onSnapshot={p.onSnapshot} onRender={p.onRender} />)
  }
  const list = () => screen.getByTestId('camera-list')
  const group = (name: string) => within(list()).getByRole('group', { name })

  it('two groups in order: «Ko\'rinish» (5 views) then «Rasm uchun»', () => {
    renderList()
    const groups = within(list()).getAllByRole('group').map((g) => g.getAttribute('aria-label'))
    expect(groups).toEqual(["Ko'rinish", 'Rasm uchun'])
    expect(within(group("Ko'rinish")).getAllByRole('button').map((b) => b.textContent)).toEqual(
      ['Umumiy', 'Old devor', 'Chap devor', "O'ng devor", 'Yuqoridan'],
    )
  })

  it('a view marks itself pressed and is handed up when tapped', () => {
    const onView = vi.fn()
    renderList({ view: 'left', onView })
    const views = group("Ko'rinish")
    expect(within(views).getByRole('button', { name: 'Chap devor' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(views).getByRole('button', { name: 'Umumiy' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(within(views).getByRole('button', { name: 'Yuqoridan' }))
    expect(onView).toHaveBeenCalledWith('top')
  })

  it('no view is pressed while a picture camera is chosen', () => {
    renderList({ panorama: true, view: 'overview' })
    for (const b of within(group("Ko'rinish")).getAllByRole('button')) expect(b).toHaveAttribute('aria-pressed', 'false')
  })

  it('hides the views where they mean nothing (move-rooms mode)', () => {
    renderList({ showViews: false })
    expect(within(list()).queryByRole('group', { name: "Ko'rinish" })).toBeNull()
  })

  it('6b: «Shu ko\'rinishni rasmga olish» comes first among the picture cameras and takes the still', () => {
    const onSnapshot = vi.fn()
    renderList({ onSnapshot })
    const pics = within(group('Rasm uchun')).getAllByRole('button')
    expect(pics[0]).toHaveAccessibleName("Shu ko'rinishni rasmga olish")
    fireEvent.click(pics[0])
    expect(onSnapshot).toHaveBeenCalledTimes(1)
  })

  it('«✨ Render» comes right after it, says «1 kredit» and only calls onRender — no picture, no camera pick', () => {
    const onRender = vi.fn(), onPick = vi.fn(), onSnapshot = vi.fn()
    renderList({ onRender, onPick, onSnapshot })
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
    renderList({ onPick })
    const pics = group('Rasm uchun')
    fireEvent.click(within(pics).getByRole('button', { name: /Atrofga qarash/ }))
    expect(onPick).toHaveBeenLastCalledWith(null)
    fireEvent.click(within(pics).getByRole('button', { name: /3-kamera/ }))
    expect(onPick).toHaveBeenLastCalledWith(3)
  })

  it('every list button is at least 44 px', () => {
    renderList()
    for (const b of within(list()).getAllByRole('button')) expect(b.className).toMatch(/\b(h-11|w-11|min-h-16)\b/)
  })
})

// The owner's brief 2026-12-18: ⟲ went up into the header row (PhoneTopTools.test).
describe('the reset-view button (⟲)', () => {
  it('is no longer in the row under the header', () => {
    render(<CameraBar {...props({ view: null })} />)
    expect(screen.queryByRole('button', { name: "Boshlang'ich ko'rinish" })).toBeNull()
  })
})

it('places the two 360 actions in the Back button slot and leaves the gallery in the camera row', () => {
  const cameraSlot = document.createElement('div')
  const onPick = vi.fn()
  const onRender360 = vi.fn()
  const { unmount } = render(<CameraBar {...props({ cameraSlot, panorama: true, cameraStation: null, savedCount: 1, onPick, onRender360 })} />)
  expect(within(cameraSlot).getAllByRole('button')).toHaveLength(2)
  fireEvent.click(within(cameraSlot).getByRole('button', { name: i18n.t('render.kadr.exit_360') }))
  fireEvent.click(within(cameraSlot).getByRole('button', { name: i18n.t('render.nomi_aria') }))
  expect(onPick).toHaveBeenCalledWith(null)
  expect(onRender360).toHaveBeenCalledOnce()
  expect(within(row()).getAllByRole('button')).toHaveLength(1)
  unmount()
  expect(cameraSlot.childElementCount).toBe(0)
})

// App check 2026-12-27: the app draws its own round back button over the page's top left corner.
describe('CameraBar in the header (the 360 camera)', () => {
  function actions() {
    const slot = document.createElement('div')
    document.body.appendChild(slot)
    render(<CameraBar {...props({ panorama: true, cameraSlot: slot })} />)
    return slot.querySelector('.panorama-actions')!
  }
  afterEach(() => { sessionStorage.clear() })

  it('app_back_clear: leaves the app\'s back button its place', () => {
    sessionStorage.setItem('andoza.embeddedApp', '1')
    expect(actions().className).toMatch(/(^| )ml-10( |$)/)
  })

  it('a browser has no such button, so the row starts at the edge', () => {
    expect(actions().className).not.toMatch(/\bml-/)
  })
})
