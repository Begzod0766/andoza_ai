// The Studio tour over the real Studio (StudioPage + ThreeDPage), on a phone and on a desktop
// (spec 2026-12-02, studio-qollanma-yangilash): every step's target is really on the page, and the
// tour runs to its end — a room of a known kind, one of none, a flat of several rooms, the lock on.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { STUDIO_TOUR_KEY, STUDIO_TOUR_STEPS, STUDIO_TOUR_STEPS_DESKTOP } from '@/lib/studioTour'
import { emitTourEvent } from '@/lib/studioTourEvents'
import { useRoomStore } from '@/store/roomStore'
import { useViewLockStore } from '@/store/viewLockStore'
import { getRoom, getRooms, listCatalogFurniture, type CatalogFurniture } from '@/lib/api'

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
  updateRoom: vi.fn().mockResolvedValue({}),
}))
vi.mock('../three-d/ThreeDCanvasScene', async () => {
  const { useEffect } = await import('react')
  return {
    ThreeDCanvasScene: (p: { onSceneDrawn?: () => void }) => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => { p.onSceneDrawn?.() }, [])
      return <p>canvas</p>
    },
  }
})

import StudioPage from '../StudioPage'
import ThreeDPage from '../ThreeDPage'

const sofa = { id: 'sofa', name_uz: 'Divan', category: 'divan', room_type: 'mehmonxona', store_id: null, store_name: null, placement: 'pol', price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: 100, footprint_d: 50 } as CatalogFurniture

const ui = () => (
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

const q = (id: string) => document.querySelector(`[data-tour="${id}"]`)
const body = (id: string, variant?: string) => i18n.t(`studio.tour.${id}.${variant ? `body_${variant}` : 'body'}`)
const card = (id: string, variant?: string) => screen.findByRole('dialog', { name: body(id, variant) }, { timeout: 3000 })
// A step's card once its count has settled: the page shows a step's later targets an effect after the
// step starts, so for a frame a show step can read as the last one.
const cardAt = async (id: string, count: string, variant?: string) => {
  await card(id, variant)
  await waitFor(() => expect(screen.getByRole('dialog', { name: body(id, variant) })).toHaveTextContent(count))
}
// The card's own buttons (a show step's hole is a Next button too).
const inCard = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name })
const next = () => fireEvent.click(inCard(i18n.t('studio.tour.next')))
const done = () => fireEvent.click(inCard(i18n.t('studio.tour.done')))
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })

beforeEach(() => {
  compact = true
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  // The store holds the room, as after a real load (the ⋮ kind row and its dot wait for that).
  useRoomStore.setState({ roomId: 'r1', name: ROOM.name, roomType: 'mehmonxona' })
  useViewLockStore.setState({ locked: false })
  vi.mocked(getRoom).mockResolvedValue(ROOM as Awaited<ReturnType<typeof getRoom>>)
  vi.mocked(getRooms).mockResolvedValue([ROOM] as Awaited<ReturnType<typeof getRooms>>)
  vi.mocked(listCatalogFurniture).mockResolvedValue({ items: [sofa], total: 1, page: 1, per_page: 100 } as Awaited<ReturnType<typeof listCatalogFurniture>>)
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
  useViewLockStore.setState({ locked: false })
})

/** Steps 1–2 of either tour: the surface, then a piece of furniture from the floor's ring. */
async function surfaceAndFurniture(total: number) {
  expect(await card('surface')).toHaveTextContent(`1/${total}`)
  act(() => emitTourEvent('surface-picked'))
  expect(await card('furniture')).toHaveTextContent(`2/${total}`)
  act(() => { useRoomStore.getState().placeFurniture({ id: 'practice', furniture_id: 'sofa', x: 0, y: 0, rotation: 0 }) })
}

/** The keep-or-remove question after Done, when practice furniture is still in the room. */
function keepPractice() {
  fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.practice_keep') }))
}

