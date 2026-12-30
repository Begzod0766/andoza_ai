import * as React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SharedRoomPage from './SharedRoomPage'
import { applyLanguage } from '@/i18n'
import ru from '@/i18n/locales/ru.json'
import en from '@/i18n/locales/en.json'

import { useRoomStore } from '@/store/roomStore'
import { sharedModels, needsSharedCatalog } from './sharedRoomSession'

// Replace WebGL alone. Verify the public room, the camera dimensions and the
// same store/catalog input the renderer consumes before starting the GLBs.
vi.mock('@react-three/fiber', () => ({ Canvas: () => <div data-testid="canvas" /> }))
vi.mock('@react-three/drei', () => ({ OrbitControls: () => null }))
vi.mock('@/components/studio/StudioBasisSupport', () => ({ StudioBasisSupport: () => null }))
vi.mock('@/pages/studio/three-d/MultiTouchPan', () => ({ MultiTouchPan: () => null }))
vi.mock('@/pages/studio/ThreeDPage', () => ({
  RoomScene: () => null, SceneLighting: () => null, PlacedLights: () => null,
}))
vi.mock('@/features/studio/StudioFurniture', () => ({ FurnitureItem: () => null }))

const listAllCatalogFurniture = vi.fn()
const getPublicRoom = vi.fn()

vi.mock('@/lib/api', () => ({
  getPublicRoom: (...args: unknown[]) => getPublicRoom(...args),
  listAllCatalogFurniture: (...args: unknown[]) => listAllCatalogFurniture(...args),
}))

