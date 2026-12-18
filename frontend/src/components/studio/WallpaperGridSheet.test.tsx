/**
 * «Barcha oboylar» (2026-12-17): the Oboy ring's middle button opens every paper in a sheet with a search;
 * a tap puts the paper on the tapped wall and shuts the sheet and the ring, «Barcha devorlarga» papers
 * every wall. The button is on the Oboy level only, and the ring under it is as it was.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import SurfaceRadialMenu from './SurfaceRadialMenu'
import { filterWallpapers } from './WallpaperGridSheet'
import { buildRadialItems } from '@/pages/studio/three-d/radialMenuItems'
import type { RadialState } from '@/pages/studio/three-d/useSurfaceRadialMenu'
import { useLastChoiceStore } from '@/store/lastChoiceStore'

const PAPERS = [
  { id: 1, name: 'Oq gul', url: '/media/oq-gul.jpg', width_cm: 53, rapport_cm: 64 },
  { id: 2, name: 'Ko‘k chiziq', url: '/media/kok.jpg', width_cm: 106, rapport_cm: null },
  { id: 3, name: 'Qizil gul', url: '/media/qizil.jpg' },
  { id: 4, name: '_ (21).jpeg', url: '/media/21.jpeg' },
]

const WALL: NonNullable<RadialState> = { surface: 'wall', wallId: 'B', point: { x: 0.4, y: 1.2, z: -1.5 } }

function pointer(type: string, buttons: number) {
  // jsdom has no PointerEvent: a MouseEvent with the pointer fields (SurfaceRadialMenu.test).
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 240, clientY: 470, button: 0, buttons })
  return Object.assign(e, { pointerId: 1, pointerType: 'touch', isPrimary: true })
}
function tap(el: Element) {
  act(() => {
    el.dispatchEvent(pointer('pointerdown', 1))
    el.dispatchEvent(pointer('pointerup', 0))
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

function mount(opts: { papers?: typeof PAPERS; current?: string } = {}) {
  const applyWallpaper = vi.fn()
  const onClose = vi.fn()
  const onDismiss = vi.fn()
  const noop = () => {}
  const deps = {
    setSelectedWall: noop, setActivePhase: noop, setShowPanel: noop, createOpening: noop,
    placeElectrical: noop, placeLight: noop, setCornice: noop, setSkirting: noop, setCeilingDesign: noop,
    applyWallColor: noop, applyWallTile: noop, createWindowStyled: noop, createDoorStyled: noop,
    restyleOpening: noop, setFloorPattern: noop,
    wallpapers: opts.papers ?? PAPERS,
    applyWallpaper,
    currentWallpaperUrl: () => opts.current,
  }
  render(<SurfaceRadialMenu x={240} y={470} surface="wall" items={buildRadialItems(WALL, deps as never)}
    onClose={onClose} onDismiss={onDismiss} />)
  return { applyWallpaper, onClose, onDismiss }
}

const centre = () => screen.queryByRole('button', { name: 'Barcha oboylar' })
const open = (label: string) => tap(screen.getByText(label).closest('button')!)
const gridNames = () => Array.from(screen.getByTestId('wp-grid').querySelectorAll('li')).map((li) => li.textContent)

beforeEach(() => { useLastChoiceStore.setState({ choices: {} }) })

describe('filterWallpapers', () => {
  it('is every paper for an empty or blank query', () => {
    expect(filterWallpapers(PAPERS, '', 'Oboy')).toHaveLength(4)
    expect(filterWallpapers(PAPERS, '   ', 'Oboy')).toHaveLength(4)
  })

  it('matches every word, in any case', () => {
    expect(filterWallpapers(PAPERS, 'GUL', 'Oboy').map((w) => w.id)).toEqual([1, 3])
    expect(filterWallpapers(PAPERS, 'gul qizil', 'Oboy').map((w) => w.id)).toEqual([3])
  })

  it("takes any apostrophe a phone types for o'/g'", () => {
    expect(filterWallpapers(PAPERS, "ko'k", 'Oboy').map((w) => w.id)).toEqual([2])
  })

  it('finds a paper with no name of its own by the name it is shown by', () => {
    expect(filterWallpapers(PAPERS, 'oboy 21', 'Oboy').map((w) => w.id)).toEqual([4])
    expect(filterWallpapers(PAPERS, 'jpeg', 'Oboy')).toEqual([])
  })
})

describe('the ring\'s middle button', () => {
  it('is on the Oboy level only: not at the top, not in Rang or Kafel', () => {
    mount()
    expect(centre()).toBeNull()
    open('Rang')
    expect(centre()).toBeNull()
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    open('Kafel')
    expect(centre()).toBeNull()
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    open('Oboy')
    const btn = centre()!
    expect(btn).not.toBeNull()
    expect(btn.getAttribute('title')).toBe('Barcha oboylar')
    // An icon, no words.
    expect(btn.textContent).toBe('')
  })

  it('is not there with no paper to show', () => {
    mount({ papers: [] })
    open('Oboy')
    expect(centre()).toBeNull()
  })

  it('leaves the ring as it was: the papers and the panel button are still on it', () => {
    mount()
    open('Oboy')
    expect(screen.getAllByText('Oq gul').length).toBeGreaterThan(0)
  })

  it('settles a turn of the ring that ends over it, without opening the sheet', () => {
    const { onDismiss } = mount()
    open('Oboy')
    const ringBtn = screen.getAllByText('Qizil gul')[0].closest('button')!
    act(() => {
      ringBtn.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, clientX: 330, clientY: 400, buttons: 1 }), { pointerId: 1 }))
      ringBtn.dispatchEvent(Object.assign(new MouseEvent('pointermove', { bubbles: true, clientX: 150, clientY: 400, buttons: 1 }), { pointerId: 1 }))
      centre()!.dispatchEvent(Object.assign(new MouseEvent('pointerup', { bubbles: true, clientX: 240, clientY: 450 }), { pointerId: 1 }))
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onDismiss).not.toHaveBeenCalled()
    expect(centre()).not.toBeNull()
  })

  it('opens the sheet without dismissing the ring', () => {
    const { onClose, onDismiss } = mount()
    open('Oboy')
    tap(centre()!)
    expect(screen.getByRole('dialog', { name: 'Barcha oboylar' })).toBeTruthy()
    expect(gridNames()).toEqual(['Oq gul', 'Ko‘k chiziq', 'Qizil gul', 'Oboy 21'])
    expect(onClose).not.toHaveBeenCalled()
    expect(onDismiss).not.toHaveBeenCalled()
  })
})

describe('the sheet', () => {
  it('filters the grid as the search is typed', () => {
    mount()
    open('Oboy')
    tap(centre()!)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'gul' } })
    expect(gridNames()).toEqual(['Oq gul', 'Qizil gul'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'yo\'q narsa' } })
    expect(screen.getByText('Bunday oboy topilmadi')).toBeTruthy()
  })

  it('puts a tapped paper on this wall, at its roll width and rapport, and shuts the sheet and the ring', () => {
    const { applyWallpaper, onClose, onDismiss } = mount()
    open('Oboy')
    tap(centre()!)
    tap(screen.getByTitle('Oq gul'))
    expect(applyWallpaper).toHaveBeenCalledWith('/media/oq-gul.jpg', false, 53, 64)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    // Noted as the ring's own pick would be: the ring opens on it next time, and it is the one marked.
    expect(useLastChoiceStore.getState().lastChoice('wall', ['oboy'])).toBe('wp:1')
  })

  it('«Barcha devorlarga» papers every wall with the paper on this wall', () => {
    const { applyWallpaper, onClose } = mount({ current: '/media/kok.jpg' })
    open('Oboy')
    tap(centre()!)
    tap(screen.getByRole('button', { name: /Barcha devorlarga/ }))
    expect(applyWallpaper).toHaveBeenCalledWith('/media/kok.jpg', true, 106, null)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('«Barcha devorlarga» takes the last paper picked when this wall has none', () => {
    useLastChoiceStore.getState().remember('wall', ['oboy'], 'wp:3')
    const { applyWallpaper } = mount()
    open('Oboy')
    tap(centre()!)
    tap(screen.getByRole('button', { name: /Barcha devorlarga/ }))
    expect(applyWallpaper).toHaveBeenCalledWith('/media/qizil.jpg', true, undefined, undefined)
  })

  it('«Barcha devorlarga» is off with nothing to carry', () => {
    const { applyWallpaper } = mount()
    open('Oboy')
    tap(centre()!)
    const btn = screen.getByRole('button', { name: 'Bu devorda hali oboy yo\'q' }) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    tap(btn)
    expect(applyWallpaper).not.toHaveBeenCalled()
  })

  it('closes on its ✕, its backdrop or Escape back to the ring, which stays up', () => {
    const { onClose, onDismiss } = mount()
    open('Oboy')
    tap(centre()!)
    tap(screen.getByRole('button', { name: 'Yopish' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    tap(centre()!)
    tap(screen.getByTestId('wp-grid-backdrop'))
    expect(screen.queryByRole('dialog')).toBeNull()
    tap(centre()!)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(screen.queryByRole('dialog')).toBeNull()
    // Still on the Oboy level, middle button and all.
    expect(centre()).not.toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(onDismiss).not.toHaveBeenCalled()
  })
})
