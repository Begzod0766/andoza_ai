/**
 * Own-image upload in the Studio is for admins only (2026-12-18). The Studio offers the shops'
 * priced products (#588); a user's own wall or floor photo is a surface nobody sells. An image
 * already on the room still shows and can be removed: only the upload is taken away.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useRoomStore } from '@/store/roomStore'
import { useAuthStore } from '@/store/authStore'
import type { Room, Wallpaper } from '@/lib/api'
import { DesignPanel } from '../DesignPanel'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { FloorSection } from './FloorSection'
import { WallFloorTargetPanel } from './WallFloorTargetPanel'

const library = vi.hoisted(() => ({ items: [] as Wallpaper[] }))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  listStudioWallpapers: vi.fn(async () => library.items),
  listWallpapers: vi.fn(async () => library.items),
  uploadWallpaper: vi.fn(),
  deleteWallpaper: vi.fn(),
  updateRoom: vi.fn(),
  getMaterials: vi.fn(async () => []),
}))
vi.mock('@/lib/api/materials', () => ({ getMaterials: vi.fn(async () => []) }))

const SHOP_WALLPAPER = {
  id: 'w1', name: 'Gul oboy', url: '/media/wallpapers/w1.jpg', kind: 'suvoq', store_id: 's1',
} as unknown as Wallpaper

const USER = { id: 'u1', phone: null, username: 'qa_user', name: 'User', is_admin: false, created_at: '' }
const ADMIN = { ...USER, id: 'a1', username: 'qa_admin', is_admin: true }
const UPLOAD = /Rasm yuklash/

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><ConfirmProvider>{ui}</ConfirmProvider></QueryClientProvider>)
}
const ROOM = { id: 'r1', name: 'Mehmonxona', room_type: 'mehmonxona' } as unknown as Room

beforeEach(() => {
  library.items = []
  useRoomStore.getState().resetDesignState()
  useAuthStore.setState({ user: USER, isAuthenticated: true })
})

describe('DesignPanel: the wall image picker', () => {
  it('offers no upload to a user, and with no library image drops the block', async () => {
    wrap(<DesignPanel room={ROOM} phase="shpaklovka" />)
    await screen.findByRole('button', { name: 'Teksturani olib tashlash' })
    expect(screen.queryByText(UPLOAD)).toBeNull()
    expect(screen.queryByText('Shpaklovka rasmi')).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
  })

  it('still shows a user the shops\' library, without the upload', async () => {
    library.items = [SHOP_WALLPAPER]
    wrap(<DesignPanel room={ROOM} phase="shpaklovka" />)
    expect(await screen.findByRole('img', { name: 'Gul oboy' })).toBeInTheDocument()
    expect(screen.getByText('Shpaklovka rasmi')).toBeInTheDocument()
    expect(screen.queryByText(UPLOAD)).toBeNull()
  })

  it('keeps the upload for an admin', async () => {
    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    wrap(<DesignPanel room={ROOM} phase="shpaklovka" />)
    expect(await screen.findByText(UPLOAD)).toBeInTheDocument()
    expect(document.querySelector('input[type="file"]')).not.toBeNull()
  })

  it('suvoq tells users the finish applies to all walls and omits admin uploads', async () => {
    wrap(<DesignPanel room={ROOM} phase="suvoq" />)
    expect(await screen.findByText(/Suvoq barcha devorlarga qo'llanadi/)).toBeInTheDocument()
    expect(screen.queryByText(/rasm yuklang/)).toBeNull()
    expect(screen.queryByText(UPLOAD)).toBeNull()
  })

  it('the Oboy tab: no «Devor rasmi» upload for a user, there for an admin', async () => {
    const { unmount } = wrap(<DesignPanel room={ROOM} phase="boyoq" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Oboy' }))
    expect(screen.queryByText('Devor rasmi')).toBeNull()
    expect(screen.queryByText(UPLOAD)).toBeNull()
    unmount()

    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    wrap(<DesignPanel room={ROOM} phase="boyoq" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Oboy' }))
    expect(screen.getByText('Devor rasmi')).toBeInTheDocument()
    expect(screen.getByText(UPLOAD)).toBeInTheDocument()
  })
})

describe('FloorSection: the floor image', () => {
  it('offers no upload to a user, and with nothing to show drops the block', () => {
    wrap(<FloorSection onSetFloorType={() => {}} />)
    expect(screen.queryByText(UPLOAD)).toBeNull()
    expect(screen.queryByText("O'z rasmingiz")).toBeNull()
    expect(screen.queryByText('Pol rasmi')).toBeNull()
  })

  it('a floor image already laid still shows to a user, and can be removed', () => {
    useRoomStore.setState((s) => ({ designState: { ...s.designState, floorTexture: '/media/wallpapers/old.jpg' } }))
    wrap(<FloorSection onSetFloorType={() => {}} />)
    expect(screen.getByText('Pol rasmi')).toBeInTheDocument()
    expect(screen.queryByText(UPLOAD)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Teksturani olib tashlash' }))
    expect(useRoomStore.getState().designState.floorTexture).toBeNull()
  })

  it('keeps the upload for an admin', () => {
    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    wrap(<FloorSection onSetFloorType={() => {}} />)
    expect(screen.getByText(UPLOAD)).toBeInTheDocument()
    expect(screen.getByText("O'z rasmingiz")).toBeInTheDocument()
  })
})

describe('WallFloorTargetPanel: the «Rasm» tab', () => {
  it('is not offered to a user whose floor has no image', () => {
    wrap(<WallFloorTargetPanel handleSetFloorType={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Rasm' })).toBeNull()
    expect(screen.getByText('Pol turi')).toBeInTheDocument()
    expect(screen.queryByText(UPLOAD)).toBeNull()
  })

  it('stays for a user whose floor wears an image, to adjust or remove it, without the upload', () => {
    useRoomStore.setState((s) => ({ designState: { ...s.designState, floorTexture: '/media/wallpapers/old.jpg' } }))
    wrap(<WallFloorTargetPanel handleSetFloorType={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rasm' }))
    expect(screen.getByRole('img', { name: 'Pol teksturasi' })).toBeInTheDocument()
    expect(screen.queryByText(UPLOAD)).toBeNull()
  })

  it('keeps the tab and the upload for an admin', () => {
    useAuthStore.setState({ user: ADMIN, isAuthenticated: true })
    wrap(<WallFloorTargetPanel handleSetFloorType={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rasm' }))
    expect(screen.getByText(UPLOAD)).toBeInTheDocument()
  })
})
