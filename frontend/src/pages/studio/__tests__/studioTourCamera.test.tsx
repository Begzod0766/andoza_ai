// The camera around the Studio tour (spec 2026-12-02, studio-qollanma-yangilash, K1–K5), over the
// real Studio (StudioPage + ThreeDPage) with a stand-in scene whose camera "arrives" as soon as it
// is sent somewhere. Every card must come up on the room's normal view, whatever angle the user
// left the camera at — before the tour and between its steps — on a phone (375 and 402 pt) and a
// desktop, in a single room and a flat; and the camera goes back where it was when the tour ends.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, act, within, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as THREE from 'three'
import type { RefObject } from 'react'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import i18n from '@/i18n'
import { emitTourEvent } from '@/lib/studioTourEvents'
import { useRoomStore } from '@/store/roomStore'
import { useViewLockStore } from '@/store/viewLockStore'
import { useWallFocusStore } from '@/store/wallFocusStore'
import { getRoom, getRooms, listCatalogFurniture, type CatalogFurniture } from '@/lib/api'
import { useTourCamera, type TourCleanPose, type TourPoseOverride } from '../three-d/useTourCamera'

type Vec3 = [number, number, number]
const NORMAL: Vec3 = [4, 3, 5]
const LOOK: Vec3 = [0, 1, 0]
// The odd angles the owner asked for: from below, very close, from a room corner, behind a wall.
const ANGLES: Record<string, Vec3> = {
  normal: NORMAL, below: [3, -1.5, 4], close: [0.4, 1.2, 0.3], corner: [-2, 2.6, -1.5], behind_wall: [0, 1.5, -6],
}

const cam = vi.hoisted(() => ({
  position: null as unknown as THREE.Vector3,
  target: null as unknown as THREE.Vector3,
  versions: [] as number[],
  focus: [] as (string | null)[],
}))

let compact = true
vi.mock('@/lib/compactStudio', async (orig) => ({
  ...(await orig<typeof import('@/lib/compactStudio')>()),
  useCompactStudio: () => compact,
}))
vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))
const ROOM = { id: 'r1', apartment_id: 'a1', name: 'Zal', room_type: 'mehmonxona', length: 4, width: 3, ceiling_height: 2.7, area: 12 }
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: vi.fn(),
  getRooms: vi.fn(),
  listCatalogFurniture: vi.fn(),
  getCatalogFurniture: vi.fn(),
}))
vi.mock('../three-d/ThreeDCanvasScene', async () => {
  const { useEffect, useRef } = await import('react')
  return {
    ThreeDCanvasScene: (p: {
      onSceneDrawn?: () => void
      controlsRef: { current: unknown }
      tourCleanRef?: { current: TourCleanPose | null }
      poseOverride?: TourPoseOverride | null
      presetVersion: number
      focusedRoomId: string | null
    }) => {
      // The stand-in OrbitControls, over the test's camera.
      p.controlsRef.current = { object: { position: cam.position }, target: cam.target, update: () => {} }
      useEffect(() => {
        if (p.tourCleanRef) p.tourCleanRef.current = { position: NORMAL, target: LOOK, diagonal: Math.hypot(4, 3, 2.7) }
      })
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => { p.onSceneDrawn?.() }, [])
      useEffect(() => { cam.focus.push(p.focusedRoomId) }, [p.focusedRoomId])
      // A new presetVersion sends the camera to its goal (CameraAnimator), here at once.
      const first = useRef(true)
      useEffect(() => {
        cam.versions.push(p.presetVersion)
        if (first.current) { first.current = false; return }
        const o = p.poseOverride && p.poseOverride.version === p.presetVersion ? p.poseOverride : null
        cam.position.set(...(o ? o.position : NORMAL))
        cam.target.set(...(o ? o.target : LOOK))
      }, [p.presetVersion]) // eslint-disable-line react-hooks/exhaustive-deps
      return <p>canvas</p>
    },
  }
})

import StudioPage from '../StudioPage'
import ThreeDPage from '../ThreeDPage'

const sofa = { id: 'sofa', name_uz: 'Divan', category: 'divan', room_type: 'mehmonxona', store_id: null, store_name: null, placement: 'pol', price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: 100, footprint_d: 50 } as CatalogFurniture
const FLAT = [ROOM, { ...ROOM, id: 'r2', name: 'Oshxona', room_type: 'oshxona' }]

const ui = (url = '/studio/r1') => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/studio/:roomId" element={<StudioPage />}>
          <Route index element={<ThreeDPage />} />
        </Route>
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
)

