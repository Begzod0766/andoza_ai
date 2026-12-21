import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, act, renderHook, waitFor, within } from '@testing-library/react'
import { StrictMode, useEffect } from 'react'
import { MemoryRouter, Outlet, Route, Routes, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { StudioContext } from '../ThreeDPage'
import { STUDIO_TOUR_KEY } from '@/lib/studioTour'
import { studioTourReady, useStudioTourWiring, usePendingPracticeCleanup } from '../three-d/useStudioTourWiring'
import { emitTourEvent, onTourEvent } from '@/lib/studioTourEvents'
import { loadPractice, savePractice } from '@/lib/tourPractice'
import { useRoomStore } from '@/store/roomStore'
import { getRoom, getCatalogFurniture, listCatalogFurniture, type CatalogFurniture } from '@/lib/api'
import type { StudioTourStepId } from '@/lib/studioTour'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: vi.fn(async () => ({ id: 'r1', apartment_id: 'a1', name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 })),
  listCatalogFurniture: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, per_page: 100 }),
  getCatalogFurniture: vi.fn(),
}))

// ThreeDPage with its R3F scene swapped for a wall button. A tap on a wall reaches the wall
// mesh first (focusSurface) and then its group (the radial menu's onClick), as r3f bubbles it.
// The scene reports its first drawn frame on mount, unless a test holds it back (`sceneDraws`)
// and draws it later through `drawScene`.
let sceneDraws = true
let drawScene: (() => void) | null = null
vi.mock('../three-d/ThreeDCanvasScene', () => ({
  ThreeDCanvasScene: (p: { selectedWall: string | null; focusSurface: (id: string) => void; holdBind: (s: string, w?: string) => { onClick: (e: unknown) => void }; onSceneDrawn?: () => void; selectedFurId: string | null; selectFurniture: (id: string | null) => void
    selectLight: (id: string | null) => void; selectedLightId: string | null; onSelectFixture?: (s: { kind: 'rail' | 'machine'; id: string }) => void
    onSelectPipe?: (s: unknown) => void; selectDoor: (id: string | null) => void; selectOpening: (s: unknown) => void
    selectFurniturePart: (s: unknown) => void }) => {
    drawScene = () => p.onSceneDrawn?.()
    // eslint-disable-next-line react-hooks/rules-of-hooks, react-hooks/exhaustive-deps
    useEffect(() => { if (sceneDraws) p.onSceneDrawn?.() }, [])
    return (
      <>
        <button onClick={() => { p.focusSurface('w1'); p.holdBind('wall', 'w1').onClick({ clientX: 5, clientY: 5 }) }}>wall</button>
        <p data-testid="selected-wall">{String(p.selectedWall)}</p>
        <button onClick={() => p.selectFurniture('f1')}>chair</button>
        <p data-testid="selected-fur">{String(p.selectedFurId)}</p>
        {/* The other things a tap in the 3D can pick (tour QA 2026-12-01). */}
        <button onClick={() => p.selectLight('l1')}>light</button>
        <p data-testid="selected-light">{String(p.selectedLightId)}</p>
        <button onClick={() => p.onSelectFixture?.({ kind: 'rail', id: 'r1' })}>rail</button>
        <button onClick={() => p.onSelectPipe?.({ id: 'p1' })}>pipe</button>
        <button onClick={() => p.selectDoor('d1')}>door</button>
        <button onClick={() => p.selectOpening({ wallId: 'w1', elementId: 'e1' })}>window</button>
        <button onClick={() => p.selectFurniturePart({ furId: 'f1', partKey: 'leg' })}>part</button>
      </>
    )
  },
}))
vi.mock('@/components/studio/SurfaceRadialMenu', async (orig) => ({
  ...(await orig<typeof import('@/components/studio/SurfaceRadialMenu')>()),
  default: ({ items }: { items: { key: string; children?: { key: string }[] }[] }) => (
    <div data-testid="radial" data-keys={items.map((i) => i.key).join(',')}
      data-children={items.flatMap((i) => (i.children ?? []).map((c) => c.key)).join(',')} />
  ),
}))
vi.mock('../three-d/DesignPanelDock', () => ({
  DesignPanelDock: ({ activePhase }: { activePhase: string }) => <div data-testid="dock" data-phase={activePhase} />,
}))

import StudioPage from '../StudioPage'
import ThreeDPage from '../ThreeDPage'

/** A stand-in for the 3D view: a scene target, and readiness as the test sets it. */
function SceneTab({ ready }: { ready: boolean }) {
  const { setStudioTourReady, studioTourActive } = useOutletContext<StudioContext>()
  useEffect(() => {
    setStudioTourReady?.(ready)
    return () => setStudioTourReady?.(false)
  }, [ready, setStudioTourReady])
  return (
    <div data-tour="scene">
      <p>scene</p>
      <p data-testid="active">{String(!!studioTourActive)}</p>
    </div>
  )
}