describe('the phone tour (6 steps)', () => {
  it('lists the six steps: the room kind and the stage are one ⋮ step (2026-12-02, «ha, topshir»)', () => {
    expect(STUDIO_TOUR_STEPS.map((s) => s.id)).toEqual(['surface', 'furniture', 'menu', 'undo', 'camera', 'lock'])
  })

  it('targets_present: every step\'s first target is on the phone\'s Studio, and none twice', async () => {
    localStorage.setItem(STUDIO_TOUR_KEY, '1')
    render(ui())
    await screen.findByText('canvas')
    await wait(50)
    for (const step of STUDIO_TOUR_STEPS) {
      expect(document.querySelectorAll(`[data-tour="${step.targets[0]}"]`), step.id).toHaveLength(1)
    }
    // the corner menu is gone from the phone, and the stage pill and the room chip from its 3D
    expect(document.querySelector('[data-tour^="arc"]')).toBeNull()
    expect(document.querySelector('[data-tour="stage"]')).toBeNull()
    expect(document.querySelector('[data-tour="room-chip"]')).toBeNull()
  })

  it('room_of_a_known_kind: runs 1/6 … 6/6 to the end, and remembers it under v3', async () => {
    render(ui())
    await surfaceAndFurniture(6)
    await cardAt('menu', '3/6', 'phone')
    next()
    await cardAt('undo', '4/6')
    next()
    await cardAt('camera', '5/6')
    next()
    await cardAt('lock', '6/6')
    done()
    keepPractice()
    await wait(20)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(STUDIO_TOUR_KEY)).toBe('1')
    expect(STUDIO_TOUR_KEY).toBe('studio.tour.v3.done')
  })

  it('room_of_no_kind: the ⋮ step points at the dot and asks for a kind', async () => {
    vi.mocked(getRoom).mockResolvedValue({ ...ROOM, name: 'Xona 1', room_type: null } as unknown as Awaited<ReturnType<typeof getRoom>>)
    useRoomStore.setState({ name: 'Xona 1', roomType: null })
    render(ui())
    await surfaceAndFurniture(6)
    await cardAt('menu', '3/6', 'phone_untyped')
    expect(screen.getByTestId('menu-badge')).toBeInTheDocument()
  })

  it('flat: the ⋮ step names the whole flat and the other rooms', async () => {
    vi.mocked(getRooms).mockResolvedValue([ROOM, { ...ROOM, id: 'r2', name: 'Oshxona', room_type: 'oshxona' }] as Awaited<ReturnType<typeof getRooms>>)
    render(ui())
    await surfaceAndFurniture(6)
    await cardAt('menu', '3/6', 'phone_flat')
  })

  it('lock_on: the tour lifts the lock, says it comes back, and puts it back at the end', async () => {
    useViewLockStore.setState({ locked: true })
    render(ui())
    await surfaceAndFurniture(6)
    expect(useViewLockStore.getState().locked).toBe(false)
    await cardAt('menu', '3/6', 'phone'); next()
    await cardAt('undo', '4/6'); next()
    await cardAt('camera', '5/6'); next()
    await cardAt('lock', '6/6', 'restored')
    done()
    keepPractice()
    await wait(20)
    expect(useViewLockStore.getState().locked).toBe(true)
  })
})

describe('the ⋮ dot on a phone', () => {
  it('is on while the room\'s kind is unknown and goes once a kind is picked in ⋮', async () => {
    localStorage.setItem(STUDIO_TOUR_KEY, '1')
    vi.mocked(getRoom).mockResolvedValue({ ...ROOM, name: 'Xona 1', room_type: null } as unknown as Awaited<ReturnType<typeof getRoom>>)
    useRoomStore.setState({ name: 'Xona 1', roomType: null })
    render(ui())
    await screen.findByText('canvas')
    const badge = await screen.findByTestId('menu-badge')
    expect(badge).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(i18n.t('studio.menu.more')) }))
    fireEvent.click(within(await screen.findByTestId('phone-menu-rows')).getByRole('button', { name: i18n.t('rooms.type_choose') }))
    fireEvent.click(screen.getByRole('option', { name: i18n.t('rooms.type.hammom') }))
    await waitFor(() => expect(screen.queryByTestId('menu-badge')).toBeNull())
  })

  it('is off for a room of known kind', async () => {
    localStorage.setItem(STUDIO_TOUR_KEY, '1')
    render(ui())
    await screen.findByText('canvas')
    await wait(50)
    expect(screen.queryByTestId('menu-badge')).toBeNull()
  })

  it('is never on a desktop, whose header has the kind', async () => {
    compact = false
    vi.mocked(getRoom).mockResolvedValue({ ...ROOM, name: 'Xona 1', room_type: null } as unknown as Awaited<ReturnType<typeof getRoom>>)
    useRoomStore.setState({ name: 'Xona 1', roomType: null })
    render(ui())
    await screen.findByText('canvas')
    await wait(50)
    expect(screen.queryByTestId('menu-badge')).toBeNull()
  })
})