const q = (id: string) => document.querySelector(`[data-tour="${id}"]`)
const body = (id: string, variant?: string) => i18n.t(`studio.tour.${id}.${variant ? `body_${variant}` : 'body'}`)
const inCard = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name })
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const pose = () => ({ position: cam.position.toArray(), target: cam.target.toArray() })
const point = (to: Vec3) => { cam.position.set(...to); cam.target.set(...LOOK) }

/** The card of a step, by its text (any variant), and the camera as it came up. */
async function card(id: string): Promise<{ el: HTMLElement; pose: ReturnType<typeof pose> }> {
  const names = [body(id), ...['flat', 'untyped', 'desktop', 'restored', 'phone', 'phone_untyped', 'phone_flat'].map((v) => i18n.t(`studio.tour.${id}.body_${v}`, { defaultValue: '' }))].filter(Boolean)
  const el = await screen.findByRole('dialog', { name: (n) => names.includes(n) }, { timeout: 3000 })
  return { el, pose: pose() }
}

/**
 * Runs the open tour to its end, turning the camera to `angle` before every step, and returns how
 * each card found the camera.
 */
async function runTour(steps: string[], angle: Vec3) {
  const seen: { id: string; pose: ReturnType<typeof pose>; text: string }[] = []
  for (const [i, id] of steps.entries()) {
    const c = await card(id)
    // The count settles an effect after the step starts (its later targets come back then).
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent(`${i + 1}/${steps.length}`))
    seen.push({ id, pose: c.pose, text: screen.getByRole('dialog').textContent ?? '' })
    point(angle)
    if (id === 'surface') act(() => emitTourEvent('surface-picked'))
    else if (id === 'furniture') act(() => { useRoomStore.getState().placeFurniture({ id: 'practice', furniture_id: 'sofa', x: 0, y: 0, rotation: 0 }) })
    else if (id === 'stage' && compact) {
      fireEvent.click(q('stage') as HTMLElement)
      fireEvent.click((q('stage-list') as HTMLElement).querySelectorAll('button')[1])
    } else if (id === 'stage') fireEvent.click((document.querySelector('nav[data-tour="stage"]') as HTMLElement).querySelectorAll('button')[1])
    else if (id === steps[steps.length - 1]) fireEvent.click(inCard(i18n.t('studio.tour.done')))
    else fireEvent.click(inCard(i18n.t('studio.tour.next')))
  }
  fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.practice_keep') }))
  await wait(30)
  return seen
}
const PHONE = ['surface', 'furniture', 'menu', 'undo', 'camera', 'lock']
const DESKTOP = ['surface', 'furniture', 'stage', 'design', 'room', 'undo', 'camera', 'lock', 'ai', 'menu', 'help']

function viewport(w: number, h: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h })
}

const realMatchMedia = window.matchMedia
beforeEach(() => {
  compact = true
  viewport(375, 812)
  cam.position = new THREE.Vector3(...NORMAL)
  cam.target = new THREE.Vector3(...LOOK)
  cam.versions = []
  cam.focus = []
  // The camera jumps (reduced motion), so the steps' waits stay short here.
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduce'), media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useViewLockStore.setState({ locked: false })
  vi.mocked(getRoom).mockResolvedValue(ROOM as Awaited<ReturnType<typeof getRoom>>)
  vi.mocked(getRooms).mockResolvedValue([ROOM] as Awaited<ReturnType<typeof getRooms>>)
  vi.mocked(listCatalogFurniture).mockResolvedValue({ items: [sofa], total: 1, page: 1, per_page: 100 } as Awaited<ReturnType<typeof listCatalogFurniture>>)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const on = this.hasAttribute('data-tour') || this.getAttribute('role') === 'dialog'
    const w = on ? 40 : 0
    return { left: 10, top: 60, width: w, height: w, x: 10, y: 60, right: 10 + w, bottom: 60 + w, toJSON: () => ({}) } as DOMRect
  })
})

afterEach(() => {
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
  localStorage.clear()
  useViewLockStore.setState({ locked: false })
})