function renderShared(token = 'tok123') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/share/${token}`]}>
        <Routes>
          <Route path="/share/:token" element={<SharedRoomPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  getPublicRoom.mockClear()
  listAllCatalogFurniture.mockClear()
})
afterEach(() => applyLanguage('uz'))

describe('SharedRoomPage (public read-only share link)', () => {
  it('shows a loading message before the API responds', () => {
    getPublicRoom.mockReturnValue(new Promise(() => {})) // never resolves
    renderShared()

    expect(screen.getByText(/Yuklanmoqda/i)).toBeInTheDocument()
  })

  it('shows a not-found message for an invalid or revoked token, without leaking which', async () => {
    getPublicRoom.mockRejectedValue(new Error('HTTP 404'))
    renderShared('does-not-exist')

    await waitFor(() => {
      expect(screen.getByText(/Havola topilmadi/i)).toBeInTheDocument()
    })
    // No hint anywhere in the DOM about whether the room ever existed.
    expect(screen.queryByText(/xona/i)).not.toBeInTheDocument()
  })

  it('requests the room by the token taken from the URL', () => {
    getPublicRoom.mockReturnValue(new Promise(() => {}))
    renderShared('my-specific-token')

    expect(getPublicRoom).toHaveBeenCalledWith('my-specific-token')
  })

  it.each([['ru', ru.share], ['en', en.share]] as const)('speaks %s on the loading and not-found screens', async (language, texts) => {
    applyLanguage(language)
    getPublicRoom.mockReturnValue(new Promise(() => {}))
    const loading = renderShared()
    expect(screen.getByText(texts.loading)).toBeInTheDocument()
    loading.unmount()

    getPublicRoom.mockRejectedValue(new Error('HTTP 404'))
    renderShared('gone')
    expect(await screen.findByText(texts.notFoundTitle)).toBeInTheDocument()
    expect(screen.getByText(texts.notFoundSubtitle)).toBeInTheDocument()
  })
})


describe('guest room hydration', () => {
  it('shows all seven catalog items and keeps the server name, wall openings and height without touching the visitor’s draft', async () => {
    const furniture = Array.from({ length: 7 }, (_, i) =>
      ({ id: 'item' + i, furniture_id: 'model' + i, x: i * 500, y: 200, rotation: 0.4 }))
    const rows = furniture.map(({ furniture_id }) => ({ id: furniture_id, glb_url: '/media/' + furniture_id + '.glb' }))
    const room = {
      name: 'QA Mehmonxona', room_type: 'mehmonxona', ceiling_h: 3.2, surfaces: {},
      geometry: { walls: ['A', 'B', 'C', 'D'].map((id, i) => ({
        id, length: i % 2 ? 3.5 : 5.08,
        elements: i ? [] : [{ type: 'door', width: 0.9, height: 2.1, position: 0.4 }],
      })) },
      state: { furniture, lights: [{ id: 'chandelier' }],
        washers: [{ id: 'washer', wallId: 'B', positionMm: 600 }],
        towelRails: [{ id: 'rail', wallId: 'A', positionMm: 850, heightMm: 900 }],
      },
    }
    getPublicRoom.mockResolvedValue(room)
    listAllCatalogFurniture.mockResolvedValue(rows)
    useRoomStore.setState({ name: 'Unfinished private draft', ceilingHeight: 2450, isDirty: true })
    const original = useRoomStore.getState()
    const previousHistory = useRoomStore.temporal.getState()
    const key = 'andoza-ai-room-draft'
    const draft = localStorage.getItem(key)
    const page = renderShared()
    expect(await screen.findByRole('heading', { name: room.name })).toBeInTheDocument()
    expect(listAllCatalogFurniture).toHaveBeenCalledWith({ has_model: true })
    expect(screen.getByTestId('canvas')).toBeInTheDocument()
    const guest = useRoomStore.getState()
    expect(guest.ceilingHeight).toBe(3200)
    expect(guest.geometry.walls[0].length).toBe(5080)
    expect(guest.geometry.walls[0].elements).toHaveLength(1)
    expect(guest.furniture).toEqual(furniture)
    expect(guest.lights).toEqual(room.state.lights)
    expect(guest.washers).toEqual(room.state.washers)
    expect(guest.towelRails).toEqual(room.state.towelRails)
    expect(guest.roomType).toBe('mehmonxona')
    expect(guest.plumbingDrag).toBe(false)
    expect(sharedModels(room, guest.catalogFurniture).map(model => model.url)).toEqual(rows.map(row => row.glb_url))
    expect(localStorage.getItem(key)).toBe(draft)
    localStorage.setItem(key, 'new draft saved in another tab')
    page.unmount()
    expect(useRoomStore.getState()).toEqual(original)
    expect(useRoomStore.temporal.getState()).toEqual(previousHistory)
    expect(localStorage.getItem(key)).toBe('new draft saved in another tab')
    useRoomStore.getState().resetRoom()
    expect(localStorage.getItem(key)).not.toBe('new draft saved in another tab')
  })

  it('shows the remaining scene with a warning if a private or withdrawn model is unavailable', async () => {
    const room = {
      name: 'Sinov', geometry: null, ceiling_h: 3, surfaces: null,
      state: {
        furniture: [{ id: 'p', furniture_id: 'private-model' }, { id: 'q', furniture_id: 'couch_84' }],
        userFurniture: [{ id: 'private-model', modelPath: 'https://invalid.example/m.glb' }],
      },
    }
    getPublicRoom.mockResolvedValue(room)
    listAllCatalogFurniture.mockResolvedValue([])
    renderShared()
    expect(await screen.findByText(/Ayrim 3D/)).toBeInTheDocument()
    expect(screen.getByTestId('canvas')).toBeInTheDocument()
    expect(useRoomStore.getState().userFurniture).toEqual([])
    const models = sharedModels(room, [])
    expect(models[0].url).toBeUndefined()
    expect(models[1].url).toMatch(/^\/models\//)
  })

  it('does not wait for the catalog on a built-in-only or empty scene', async () => {
    getPublicRoom.mockResolvedValue({ name: 'Zal', state: { furniture: [{ id: 'p', furniture_id: 'couch_84' }] } })
    renderShared()
    expect(await screen.findByTestId('canvas')).toBeInTheDocument()
    expect(listAllCatalogFurniture).not.toHaveBeenCalled()
  })
})

it('requests catalog door leaves even in an unfurnished shared room', () => {
  expect(needsSharedCatalog({name:'Room', ceiling_h:3, state:null, surfaces:null,
    geometry:{walls:[{id:'A', length:4, elements:[
      {type:'eshik', width:0.9, height:2.1, style_id:'glb:oak'},
    ]}]},
  })).toBe(true)
})