function ui(ready: boolean) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/studio/r1']}>
        <Routes>
          <Route path="/studio/:roomId" element={<StudioPage />}>
            <Route index element={<SceneTab ready={ready} />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const sceneTitle = () => i18n.t('studio.tour.surface.body')
const tourCard = () => screen.queryByRole('dialog', { name: sceneTitle() })

beforeEach(() => {
  sceneDraws = true
  drawScene = null
  localStorage.clear()
  // jsdom lays nothing out: every tour target gets a box on screen.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const on = this.hasAttribute('data-tour') || this.getAttribute('role') === 'dialog'
    const w = on ? 40 : 0
    return { left: 10, top: 10, width: w, height: w, x: 10, y: 10, right: 10 + w, bottom: 10 + w, toJSON: () => ({}) } as DOMRect
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

describe('the studio tour in StudioPage', () => {
  it('(a) starts on the first live 3D view on a phone', async () => {
    render(ui(true))
    await screen.findByText('scene')
    expect(await screen.findByRole('dialog', { name: sceneTitle() })).toBeInTheDocument()
  })

  it('(b) waits while the view is not ready (panorama, a camera), marking nothing, then starts', async () => {
    const { rerender } = render(ui(false))
    await screen.findByText('scene')
    expect(tourCard()).toBeNull()
    expect(localStorage.getItem(STUDIO_TOUR_KEY)).toBeNull()
    rerender(ui(true))
    expect(await screen.findByRole('dialog', { name: sceneTitle() })).toBeInTheDocument()
  })

  it('(c) does not start once done, but "?" replays it', async () => {
    localStorage.setItem(STUDIO_TOUR_KEY, '1')
    render(ui(true))
    await screen.findByText('scene')
    expect(tourCard()).toBeNull()
    const help = screen.getByRole('button', { name: i18n.t('studio.tour.help_btn') })
    expect(help).toHaveAttribute('data-tour', 'help')
    fireEvent.click(help)
    expect(tourCard()).toBeInTheDocument()
  })

  it('finishing marks the tour done and the tap hint seen', async () => {
    render(ui(true))
    await screen.findByRole('dialog', { name: sceneTitle() })
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.skip') }))
    expect(tourCard()).toBeNull()
    expect(localStorage.getItem(STUDIO_TOUR_KEY)).toBe('1')
    expect(localStorage.getItem('studio.tapHint.seen')).toBe('1')
  })

  it('does not open, nor mark done, when no target is on screen (W1)', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() =>
      ({ left: 0, top: 0, width: 0, height: 0, x: 0, y: 0, right: 0, bottom: 0, toJSON: () => ({}) }) as DOMRect)
    render(ui(true))
    await screen.findByText('scene')
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(STUDIO_TOUR_KEY)).toBeNull()
  })

  it('(d) starts with the view locked too (readiness does not look at the lock)', async () => {
    // The lock lives in ThreeDPage and only hides TapHint; StudioPage is told ready either way.
    const { useViewLockStore } = await import('@/store/viewLockStore')
    useViewLockStore.setState({ locked: true })
    render(ui(true))
    expect(await screen.findByRole('dialog', { name: sceneTitle() })).toBeInTheDocument()
    useViewLockStore.setState({ locked: false })
  })

  it('(e) tells the page the tour is on', async () => {
    render(ui(true))
    await screen.findByRole('dialog', { name: sceneTitle() })
    expect(screen.getByTestId('active')).toHaveTextContent('true')
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.skip') }))
    expect(screen.getByTestId('active')).toHaveTextContent('false')
  })


  it('a storage that throws: skip still closes the tour, and it does not reopen', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    render(ui(true))
    await screen.findByRole('dialog', { name: sceneTitle() })
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.skip') }))
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows "?" on every phone view, and a press while not ready opens the tour once ready', async () => {
    localStorage.setItem(STUDIO_TOUR_KEY, '1')
    const { rerender } = render(ui(false))
    await screen.findByText('scene')
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.help_btn') }))
    await act(async () => {})
    expect(tourCard()).toBeNull()
    rerender(ui(true))
    expect(await screen.findByRole('dialog', { name: sceneTitle() })).toBeInTheDocument()
  })

  it('puts the header targets in place', async () => {
    render(ui(false))
    await screen.findByText('scene')
    expect(document.querySelector('[data-tour="undo"]')).not.toBeNull()
    expect(document.querySelector('[data-tour="menu"]')).toHaveAttribute('aria-label', i18n.t('studio.menu.more'))
  })

  it('header_covered: the header is marked for the tour to keep it in the shade on every step', async () => {
    render(ui(true))
    await screen.findByRole('dialog', { name: sceneTitle() })
    const header = document.querySelector('header') as HTMLElement
    expect(header).toHaveAttribute('data-tour-cover')
    // its buttons (Back, "?", the menu) are under a shade, not in the surface step's hole
    expect(header.contains(document.querySelector('[data-tour="help"]'))).toBe(true)
  })
})

describe('studioTourReady (ThreeDPage)', () => {
  const clear = { panorama: false, cameraStation: null, planShown: false }
  it('is ready on the live editing view (phone or desktop), and not in panorama, a camera or a 2D plan', () => {
    expect(studioTourReady(clear)).toBe(true)
    expect(studioTourReady({ ...clear, panorama: true })).toBe(false)
    expect(studioTourReady({ ...clear, cameraStation: 2 })).toBe(false)
    expect(studioTourReady({ ...clear, planShown: true })).toBe(false)
  })
  it('ignores the view lock', () => {
    expect(studioTourReady({ ...clear, locked: true } as Parameters<typeof studioTourReady>[0])).toBe(true)
  })
})