describe('the tour camera, phone', () => {
  it('K2: a camera already on the normal view is left alone while the tour runs', async () => {
    render(ui())
    const seen = await runTourNoTurn(PHONE)
    expect(seen.every((s) => s.pose.position.join() === NORMAL.join())).toBe(true)
    // no new framing request until the tour ended (K4's glide back is the only one)
    expect(new Set(cam.versions.slice(0, -1)).size).toBe(1)
  })

  it('K1: opened with the camera at an odd angle, the first card comes up on the normal view', async () => {
    point(ANGLES.below)
    render(ui())
    const c = await card('surface')
    expect(c.pose.position).toEqual(NORMAL)
    expect(c.pose.target).toEqual(LOOK)
  })

  it('K2: the camera turned between steps goes back before the next card', async () => {
    render(ui())
    await card('surface'); act(() => emitTourEvent('surface-picked'))
    await card('furniture'); act(() => { useRoomStore.getState().placeFurniture({ id: 'practice', furniture_id: 'sofa', x: 0, y: 0, rotation: 0 }) })
    await card('menu')
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('3/6'))
    point(ANGLES.corner)
    const before = cam.versions.length
    fireEvent.click(inCard(i18n.t('studio.tour.next')))
    const c = await card('undo')
    expect(cam.versions.length).toBeGreaterThan(before)
    expect(c.pose.position).toEqual(NORMAL)
  })

  it('K1: a wall the camera was turned to is let go as the tour opens', async () => {
    act(() => useWallFocusStore.getState().requestTurn('w1'))
    render(ui())
    await card('surface')
    expect(useWallFocusStore.getState().turnTo).toBeNull()
  })

  it('K4: at the end the camera goes back to where the user had it', async () => {
    point(ANGLES.corner)
    render(ui())
    await runTour(PHONE, ANGLES.close)
    expect(pose().position).toEqual(ANGLES.corner)
    expect(pose().target).toEqual(LOOK)
  })

  it('K1/K4: in a flat shown whole, the tour shows the current room, and the flat comes back after', async () => {
    vi.mocked(getRooms).mockResolvedValue(FLAT as Awaited<ReturnType<typeof getRooms>>)
    render(ui('/studio/r1?focus=0'))
    await card('surface')
    expect(cam.focus[0]).toBeNull()
    expect(cam.focus[cam.focus.length - 1]).toBe('r1')
    await runTour(PHONE, ANGLES.normal)
    expect(cam.focus[cam.focus.length - 1]).toBeNull()
  })

  it('K5: with the lock on, the camera is still made clean and the lock comes back', async () => {
    useViewLockStore.setState({ locked: true })
    point(ANGLES.behind_wall)
    render(ui())
    const seen = await runTour(PHONE, ANGLES.below)
    expect(seen.every((s) => s.pose.position.join() === NORMAL.join())).toBe(true)
    expect(useViewLockStore.getState().locked).toBe(true)
  })
})

/** runTour without turning the camera between steps. */
async function runTourNoTurn(steps: string[]) {
  return runTour(steps, NORMAL)
}

// The owner's matrix: two phones and a desktop × a room and a flat × odd starting angles, the
// camera turned again before every step. Every case runs to the end, every card comes up on the
// normal view, and the camera ends where it began.
describe('the tour camera matrix', () => {
  const SCREENS = [
    { name: '375x812', w: 375, h: 812, compact: true },
    { name: '402x874', w: 402, h: 874, compact: true },
    { name: '1440x900', w: 1440, h: 900, compact: false },
  ]
  for (const s of SCREENS) {
    for (const place of ['room', 'flat'] as const) {
      for (const [angle, at] of Object.entries(ANGLES)) {
        it(`${s.name} · ${place} · from ${angle}: runs to the end on a clean camera`, async () => {
          compact = s.compact
          viewport(s.w, s.h)
          if (place === 'flat') vi.mocked(getRooms).mockResolvedValue(FLAT as Awaited<ReturnType<typeof getRooms>>)
          point(at)
          // a flat is opened shown whole: the tour shows the room alone, and the flat comes back
          render(ui(place === 'flat' ? '/studio/r1?focus=0' : '/studio/r1'))
          await screen.findByText('canvas')
          if (!s.compact) {
            await wait(50)
            fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.help_btn') }))
          }
          const steps = s.compact ? PHONE : DESKTOP
          const seen = await runTour(steps, at)
          expect(seen.map((x) => x.id)).toEqual(steps)
          expect(seen[seen.length - 1].text).toContain(`${steps.length}/${steps.length}`)
          for (const x of seen) expect(x.pose.position, `${x.id}`).toEqual(NORMAL)
          expect(screen.queryByRole('dialog')).toBeNull()
          expect(pose().position).toEqual(at)
          if (place === 'flat') expect(cam.focus[cam.focus.length - 1]).toBeNull()
          // A whole Studio driven through every step: more than vitest's 5 s on a busy machine.
        }, 20_000)
      }
    }
  }
})

