/**
 * Spec 2026-12-19-scan-studio: the scan's doubtful results as one-tap cards, a size-mismatched piece
 * as a plain box, a two-level ceiling, the counted lights.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { useRoomStore } from '@/store/roomStore'
import type { FinishAnalysis, RoomScan, ScanCheck, ScanMatchItem, ScanCatalogPick } from '@/lib/api/rooms'
import type { RoomGeometry } from '@/store/types'
import { ScanReviewSheet } from './ScanReviewSheet'
import { useApplyFinishAnalysis } from './ScanFinishSection'

const getScanMatches = vi.fn()
const markScanReviewed = vi.fn()
const markFinishReviewed = vi.fn()
const answerScanCheck = vi.fn()

vi.mock('@/lib/api/rooms', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/rooms')>()),
  getScanMatches: (...a: unknown[]) => getScanMatches(...a),
  markScanReviewed: (...a: unknown[]) => markScanReviewed(...a),
  markFinishReviewed: (...a: unknown[]) => markFinishReviewed(...a),
  answerScanCheck: (...a: unknown[]) => answerScanCheck(...a),
}))

const WINDOW: ScanCheck = {
  code: 'window_floor_to_ceiling', status: 'unconfirmed', stage: 'geometry',
  target: { type: 'opening', wall_id: '1', element_id: 'api-1', kind: 'deraza' },
  values: { width_m: 2.533, height_m: 2.344, sill_m: 0, ceiling_m: 2.51 },
  frame_url: 'https://media.example/room-scan-checks/r1/a.jpg',
}
const TILE: ScanCheck = {
  code: 'tile_in_dry_room', status: 'unconfirmed', stage: 'finish',
  target: { type: 'wall_finish', wall_id: '2' }, values: { room_type: 'mehmonxona', kind: 'tile' },
}

const GEOMETRY: RoomGeometry = {
  walls: [
    { id: '0', length: 4850, elements: [] },
    { id: '1', length: 3350, elements: [{ id: 'studio-w', type: 'deraza', width: 2533, height: 2344, sill_height: 0, position: 400 }] },
    { id: '2', length: 4850, elements: [] },
    { id: '3', length: 3350, elements: [] },
  ],
  vertices: [[0, 0], [4850, 0], [4850, 3350], [0, 3350]],
}

const ANALYSIS: FinishAnalysis = {
  source: 'scan_frames', analyzed_at: '2026-12-19T10:00:00Z',
  walls: {
    '0': { kind: 'oboy', color: '#EEE5D8', confidence: 0.9 },
    '2': { kind: 'tile', color: '#E8E2D6', confidence: 0.45, tile_height_mm: 2500 },
  },
  floor: null,
  ceiling: { kind: 'plain', color: '#F7F5F0', confidence: 0.8, tiered: true },
  lights: { chandeliers: 1, spots: 8 },
}

const scan = (over: Partial<RoomScan> = {}): RoomScan => ({
  source: 'lidar', roomplan_version: '1', scanned_at: '2026-12-18', usdz_path: 'x', glb_path: null,
  object_count: 0, objects: [], review_done: true, finish_review_done: true, ...over,
})

function Harness({ s }: { s: RoomScan }) {
  const [open, setOpen] = useState(false)
  return <ScanReviewSheet roomId="r1" scan={s} open={open} onOpenChange={setOpen} canAutoOpen onReplaceFurniture={() => {}} />
}

function renderSheet(s: RoomScan) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><Harness s={s} /></QueryClientProvider>)
}

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry: GEOMETRY })
  getScanMatches.mockReset().mockResolvedValue({ review_done: false, items: [] })
  markScanReviewed.mockReset().mockResolvedValue({ review_done: true, stage: null })
  markFinishReviewed.mockReset().mockResolvedValue({ finish_review_done: true })
  answerScanCheck.mockReset()
})

describe('check cards', () => {
  it('open the sheet by themselves, with the owner frame of the wall and three answers', async () => {
    renderSheet(scan({ checks: [WINDOW] }))
    const card = await screen.findByTestId('scan-check')
    expect(screen.getByTestId('scan-review-sheet').className).toContain('translate-y-0')
    expect(card.textContent).toContain('Devor 2: poldan shiftgacha deraza (2.5×2.3 m)')
    expect(card.querySelector('img')?.getAttribute('src')).toBe(WINDOW.frame_url)
    expect(['Deraza', 'Parda', 'Balkon eshigi'].every((n) => screen.getByRole('button', { name: n }))).toBe(true)
  })

  it('«Parda» saves the answer, takes the window out of the room and the card goes', async () => {
    answerScanCheck.mockResolvedValue({ checks: [{ ...WINDOW, status: 'answered', answer: 'curtain' }], finish_analysis: null })
    renderSheet(scan({ checks: [WINDOW] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Parda' }))
    await waitFor(() => expect(screen.queryByTestId('scan-check')).toBeNull())
    expect(answerScanCheck).toHaveBeenCalledWith('r1', { code: 'window_floor_to_ceiling', wall_id: '1', element_id: 'api-1', answer: 'curtain' })
    expect(useRoomStore.getState().geometry.walls[1].elements).toEqual([])
  })

  it('«Balkon eshigi» turns the window into a balcony door', async () => {
    answerScanCheck.mockResolvedValue({ checks: [], finish_analysis: null })
    renderSheet(scan({ checks: [WINDOW] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Balkon eshigi' }))
    await waitFor(() => expect(useRoomStore.getState().geometry.walls[1].elements[0].type).toBe('balkon'))
  })

  it('«Oboy» on the tile wall makes its old finish wallpaper, ticked', async () => {
    const fixed = { ...ANALYSIS, walls: { ...ANALYSIS.walls, '2': { kind: 'oboy' as const, color: '#E8E2D6', confidence: 0.9 } } }
    answerScanCheck.mockResolvedValue({ checks: [], finish_analysis: fixed })
    renderSheet(scan({ checks: [TILE] }))
    expect((await screen.findByTestId('scan-check')).textContent).toContain('Devor 3: kafel chiqdi')
    fireEvent.click(screen.getByRole('button', { name: 'Oboy' }))
    await waitFor(() => expect(useRoomStore.getState().designState.existingFinish?.walls['2']).toEqual({ kind: 'oboy', color: '#E8E2D6' }))
  })

  it('a failed save says so and changes nothing', async () => {
    answerScanCheck.mockRejectedValue(new Error('500'))
    renderSheet(scan({ checks: [WINDOW] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Parda' }))
    expect((await screen.findByRole('alert')).textContent).toContain('saqlab')
    expect(useRoomStore.getState().geometry.walls[1].elements).toHaveLength(1)
    expect(screen.getByTestId('scan-check')).toBeTruthy()
  })

  it('answered checks are not shown', () => {
    renderSheet(scan({ checks: [{ ...WINDOW, status: 'answered', answer: 'window' }] }))
    expect(screen.queryByTestId('scan-review-checks')).toBeNull()
  })
})

const pick = (id: string, name: string): ScanCatalogPick => ({
  furniture_id: id, name, category: 'stol', placement: 'pol', footprint_w: 1.6, footprint_d: 0.9,
  height_cm: 45, price_uzs: 1000, thumbnail_url: null,
})
const TABLE: ScanMatchItem = {
  index: 4, category: 'table', kind: 'furniture', label: 'Stol', size_m: { width: 1.571, depth: 1.177, height: 0.465 },
  confidence: 'high', default_checked: false, size_differs: false, x_mm: 465, y_mm: 301, rotation: 0,
  scale: null, wall_id: null, position_mm: null, match: null, alternatives: [pick('ovale', 'ERGO OVALE')], generic: true,
}

describe('a piece with no model of its size', () => {
  it('is offered as a plain box of the scanned size, ticked, and added as one', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [TABLE] })
    renderSheet(scan({ object_count: 1, objects: [{ category: 'table', x: 1, y: 1, width: 1.6, depth: 1.2, height: 0.5, rotation: 0, confidence: 'high' }], review_done: false }))
    await screen.findByText('Stol · 1.6×1.2 m')
    expect(screen.getByTestId('scan-thumb-box')).toBeTruthy()
    expect((screen.getByRole('checkbox', { name: 'Stol' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: "Xonaga qo'shish (1)" }))
    const st = useRoomStore.getState()
    expect(st.furniture).toEqual([])
    expect(st.designState.scanBoxes).toEqual([expect.objectContaining({ scanIndex: 4, xMm: 465, yMm: 301, widthMm: 1571, depthMm: 1177, heightMm: 465 })])
  })

  it('a model can still be picked instead, and the box picked back', async () => {
    getScanMatches.mockResolvedValue({ review_done: false, items: [TABLE] })
    renderSheet(scan({ object_count: 1, objects: [{ category: 'table', x: 1, y: 1, width: 1.6, depth: 1.2, height: 0.5, rotation: 0, confidence: 'high' }], review_done: false }))
    fireEvent.click(await screen.findByRole('button', { name: 'Katalogdan model tanlash' }))
    fireEvent.click(screen.getByRole('button', { name: 'ERGO OVALE' }))
    expect(await screen.findByText('Stol · 1.6 m')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Modelni almashtirish: ERGO OVALE' }))
    fireEvent.click(screen.getByRole('button', { name: 'Oddiy quti' }))
    expect(await screen.findByText('Stol · 1.6×1.2 m')).toBeTruthy()
  })
})

describe('ceiling and lights', () => {
  it('the ceiling row says two-level; the lights row places and takes away the scan lights', async () => {
    useRoomStore.getState().addLight({ id: 'own', xMm: 100, zMm: 100 })
    renderSheet(scan({ finish_analysis: ANALYSIS, finish_review_done: false }))
    expect((await screen.findByText(/Ikki pog'onali/)).textContent).toContain("Ikki pog'onali")
    const row = screen.getByTestId('scan-finish-lights')
    expect(row.textContent).toContain('1 ta qandil · 8 ta spot')
    const box = screen.getByRole('checkbox', { name: 'Chiroqlar' }) as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(useRoomStore.getState().lights.filter((l) => l.fromScan)).toHaveLength(9)
    fireEvent.click(box)
    expect(useRoomStore.getState().lights.map((l) => l.id)).toEqual(['own'])
  })

  it('a new analysis places the lights by itself in a room with none, never over the owner lights', () => {
    const s = scan({ finish_analysis: ANALYSIS })
    renderHook(() => useApplyFinishAnalysis(s, true))
    const lights = useRoomStore.getState().lights
    expect(lights.filter((l) => l.type === 'chandelier')).toHaveLength(1)
    expect(lights.filter((l) => l.type === 'downlight')).toHaveLength(8)
    expect(useRoomStore.getState().designState.existingFinish?.ceiling).toEqual({ kind: 'plain', color: '#F7F5F0', tiered: true })

    useRoomStore.getState().resetRoom()
    useRoomStore.setState({ geometry: GEOMETRY })
    useRoomStore.getState().addLight({ id: 'own', xMm: 100, zMm: 100 })
    renderHook(() => useApplyFinishAnalysis(s, true))
    expect(useRoomStore.getState().lights.map((l) => l.id)).toEqual(['own'])
  })
})