describe('useStudioTourWiring (ThreeDPage)', () => {
  it('(e) reports readiness and clears the ring and selection as the tour starts', () => {
    const setReady = vi.fn()
    const onStart = vi.fn()
    const onEnd = vi.fn()
    const { rerender, unmount } = renderHook(
      ({ active, ready }) => useStudioTourWiring({ active, ready, setReady, onStart, onEnd }),
      { initialProps: { active: false, ready: true } },
    )
    expect(setReady).toHaveBeenLastCalledWith(true)
    expect(onStart).not.toHaveBeenCalled()
    rerender({ active: true, ready: true })
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onEnd).not.toHaveBeenCalled()
    rerender({ active: false, ready: true })
    expect(onEnd).toHaveBeenCalledTimes(1)
    rerender({ active: false, ready: false })
    expect(setReady).toHaveBeenLastCalledWith(false)
    unmount()
    expect(setReady).toHaveBeenLastCalledWith(false)
  })
})

describe('the studio tour, StudioPage side (task 7)', () => {
  function StepTab() {
    const { setStudioTourReady, studioTourStep } = useOutletContext<StudioContext>()
    useEffect(() => {
      setStudioTourReady?.(true)
      return () => setStudioTourReady?.(false)
    }, [setStudioTourReady])
    return <div data-tour="scene"><p>scene</p><p data-testid="step">{String(studioTourStep ?? null)}</p></div>
  }
  const stepUi = () => (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/studio/r1']}>
        <Routes>
          <Route path="/studio/:roomId" element={<StudioPage />}>
            <Route index element={<StepTab />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )

  it('passes the current step to the page, and null once it ends', async () => {
    render(stepUi())
    await screen.findByRole('dialog', { name: sceneTitle() })
    // The step reaches the page one render after the card: StudioTour reports it from an effect
    // (onStepChange) and StudioPage then re-renders with it. The card's own commit therefore still
    // shows `null`, and findByRole's single setTimeout(0) drain only usually let both scheduler
    // tasks run first (flaky on CI, run 47632463447). Wait for the step itself.
    await waitFor(() => expect(screen.getByTestId('step')).toHaveTextContent('surface'))
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.skip') }))
    expect(screen.getByTestId('step')).toHaveTextContent('null')
  })

  it('waits for the room to load before opening (its furniture is the baseline)', async () => {
    let resolve: (v: unknown) => void = () => {}
    vi.mocked(getRoom).mockImplementationOnce(() => new Promise((r) => { resolve = r }) as ReturnType<typeof getRoom>)
    render(stepUi())
    await screen.findByRole('status')
    expect(screen.queryByText('scene')).toBeNull()
    expect(tourCard()).toBeNull()
    await act(async () => { resolve({ id: 'r1', apartment_id: 'a1', name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 }) })
    expect(await screen.findByRole('dialog', { name: sceneTitle() })).toBeInTheDocument()
  })
})

describe('the studio tour, ThreeDPage side (task 7)', () => {
  const room = { id: 'r1', apartment_id: 'a1', name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 }
  type Ctx = { active?: boolean; step?: StudioTourStepId | null; roomReady?: boolean; at?: string; setReady?: (r: boolean) => void; client?: QueryClient; room?: typeof room; tabSlot?: HTMLDivElement; menuSlot?: HTMLDivElement }
  const page = ({ active = false, step = null, roomReady = true, at = '/studio/r1', setReady, client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), room: theRoom = room, tabSlot, menuSlot }: Ctx = {}) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/studio/:roomId" element={<Outlet context={{ room: theRoom, onSave: async () => {}, roomReady, studioTourActive: active, studioTourStep: step, setStudioTourReady: setReady, tabSlot, menuSlot, closeMenu: () => {} } as unknown as StudioContext} />}>
            <Route index element={<ThreeDPage />} />
            <Route path="mebel" element={<ThreeDPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  const q = (id: string) => document.querySelector(`[data-tour="${id}"]`)
  const place = (id: string) => useRoomStore.getState().placeFurniture({ id, furniture_id: 'f', x: 0, y: 0, rotation: 0 })
  const ids = () => useRoomStore.getState().furniture.map((f) => f.id)

  beforeEach(() => {
    useRoomStore.getState().resetRoom()
  })

  // Tour with the lock on (phone QA #441): the first step asks for a tap on a wall, and the lock
  // makes the scene answer no tap — the tour stood on step 1 for good. The lock is a viewing
  // preference (viewLockStore) and the tour is about editing, so the tour lifts it while it runs
  // and puts it back when it ends.
  it('lock_lifted_for_the_tour: a locked view is unlocked as the tour opens, and locked again as it ends', async () => {
    const { useViewLockStore } = await import('@/store/viewLockStore')
    useViewLockStore.setState({ locked: true })
    const { rerender } = render(page())
    await screen.findByText('wall')
    rerender(page({ active: true, step: 'surface' }))
    expect(useViewLockStore.getState().locked).toBe(false)
    rerender(page({ active: false }))
    expect(useViewLockStore.getState().locked).toBe(true)
    useViewLockStore.setState({ locked: false })
  })

  it('lock_lifted_for_the_tour: an unlocked view stays unlocked, and a lock set during the tour (its lock step) stays', async () => {
    const { useViewLockStore } = await import('@/store/viewLockStore')
    useViewLockStore.setState({ locked: false })
    const { rerender } = render(page())
    await screen.findByText('wall')
    rerender(page({ active: true, step: 'surface' }))
    expect(useViewLockStore.getState().locked).toBe(false)
    rerender(page({ active: false }))
    expect(useViewLockStore.getState().locked).toBe(false)
    rerender(page({ active: true, step: 'lock' }))
    act(() => { useViewLockStore.getState().toggle() })
    rerender(page({ active: false }))
    expect(useViewLockStore.getState().locked).toBe(true)
    useViewLockStore.setState({ locked: false })
  })

  it('surface_step_hides_floating_buttons', async () => {
    const { rerender } = render(page())
    await screen.findByText('wall')
    expect(q('lock')).not.toBeNull()
    expect(q('camera')).not.toBeNull()
    expect(q('undo')).not.toBeNull()
    rerender(page({ active: true, step: 'surface' }))
    expect(q('lock')).toBeNull()
    expect(q('camera')).toBeNull()
    expect(q('undo')).toBeNull()
    expect(q('scene')).not.toBeNull()
    rerender(page({ active: true, step: 'menu' }))
    expect(q('lock')).not.toBeNull()
  })

  // The phone's layout (spec 2026-12-01): what is tapped all the time at the foot, the rest up top.
  // Laid out again 2026-12-02 («ha, topshir»): undo/redo alone at the foot; the stage is a ⋮ row.
  it('phone_bottom_row: undo/redo alone at the foot, no stage pill', async () => {
    render(page())
    await screen.findByText('wall')
    const bar = screen.getByTestId('phone-bottom-bar')
    expect(bar.className).toMatch(/\bbottom-3\b/)
    expect(bar.contains(q('undo'))).toBe(true)
    expect(document.querySelectorAll('[data-tour="undo"]')).toHaveLength(1)
    expect(q('stage')).toBeNull()
  })

  it('phone_top_tools: the camera, the AI designer and the lock go into the header\'s slot', async () => {
    const slot = document.createElement('div')
    document.body.appendChild(slot)
    render(page({ tabSlot: slot }))
    await screen.findByText('wall')
    expect(slot.contains(q('camera'))).toBe(true)
    expect(slot.contains(q('lock'))).toBe(true)
    expect(slot.querySelector(`[aria-label="${i18n.t('ai.builder_title')}"]`)).not.toBeNull()
    expect(document.querySelectorAll('[data-tour="camera"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-tour="lock"]')).toHaveLength(1)
    slot.remove()
  })

  // 2026-12-06: the phone's layout on every width — no desktop camera row or header undo.
  it('phone_layout_everywhere: a wide window has the phone\'s bottom bar and header tools', async () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('min-width'), media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      render(page())
      await screen.findByText('wall')
      expect(screen.getByTestId('phone-bottom-bar')).toBeInTheDocument()
      expect(screen.getByTestId('phone-top-tools')).toBeInTheDocument()
      expect(screen.getByTestId('camera-bar').contains(q('camera'))).toBe(false)
    } finally { window.matchMedia = original }
  })

  it('furniture_step_hides_floating_buttons and keeps the 3D (its hole would leave them tappable)', async () => {
    const { rerender } = render(page())
    await screen.findByText('wall')
    rerender(page({ active: true, step: 'furniture' }))
    expect(q('lock')).toBeNull()
    expect(q('camera')).toBeNull()
    expect(q('stage')).toBeNull()
    expect(q('scene')).not.toBeNull()
  })

  it('surface_and_furniture_steps_hide_the_mebel_pills and the 2D/3D toggle', async () => {
    const toggle = () => screen.queryByRole('switch', { name: i18n.t('studio.plan_toggle.aria') })
    const doors = () => screen.queryByTitle(i18n.t('studio.eshik_deraza_tahrirlash'))
    const { rerender } = render(page({ at: '/studio/r1/mebel' }))
    await screen.findByText('wall')
    expect(toggle()).not.toBeNull()
    expect(doors()).not.toBeNull()
    for (const step of ['surface', 'furniture'] as const) {
      rerender(page({ at: '/studio/r1/mebel', active: true, step }))
      expect(toggle()).toBeNull()
      expect(doors()).toBeNull()
    }
    rerender(page({ at: '/studio/r1/mebel', active: true, step: 'menu' }))
    expect(toggle()).not.toBeNull()
    expect(doors()).not.toBeNull()
  })

  it('catalog_settled: the tour is not ready until the furniture catalog has loaded (it decides the furniture step)', async () => {
    let resolve: (v: unknown) => void = () => {}
    vi.mocked(listCatalogFurniture).mockImplementationOnce(() => new Promise((r) => { resolve = r }) as ReturnType<typeof listCatalogFurniture>)
    const setReady = vi.fn()
    render(page({ setReady }))
    await screen.findByText('wall')
    await act(async () => {})
    expect(setReady).not.toHaveBeenCalledWith(true)
    await act(async () => { resolve({ items: [], total: 0, page: 1, per_page: 100 }) })
    await waitFor(() => expect(setReady).toHaveBeenLastCalledWith(true))
  })

  it('catalog_settled: a catalog that fails to load lets the tour open too', async () => {
    let reject: (e: unknown) => void = () => {}
    vi.mocked(listCatalogFurniture).mockImplementationOnce(() => new Promise((_, r) => { reject = r }) as ReturnType<typeof listCatalogFurniture>)
    const setReady = vi.fn()
    render(page({ setReady }))
    await screen.findByText('wall')
    await act(async () => {})
    expect(setReady).not.toHaveBeenCalledWith(true)
    await act(async () => { reject(new Error('offline')) })
    await waitFor(() => expect(setReady).toHaveBeenLastCalledWith(true))
  })

  const shopRow = (id: string) => ({ id, name_uz: 'Divan', category: 'divan', room_type: 'mehmonxona', store_id: null, store_name: null, placement: 'pol', price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: 100, footprint_d: 50 }) as CatalogFurniture

  it('catalog: every page reaches the store — the 101st model (prod\'s toilet, QA #453) too', async () => {
    const rows = Array.from({ length: 101 }, (_, i) => shopRow(`m${i}`))
    vi.mocked(listCatalogFurniture).mockImplementation(async (p = {}) => {
      const per = p.per_page ?? 20, page = p.page ?? 1
      return { items: rows.slice((page - 1) * per, page * per), total: rows.length, page, per_page: per }
    })
    try {
      render(page({}))
      await screen.findByText('wall')
      await waitFor(() => expect(useRoomStore.getState().catalogFurniture).toHaveLength(101))
      expect(useRoomStore.getState().catalogFurniture.at(-1)?.id).toBe('m100')
      expect(vi.mocked(listCatalogFurniture).mock.calls.map(([p]) => p?.page)).toEqual([1, 2])
    } finally {
      vi.mocked(listCatalogFurniture).mockResolvedValue({ items: [], total: 0, page: 1, per_page: 100 })
    }
  })

  it('catalog_settled: a model placed from a link (?place=) that is not in the catalog does not block the tour', async () => {
    const placeId = '11111111-2222-4333-8444-555555555555'
    vi.mocked(listCatalogFurniture).mockResolvedValueOnce({ items: [shopRow('sofa')], total: 1, page: 1, per_page: 100 } as Awaited<ReturnType<typeof listCatalogFurniture>>)
    vi.mocked(getCatalogFurniture).mockResolvedValueOnce(shopRow(placeId))
    const setReady = vi.fn()
    render(page({ setReady, at: `/studio/r1?place=${placeId}` }))
    await screen.findByText('wall')
    await waitFor(() => expect(useRoomStore.getState().catalogFurniture.map((f) => f.id)).toEqual(['sofa', placeId]))
    await act(async () => {})
    expect(setReady).toHaveBeenLastCalledWith(true)
  })

  it('catalog_settled: offline (the catalog query paused) the tour opens', async () => {
    onlineManager.setOnline(false)
    try {
      const setReady = vi.fn()
      render(page({ setReady }))
      await screen.findByText('wall')
      await waitFor(() => expect(setReady).toHaveBeenLastCalledWith(true))
    } finally {
      onlineManager.setOnline(true)
    }
  })

  describe('a slow catalog', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true }) })
    afterEach(() => { vi.useRealTimers() })

    it('under 8 s: the tour waits, and when it opens the catalog (the furniture step) is in the store', async () => {
      let resolve: (v: unknown) => void = () => {}
      vi.mocked(listCatalogFurniture).mockImplementationOnce(() => new Promise((r) => { resolve = r }) as ReturnType<typeof listCatalogFurniture>)
      const catalogAtReady: number[] = []
      const setReady = vi.fn((r: boolean) => { if (r) catalogAtReady.push(useRoomStore.getState().catalogFurniture.length) })
      render(page({ setReady }))
      await screen.findByText('wall')
      await act(async () => { vi.advanceTimersByTime(5000) })
      expect(setReady).not.toHaveBeenCalledWith(true)
      await act(async () => { resolve({ items: [shopRow('sofa')], total: 1, page: 1, per_page: 100 }) })
      await waitFor(() => expect(setReady).toHaveBeenLastCalledWith(true))
      expect(catalogAtReady[0]).toBe(1)
    })

    it('never answering: the tour is let open 8 s after the view was ready', async () => {
      vi.mocked(listCatalogFurniture).mockImplementationOnce(() => new Promise(() => {}) as ReturnType<typeof listCatalogFurniture>)
      const setReady = vi.fn()
      render(page({ setReady }))
      await screen.findByText('wall')
      await act(async () => { vi.advanceTimersByTime(7500) })
      expect(setReady).not.toHaveBeenCalledWith(true)
      await act(async () => { vi.advanceTimersByTime(600) })
      expect(setReady).toHaveBeenLastCalledWith(true)
    })
  })

  it('scene_drawn: the tour is not ready until the 3D scene has drawn its first frame', async () => {
    sceneDraws = false
    const setReady = vi.fn()
    render(page({ setReady }))
    await screen.findByText('wall')
    await act(async () => {})
    expect(setReady).not.toHaveBeenCalledWith(true)
    act(() => drawScene?.())
    await waitFor(() => expect(setReady).toHaveBeenLastCalledWith(true))
  })

  describe('a scene that never draws', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true }) })
    afterEach(() => { vi.useRealTimers() })

    it('scene_drawn: the tour is let open 8 s after the view was ready', async () => {
      sceneDraws = false
      const setReady = vi.fn()
      render(page({ setReady }))
      await screen.findByText('wall')
      await act(async () => { vi.advanceTimersByTime(7500) })
      expect(setReady).not.toHaveBeenCalledWith(true)
      await act(async () => { vi.advanceTimersByTime(600) })
      expect(setReady).toHaveBeenLastCalledWith(true)
    })

    it('scene_drawn: StrictMode\'s simulated remount does not lose the 8 s fallback', async () => {
      sceneDraws = false
      vi.mocked(listCatalogFurniture).mockImplementationOnce(() => new Promise(() => {}) as ReturnType<typeof listCatalogFurniture>)
      const setReady = vi.fn()
      render(<StrictMode>{page({ setReady })}</StrictMode>)
      await screen.findByText('wall')
      await act(async () => { vi.advanceTimersByTime(8100) })
      expect(setReady).toHaveBeenLastCalledWith(true)
    })
  })

  it('surface_pick_emits_and_closes_radial', async () => {
    const picked = vi.fn()
    const off = onTourEvent('surface-picked', picked)
    const { rerender } = render(page())
    fireEvent.click(await screen.findByText('wall'))
    expect(screen.getByTestId('radial')).toBeInTheDocument()
    expect(picked).not.toHaveBeenCalled()
    rerender(page({ active: true, step: 'surface' }))
    expect(screen.queryByTestId('radial')).toBeNull()
    fireEvent.click(screen.getByText('wall'))
    expect(picked).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('radial')).toBeNull()
    off()
  })

  it('wall_unselected_after_surface_step: the wall picked on step 1 is let go once the step is done, and at the end', async () => {
    const wall = () => screen.getByTestId('selected-wall')
    const { rerender } = render(page({ active: true, step: 'surface' }))
    fireEvent.click(await screen.findByText('wall'))
    // still selected while the step shows its check
    expect(wall()).toHaveTextContent('w1')
    rerender(page({ active: true, step: 'furniture' }))
    expect(wall()).toHaveTextContent('null')

    // the tour ending on the surface step lets it go too
    rerender(page({ active: true, step: 'surface' }))
    fireEvent.click(screen.getByText('wall'))
    expect(wall()).toHaveTextContent('w1')
    rerender(page({ active: false, step: null }))
    expect(wall()).toHaveTextContent('null')
  })

  it('furniture_pick_on_surface_step (#2): a tap on furniture does the step too, and is let go once it moves on', async () => {
    const picked = vi.fn()
    const off = onTourEvent('surface-picked', picked)
    const fur = () => screen.getByTestId('selected-fur')
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(page({ active: true, step: 'surface', client }))
    fireEvent.click(await screen.findByText('chair'))
    expect(picked).toHaveBeenCalledTimes(1)
    rerender(page({ active: true, step: 'furniture', client }))
    expect(fur()).toHaveTextContent('null')
    // on any other step a furniture pick is no surface pick
    fireEvent.click(screen.getByText('chair'))
    expect(picked).toHaveBeenCalledTimes(1)
    off()
  })

  it('scene_pick_on_surface_step (QA 2026-12-01): a light, rail, pipe, door, window or part does the step and selects nothing', async () => {
    const picked = vi.fn()
    const off = onTourEvent('surface-picked', picked)
    const { useFixtureSelection } = await import('@/features/studio/fixtureSelection')
    useFixtureSelection.getState().select(null)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(page({ active: true, step: 'surface', client }))
    await screen.findByText('light')
    const things = ['light', 'rail', 'pipe', 'door', 'window', 'part']
    things.forEach((name) => fireEvent.click(screen.getByText(name)))
    expect(picked).toHaveBeenCalledTimes(things.length)
    expect(screen.getByTestId('selected-light')).toHaveTextContent('null')
    expect(useFixtureSelection.getState().sel).toBeNull()
    // on any other step they are ordinary picks again
    rerender(page({ active: true, step: 'furniture', client }))
    fireEvent.click(screen.getByText('light'))
    expect(picked).toHaveBeenCalledTimes(things.length)
    expect(screen.getByTestId('selected-light')).toHaveTextContent('l1')
    off()
  })

  it('scene_pick_without_a_tour selects and says nothing', async () => {
    const picked = vi.fn()
    const off = onTourEvent('surface-picked', picked)
    render(page())
    fireEvent.click(await screen.findByText('light'))
    expect(screen.getByTestId('selected-light')).toHaveTextContent('l1')
    expect(picked).not.toHaveBeenCalled()
    off()
  })

  it('furniture_pick_without_a_tour selects it and says nothing', async () => {
    const picked = vi.fn()
    const off = onTourEvent('surface-picked', picked)
    render(page())
    fireEvent.click(await screen.findByText('chair'))
    expect(screen.getByTestId('selected-fur')).toHaveTextContent('f1')
    expect(picked).not.toHaveBeenCalled()
    off()
  })

  it('hand_upper_scene (#2): the scene asks the tour hand for its upper part', async () => {
    render(page())
    await screen.findByText('wall')
    expect(q('scene')).toHaveAttribute('data-tour-hand-y', '0.3')
  })

  it('scene_drawn_per_room (#5): switching rooms waits for the new room\'s first frame again', async () => {
    const setReady = vi.fn()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(page({ setReady, client }))
    await screen.findByText('wall')
    await waitFor(() => expect(setReady).toHaveBeenLastCalledWith(true))
    rerender(page({ setReady, client, room: { ...room, id: 'r2' } }))
    await act(async () => {})
    expect(setReady).toHaveBeenLastCalledWith(false)
    act(() => drawScene?.())
    await waitFor(() => expect(setReady).toHaveBeenLastCalledWith(true))
  })

  it('wall_selection_untouched_without_a_tour', async () => {
    render(page())
    fireEvent.click(await screen.findByText('wall'))
    expect(screen.getByTestId('selected-wall')).toHaveTextContent('w1')
  })

  // The furniture step is «Polni bosing → Mebel → buyum» (2026-12-02): the corner menu it used is gone.
  const wallRow = (id: string) => ({ ...shopRow(id), name_uz: 'Oyna', category: 'boshqa', placement: 'devor' }) as CatalogFurniture

  it('floor_mebel_target: the furniture step\'s target is there only while the floor has a piece to place', async () => {
    useRoomStore.setState({ catalogFurniture: [], userFurniture: [] })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(page({ client }))
    await screen.findByText('wall')
    await act(async () => {})
    expect(q('floor-mebel')).toBeNull()
    act(() => { useRoomStore.setState({ catalogFurniture: [shopRow('sofa')] }) })
    rerender(page({ client }))
    const target = q('floor-mebel')!
    expect(target).not.toBeNull()
    expect(target.className).toContain('pointer-events-none')
    expect(target).toHaveAttribute('data-tour-hand-y')
  })

  it('ring_kept_on_furniture_step: a tap opens the ring on the furniture step (and no other), with only its Mebel, panel left out', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(page({ active: true, step: 'furniture', client }))
    await screen.findByText('wall')
    await act(async () => {})
    act(() => { useRoomStore.setState({ catalogFurniture: [wallRow('mirror')] }) })
    fireEvent.click(screen.getByText('wall'))
    const ring = screen.getByTestId('radial')
    expect(ring.getAttribute('data-keys')).toBe('mebel')
    expect(ring.getAttribute('data-children')).not.toContain('mebel:panel')
    rerender(page({ active: true, step: 'menu', client }))
    expect(screen.queryByTestId('radial')).toBeNull()
    rerender(page({ active: false, step: null, client }))
    fireEvent.click(screen.getByText('wall'))
    expect(screen.getByTestId('radial').getAttribute('data-keys')!.split(',').length).toBeGreaterThan(1)
  })

  it('restore_view: the stage picked during the tour goes back to the one it opened on', async () => {
    const { rerender } = render(page())
    await screen.findByText('wall')
    expect(useRoomStore.getState().viewStage).toBe('full')
    const menuSlot = document.createElement('div')
    document.body.appendChild(menuSlot)
    rerender(page({ active: true, step: 'menu', menuSlot }))
    const openedOn = screen.getByTestId('dock').getAttribute('data-phase')
    fireEvent.click(within(menuSlot).getByRole('button', { name: new RegExp(`^${i18n.t('studio.stage_view.stage')}:`) }))
    fireEvent.click(within(within(menuSlot).getByTestId('menu-stage-list')).getAllByRole('button')[0])
    expect(useRoomStore.getState().viewStage).not.toBe('full')
    expect(screen.getByTestId('dock')).not.toHaveAttribute('data-phase', openedOn)
    act(() => emitTourEvent('restore-view'))
    expect(useRoomStore.getState().viewStage).toBe('full')
    expect(screen.getByTestId('dock')).toHaveAttribute('data-phase', openedOn)
  })

  it('pending_practice_same_room: the furniture an interrupted tour left is taken out once the room is ready', async () => {
    place('a'); place('b')
    savePractice({ roomId: room.id, ids: ['b'] })
    const { rerender } = render(page({ roomReady: false }))
    await screen.findByText('wall')
    expect(ids()).toEqual(['a', 'b'])
    rerender(page({ roomReady: true }))
    expect(ids()).toEqual(['a'])
    expect(loadPractice(room.id)).toBeNull()
  })

  it('pending_practice_other_room: another room\'s record is left alone', async () => {
    place('a'); place('b')
    savePractice({ roomId: 'other', ids: ['b'] })
    render(page({ roomReady: true }))
    await screen.findByText('wall')
    expect(ids()).toEqual(['a', 'b'])
    expect(loadPractice('other')).toEqual({ roomId: 'other', ids: ['b'] })
  })

  it('pending_practice_per_room: a record of another room written later does not hide this room\'s', async () => {
    place('a'); place('b')
    savePractice({ roomId: room.id, ids: ['b'] })
    savePractice({ roomId: 'other', ids: ['z'] })
    render(page({ roomReady: true }))
    await screen.findByText('wall')
    expect(ids()).toEqual(['a'])
    expect(loadPractice(room.id)).toBeNull()
    expect(loadPractice('other')).toEqual({ roomId: 'other', ids: ['z'] })
  })

  it('pending practice is not cleaned up while a tour is open', async () => {
    place('a'); place('b')
    savePractice({ roomId: room.id, ids: ['b'] })
    const { rerender } = render(page({ roomReady: true, active: true, step: 'surface' }))
    await screen.findByText('wall')
    expect(ids()).toEqual(['a', 'b'])
    expect(loadPractice(room.id)).not.toBeNull()
    rerender(page({ roomReady: true, active: false }))
    expect(ids()).toEqual(['a'])
  })
})