// QA #456 6d: a picked piece's name card («Стол Double Tower») stood over the open stage list and was
// cut. The 3D's labels stack inside the scene box (isolate, ThreeDPage); the stage and room-kind
// lists are ⋮ rows in the header now, outside that box, so no label can come over them.
describe('the ⋮ rows and the 3D labels', () => {
  it('menu_rows_outside_scene: the stage list opens in the header, not in the scene box', async () => {
    localStorage.setItem(STUDIO_TOUR_KEY, '1')
    render(ui())
    await screen.findByText('canvas')
    fireEvent.click(screen.getByRole('button', { name: new RegExp(i18n.t('studio.menu.more')) }))
    const rows = await screen.findByTestId('phone-menu-rows')
    fireEvent.click(within(rows).getByRole('button', { name: new RegExp(`^${i18n.t('studio.stage_view.stage')}:`) }))
    const list = await screen.findByTestId('menu-stage-list')
    expect(list.closest('header')).not.toBeNull()
    expect(list.closest('[data-tour="scene"]')).toBeNull()
    expect(document.querySelector('[data-tour="scene"]')!.className).toContain('isolate')
  })
})

describe('the desktop tour (11 steps, only from «?»)', () => {
  beforeEach(() => { compact = false })

  it('lists the eleven desktop steps', () => {
    expect(STUDIO_TOUR_STEPS_DESKTOP.map((s) => s.id)).toEqual(
      ['surface', 'furniture', 'stage', 'design', 'room', 'undo', 'camera', 'lock', 'ai', 'menu', 'help'],
    )
  })

  it('targets_present: every step\'s first target is on the desktop Studio', async () => {
    render(ui())
    await screen.findByText('canvas')
    await wait(50)
    for (const step of STUDIO_TOUR_STEPS_DESKTOP) {
      expect(q(step.targets[0]), step.id).not.toBeNull()
    }
    // the stage's desktop target is the left list (the pill is lg:hidden there)
    expect(document.querySelector('nav[data-tour="stage"]')).not.toBeNull()
  })

  it('does not start by itself; «?» runs all eleven steps, and remembers nothing', async () => {
    render(ui())
    await screen.findByText('canvas')
    await wait(50)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.tour.help_btn') }))
    await surfaceAndFurniture(11)
    expect(await card('stage', 'desktop')).toHaveTextContent('3/11')
    const nav = document.querySelector('nav[data-tour="stage"]') as HTMLElement
    fireEvent.click(nav.querySelectorAll('button')[1])
    expect(await card('design')).toHaveTextContent('4/11'); next()
    expect(await card('room')).toHaveTextContent('5/11'); next()
    expect(await card('undo', 'desktop')).toHaveTextContent('6/11'); next()
    expect(await card('camera')).toHaveTextContent('7/11'); next()
    expect(await card('lock')).toHaveTextContent('8/11'); next()
    expect(await card('ai')).toHaveTextContent('9/11'); next()
    expect(await card('menu')).toHaveTextContent('10/11'); next()
    expect(await card('help')).toHaveTextContent('11/11')
    done()
    keepPractice()
    await wait(20)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(STUDIO_TOUR_KEY)).toBeNull()
  })

  it('flat: the menu step names moving rooms', async () => {
    vi.mocked(getRooms).mockResolvedValue([ROOM, { ...ROOM, id: 'r2', name: 'Oshxona', room_type: 'oshxona' }] as Awaited<ReturnType<typeof getRooms>>)
    render(ui())
    await screen.findByText('canvas')
    await waitFor(() => expect(q('menu')).toHaveAttribute('data-tour-variant', 'flat'))
  })
})

describe('the tour copy', () => {
  it('has every step\'s text, and its variants, in uz, ru and en', () => {
    const keys = [
      'surface.body', 'furniture.body', 'room.body', 'room.body_untyped', 'room.body_flat', 'stage.body', 'stage.body_desktop',
      'design.body', 'undo.body', 'undo.body_desktop', 'camera.body', 'lock.body', 'lock.body_restored', 'ai.body',
      'menu.body', 'menu.body_flat', 'menu.body_phone', 'menu.body_phone_untyped', 'menu.body_phone_flat', 'help.body',
    ]
    for (const lng of ['uz', 'ru', 'en']) {
      for (const k of keys) expect(i18n.exists(`studio.tour.${k}`, { lng }), `${lng} ${k}`).toBe(true)
    }
  })
})