describe('useTourCamera', () => {
  function setup(over: Partial<{ focusedRoomId: string | null; panorama: boolean; cameraStation: number | null; wanted: boolean }> = {}) {
    const controls = { object: { position: cam.position }, target: cam.target } as unknown as OrbitControlsImpl
    const controlsRef = { current: controls } as RefObject<OrbitControlsImpl | null>
    const setPresetVersion = vi.fn()
    const setFocusedRoomId = vi.fn()
    const setPanorama = vi.fn()
    const setCameraStation = vi.fn()
    const props = {
      controlsRef, presetVersion: 3, setPresetVersion, focusedRoomId: 'r1' as string | null, setFocusedRoomId, roomId: 'r1',
      panorama: false, cameraStation: null as number | null, setPanorama, setCameraStation, wanted: false, ...over,
    }
    const h = renderHook((p: typeof props) => useTourCamera(p), { initialProps: props })
    h.result.current.cleanRef.current = { position: NORMAL, target: LOOK, diagonal: 6 }
    return { h, props, setPresetVersion, setFocusedRoomId, setPanorama, setCameraStation }
  }

  it('K2: a clean camera needs nothing and no wait', () => {
    const { h, setPresetVersion } = setup()
    expect(h.result.current.prepare('surface', false)).toBe(0)
    expect(setPresetVersion).not.toHaveBeenCalled()
  })

  it('K2: an off camera is sent back and the step waits for it', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    point(ANGLES.corner)
    const { h, setPresetVersion } = setup()
    expect(h.result.current.prepare('surface', false)).toBeGreaterThan(0)
    expect(setPresetVersion).toHaveBeenCalledTimes(1)
  })

  it('a forced reset bumps the framing even within 5%', () => {
    const { h, setPresetVersion } = setup()
    h.result.current.prepare('furniture', true)
    expect(setPresetVersion).toHaveBeenCalledTimes(1)
  })

  it('K4: the end asks to glide back to the pose the tour began at', () => {
    point(ANGLES.close)
    const { h, setPresetVersion } = setup()
    h.result.current.prepare('surface', false)
    act(() => h.result.current.end())
    expect(h.result.current.override).toEqual({ position: ANGLES.close, target: LOOK, version: 4 })
    expect(setPresetVersion).toHaveBeenLastCalledWith(4)
  })

  it('K3: "?" in the 360 view or at a fixed camera goes back to 3D, and the end stays there', () => {
    const { h, setPanorama, setCameraStation, setPresetVersion } = setup({ panorama: true, wanted: true })
    expect(setPanorama).toHaveBeenCalledWith(false)
    expect(setCameraStation).toHaveBeenCalledWith(null)
    h.result.current.prepare('surface', false)
    setPresetVersion.mockClear()
    act(() => h.result.current.end())
    expect(h.result.current.override).toBeNull()
    expect(setPresetVersion).not.toHaveBeenCalled()
  })

  it('K3: at a fixed station too', () => {
    const { setCameraStation } = setup({ cameraStation: 2, wanted: true })
    expect(setCameraStation).toHaveBeenCalledWith(null)
  })

  // QA #456 4a: from camera 2 the first card came at +1.27 s, the fixed camera's frame showing
  // under the shade while the camera glided. Leaving a camera for the tour jumps to the normal
  // view in the same frame the 3D comes back (snapVersion: CameraAnimator's `instant`).
  it('K3 jump: leaving a fixed camera for the tour jumps to the normal view, no glide', () => {
    const { h, setPresetVersion } = setup({ cameraStation: 2, wanted: true })
    expect(setPresetVersion).toHaveBeenCalledWith(4)
    expect(h.result.current.snapVersion).toBe(4)
  })

  it('K3 jump: the 360 view too', () => {
    const { h } = setup({ panorama: true, wanted: true })
    expect(h.result.current.snapVersion).toBe(4)
  })

  it('K3 jump: a first step that still finds the fixed camera\'s pose jumps, and waits a frame, not a glide', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    point(ANGLES.corner)
    const { h, props, setPresetVersion } = setup({ cameraStation: 2, wanted: true })
    h.rerender({ ...props, presetVersion: 4, cameraStation: null })
    setPresetVersion.mockClear()
    let hold = 0
    act(() => { hold = h.result.current.prepare('surface', false) })
    expect(hold).toBeLessThanOrEqual(100)
    expect(setPresetVersion).toHaveBeenCalledWith(5)
    expect(h.result.current.snapVersion).toBe(5)
  })

  it('K2: a camera turned in the 3D view still glides back — no jump', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    point(ANGLES.corner)
    const { h } = setup()
    act(() => { h.result.current.prepare('surface', false) })
    expect(h.result.current.snapVersion).toBeNull()
  })

  it('an end without a tour that began does nothing', () => {
    const { h, setPresetVersion, setFocusedRoomId } = setup()
    act(() => h.result.current.end())
    expect(setPresetVersion).not.toHaveBeenCalled()
    expect(setFocusedRoomId).not.toHaveBeenCalled()
  })
})