describe('useStudioTourWiring: the view the tour opened on (task 7)', () => {
  type V = { viewStage: string; activePhase: string }
  function setup() {
    const restoreView = vi.fn()
    const hook = renderHook(
      ({ active, view }: { active: boolean; view: V }) =>
        useStudioTourWiring({ active, ready: true, onStart: () => {}, onEnd: () => {}, view, restoreView }),
      { initialProps: { active: false, view: { viewStage: 'full', activePhase: 'boyoq' } } },
    )
    return { restoreView, ...hook }
  }

  it('restore_view: restores the snapshot from the start, once', () => {
    const { restoreView, rerender } = setup()
    rerender({ active: true, view: { viewStage: 'full', activePhase: 'boyoq' } })
    rerender({ active: true, view: { viewStage: 'suvoq', activePhase: 'suvoq' } })
    act(() => emitTourEvent('restore-view'))
    expect(restoreView).toHaveBeenCalledTimes(1)
    expect(restoreView).toHaveBeenLastCalledWith({ viewStage: 'full', activePhase: 'boyoq' })
    act(() => emitTourEvent('restore-view'))
    rerender({ active: false, view: { viewStage: 'full', activePhase: 'boyoq' } })
    expect(restoreView).toHaveBeenCalledTimes(1)
  })

  it('restores on end when no restore-view came, and does not listen once ended', () => {
    const { restoreView, rerender } = setup()
    rerender({ active: true, view: { viewStage: 'full', activePhase: 'boyoq' } })
    rerender({ active: true, view: { viewStage: 'suvoq', activePhase: 'suvoq' } })
    rerender({ active: false, view: { viewStage: 'suvoq', activePhase: 'suvoq' } })
    expect(restoreView).toHaveBeenCalledTimes(1)
    act(() => emitTourEvent('restore-view'))
    expect(restoreView).toHaveBeenCalledTimes(1)
  })
})

describe('usePendingPracticeCleanup (task 7)', () => {
  const place = (id: string) => useRoomStore.getState().placeFurniture({ id, furniture_id: 'f', x: 0, y: 0, rotation: 0 })
  const ids = () => useRoomStore.getState().furniture.map((f) => f.id)
  beforeEach(() => { useRoomStore.getState().resetRoom() })

  it('runs once per room open', () => {
    place('a'); place('b'); place('c')
    savePractice({ roomId: 'r1', ids: ['b'] })
    const { rerender } = renderHook(
      ({ roomReady }) => usePendingPracticeCleanup({ roomId: 'r1', roomReady, tourActive: false }),
      { initialProps: { roomReady: true } },
    )
    expect(ids()).toEqual(['a', 'c'])
    savePractice({ roomId: 'r1', ids: ['c'] })
    rerender({ roomReady: false })
    rerender({ roomReady: true })
    expect(ids()).toEqual(['a', 'c'])
  })
})

describe('the studio tour over the real 3D page (visual check #1)', () => {
  const shopRow = (id: string) => ({ id, name_uz: 'Divan', category: 'divan', room_type: 'mehmonxona', store_id: null, store_name: null, placement: 'pol', price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: 100, footprint_d: 50 }) as CatalogFurniture
  const fullUi = () => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/studio/r1']}>
        <Routes>
          <Route path="/studio/:roomId" element={<StudioPage />}>
            <Route index element={<ThreeDPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  beforeEach(() => {
    useRoomStore.getState().resetRoom()
    // The room loads, so the store holds it and the phone's room chip (the tour's room step) is there.
    vi.mocked(getRoom).mockResolvedValue({ id: 'r1', apartment_id: 'a1', name: 'Zal', length: 4, width: 3, ceiling_height: 2.7, area: 12 } as Awaited<ReturnType<typeof getRoom>>)
    vi.mocked(listCatalogFurniture).mockResolvedValue({ items: [shopRow('sofa')], total: 1, page: 1, per_page: 100 } as Awaited<ReturnType<typeof listCatalogFurniture>>)
  })
  afterEach(() => {
    vi.mocked(listCatalogFurniture).mockResolvedValue({ items: [], total: 0, page: 1, per_page: 100 })
  })

  it('surface done -> the furniture step shows (2/7), once furniture is added the shop step (3/7), then the ⋮ step (4/7)', async () => {
    render(fullUi())
    const surface = await screen.findByRole('dialog', { name: sceneTitle() })
    expect(surface).toHaveTextContent('1/7')
    act(() => emitTourEvent('surface-picked'))
    const furniture = await screen.findByRole('dialog', { name: i18n.t('studio.tour.furniture.body') }, { timeout: 3000 })
    expect(furniture).toHaveTextContent('2/7')
    // still there after the vanish grace
    await act(async () => { await new Promise((r) => setTimeout(r, 700)) })
    expect(screen.getByRole('dialog', { name: i18n.t('studio.tour.furniture.body') })).toHaveTextContent('2/7')
    act(() => { useRoomStore.getState().placeFurniture({ id: 'new', furniture_id: 'sofa', x: 0, y: 0, rotation: 0 }) })
    const shop = await screen.findByRole('dialog', { name: i18n.t('studio.tour.shop.body') }, { timeout: 3000 })
    await waitFor(() => expect(shop).toHaveTextContent('3/7'))
    fireEvent.click(within(shop).getByRole('button', { name: i18n.t('studio.tour.next') }))
    const menuTexts = ['phone', 'phone_untyped', 'phone_flat'].map((v) => i18n.t(`studio.tour.menu.body_${v}`))
    const menu = await screen.findByRole('dialog', { name: (n) => menuTexts.includes(n) }, { timeout: 3000 })
    await waitFor(() => expect(menu).toHaveTextContent('4/7'))
  })
})
