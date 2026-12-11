/**
 * «Devor, pol va ship» in the scan sheet (spec 2026-12-10): the room's old finish as the vision model read
 * it, ticked rows written to designState.existingFinish; without an analysis, the 3–6 photo step.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useRoomStore } from '@/store/roomStore'
import { ApiError } from '@/lib/api/client'
import type { FinishAnalysis, RoomScan } from '@/lib/api/rooms'
import { ScanFinishSection, useApplyFinishAnalysis, usePendingFinishPoll } from './ScanFinishSection'

const uploadFinishPhotos = vi.fn()

vi.mock('@/lib/api/rooms', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/rooms')>()),
  uploadFinishPhotos: (...a: unknown[]) => uploadFinishPhotos(...a),
}))
vi.mock('@/lib/downscaleImage', () => ({
  downscaleToJpeg: (f: File) => Promise.resolve(new Blob([f.name], { type: 'image/jpeg' })),
}))

const ANALYSIS: FinishAnalysis = {
  source: 'photos', analyzed_at: '2026-12-10T10:00:00Z',
  walls: {
    ALL: { kind: 'oboy', color: '#E8DCC8', accent_color: '#D0C0A0', confidence: 0.9 },
    B: { kind: 'tile', color: '#FFFFFF', tile_height_mm: 1500, confidence: 0.3 },
  },
  floor: { type: 'laminate', color: '#A07850', confidence: 0.8 },
}

const scan = (over: Partial<RoomScan> = {}): RoomScan => ({
  source: 'lidar', roomplan_version: '1', scanned_at: '2026-12-09', usdz_path: 'x', glb_path: null,
  object_count: 0, objects: [], ...over,
})

let qc: QueryClient
const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
const renderSection = (s: RoomScan) => render(<ScanFinishSection roomId="r1" scan={s} />, { wrapper: wrap })
const ef = () => useRoomStore.getState().designState.existingFinish
const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' })

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  uploadFinishPhotos.mockReset()
})
afterEach(() => { vi.useRealTimers() })

describe('ScanFinishSection with an analysis', () => {
  it('lists walls and floor; low confidence unticked', () => {
    act(() => useRoomStore.getState().setExistingFinish({
      analyzedAt: ANALYSIS.analyzed_at,
      walls: { ALL: { kind: 'oboy', color: '#E8DCC8', accentColor: '#D0C0A0' } },
      floor: { type: 'laminate', color: '#A07850' },
    }))
    renderSection(scan({ finish_analysis: ANALYSIS }))
    expect(screen.getByRole('heading', { name: 'Devor, pol va ship' })).toBeTruthy()
    const all = screen.getByRole('checkbox', { name: 'Hamma devorlar' }) as HTMLInputElement
    const b = screen.getByRole('checkbox', { name: 'Devor B' }) as HTMLInputElement
    const floor = screen.getByRole('checkbox', { name: 'Pol' }) as HTMLInputElement
    expect(all.checked).toBe(true)
    expect(b.checked).toBe(false)
    expect(floor.checked).toBe(true)
    expect(within(all.closest('li')!).getByText('Oboy')).toBeTruthy()
    expect(within(b.closest('li')!).getByText('Kafel 1.5 m gacha')).toBeTruthy()
    expect(within(floor.closest('li')!).getByText('Laminat')).toBeTruthy()
  })

  it('unticking removes it from existingFinish; ticking adds it back', () => {
    act(() => useRoomStore.getState().setExistingFinish({
      analyzedAt: ANALYSIS.analyzed_at,
      walls: { ALL: { kind: 'paint', color: '#123456' } }, // a «Boshqacha» edit
      floor: { type: 'laminate', color: '#A07850' },
    }))
    renderSection(scan({ finish_analysis: ANALYSIS }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pol' }))
    expect(ef()).toEqual({ analyzedAt: ANALYSIS.analyzed_at, walls: { ALL: { kind: 'paint', color: '#123456' } } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Devor B' }))
    expect(ef()!.walls.B).toEqual({ kind: 'tile', color: '#FFFFFF', tileHeightMm: 1500 })
    expect(ef()!.walls.ALL).toEqual({ kind: 'paint', color: '#123456' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hamma devorlar' }))
    expect(ef()).toEqual({ analyzedAt: ANALYSIS.analyzed_at, walls: { B: { kind: 'tile', color: '#FFFFFF', tileHeightMm: 1500 } } })
  })

  it('the whole row label is the tap target (44 px)', () => {
    renderSection(scan({ finish_analysis: ANALYSIS }))
    const b = screen.getByRole('checkbox', { name: 'Devor B' }) as HTMLInputElement
    const label = b.closest('label')!
    expect(label.className).toContain('min-h-11')
    fireEvent.click(within(label).getByText('Kafel 1.5 m gacha'))
    expect(b.checked).toBe(true)
    expect(ef()!.walls.B).toEqual({ kind: 'tile', color: '#FFFFFF', tileHeightMm: 1500 })
  })

  it('Boshqacha opens the inline editor for the row', () => {
    act(() => useRoomStore.getState().setExistingFinish({
      analyzedAt: ANALYSIS.analyzed_at, walls: { ALL: { kind: 'oboy', color: '#E8DCC8' } },
    }))
    renderSection(scan({ finish_analysis: ANALYSIS }))
    const row = screen.getByRole('checkbox', { name: 'Hamma devorlar' }).closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Boshqacha' }))
    fireEvent.click(within(row).getByRole('button', { name: "Bo'yoq" }))
    expect(ef()!.walls.ALL).toEqual({ kind: 'paint', color: '#E8DCC8' })
  })

  it('Boshqacha edits the wall pattern: type, accent kind, width, spacing, direction', () => {
    act(() => useRoomStore.getState().setExistingFinish({
      analyzedAt: ANALYSIS.analyzed_at, walls: { ALL: { kind: 'paint', color: '#C9C9C6' } },
    }))
    renderSection(scan({ finish_analysis: ANALYSIS }))
    const row = screen.getByRole('checkbox', { name: 'Hamma devorlar' }).closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Boshqacha' }))
    expect(within(row).getByRole('button', { name: "Yo'q" }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(row).getByRole('button', { name: 'Chiziqlar' }))
    expect(ef()!.walls.ALL.pattern).toMatchObject({ type: 'stripes', accentKind: 'wood', accentWidthM: 0.5, spacingM: 1.5 })
    fireEvent.change(within(row).getByLabelText('Chiziq eni, m'), { target: { value: '0.6' } })
    fireEvent.change(within(row).getByLabelText("Oraliq, m"), { target: { value: '2' } })
    fireEvent.click(within(row).getByRole('button', { name: 'Yotiq' }))
    fireEvent.click(within(row).getByRole('button', { name: 'Tosh' }))
    expect(ef()!.walls.ALL.pattern).toMatchObject({ accentWidthM: 0.6, spacingM: 2, orientation: 'horizontal', accentKind: 'stone' })
    expect(within(row).getByText("Bo'yoq · Chiziqlar")).toBeTruthy()
    fireEvent.click(within(row).getByRole('button', { name: "Yo'q" }))
    expect(ef()!.walls.ALL.pattern).toBeUndefined()
  })

  it('switching a patterned wall to tile drops the pattern', () => {
    act(() => useRoomStore.getState().setExistingFinish({
      analyzedAt: ANALYSIS.analyzed_at,
      walls: { ALL: { kind: 'paint', color: '#C9C9C6', pattern: { type: 'panels', accentColor: '#111111', accentKind: 'other', spacingM: 1.2, orientation: 'vertical' } } },
    }))
    renderSection(scan({ finish_analysis: ANALYSIS }))
    const row = screen.getByRole('checkbox', { name: 'Hamma devorlar' }).closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Boshqacha' }))
    fireEvent.click(within(row).getByRole('button', { name: 'Kafel' }))
    expect(ef()!.walls.ALL).toEqual({ kind: 'tile', color: '#C9C9C6' })
    expect(within(row).queryByRole('button', { name: 'Chiziqlar' })).toBeNull()
  })

  it('a scan with ceiling frames lists the ceiling and carpet; ticking, unticking and the editor', () => {
    const scanned: FinishAnalysis = {
      source: 'scan_frames', analyzed_at: '2026-12-11T10:00:00Z', walls: {},
      floor: { type: 'carpet', color: '#9A9A98', confidence: 0.8 },
      ceiling: { kind: 'grid', color: '#1C1C1C', confidence: 0.7 },
    }
    act(() => useRoomStore.getState().setExistingFinish({ analyzedAt: scanned.analyzed_at, walls: {} }))
    renderSection(scan({ finish_analysis: scanned }))
    const floor = screen.getByRole('checkbox', { name: 'Pol' }) as HTMLInputElement
    expect(within(floor.closest('li')!).getByText('Gilam')).toBeTruthy()
    const ceiling = screen.getByRole('checkbox', { name: 'Ship' }) as HTMLInputElement
    expect(ceiling.checked).toBe(false)
    expect(within(ceiling.closest('li')!).getByText('Panjarali (Armstrong)')).toBeTruthy()
    fireEvent.click(ceiling)
    expect(ef()!.ceiling).toEqual({ kind: 'grid', color: '#1C1C1C' })
    const row = ceiling.closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Boshqacha' }))
    fireEvent.click(within(row).getByRole('button', { name: 'Natyajnoy' }))
    expect(ef()!.ceiling).toEqual({ kind: 'stretch', color: '#1C1C1C' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ship' }))
    expect(ef()!.ceiling).toBeUndefined()
  })

  it('an analysis without a ceiling shows no ceiling row', () => {
    renderSection(scan({ finish_analysis: ANALYSIS }))
    expect(screen.queryByRole('checkbox', { name: 'Ship' })).toBeNull()
  })

  it('auto-apply writes confident items once per analyzed_at', () => {
    const { rerender } = renderHook(({ s, ready }) => useApplyFinishAnalysis(s, ready), {
      initialProps: { s: scan({ finish_analysis: ANALYSIS }) as RoomScan | null, ready: false },
    })
    expect(ef()).toBeUndefined() // not before the room is loaded
    rerender({ s: scan({ finish_analysis: ANALYSIS }), ready: true })
    expect(ef()).toEqual({
      analyzedAt: ANALYSIS.analyzed_at,
      walls: { ALL: { kind: 'oboy', color: '#E8DCC8', accentColor: '#D0C0A0' } },
      floor: { type: 'laminate', color: '#A07850' },
    })
    // the user unticks the floor: the same analysis is not applied again
    act(() => useRoomStore.getState().setExistingFinish({ ...ef()!, floor: undefined }))
    rerender({ s: scan({ finish_analysis: { ...ANALYSIS } }), ready: true })
    expect(ef()!.floor).toBeUndefined()
    // a new analysis is
    rerender({ s: scan({ finish_analysis: { ...ANALYSIS, analyzed_at: '2026-12-11T09:00:00Z' } }), ready: true })
    expect(ef()!.analyzedAt).toBe('2026-12-11T09:00:00Z')
    expect(ef()!.floor).toEqual({ type: 'laminate', color: '#A07850' })
  })
})

describe('ScanFinishSection redo', () => {
  it('with an analysis, «Qayta tahlil qilish» opens the photo step (44 px) and a success closes it', async () => {
    uploadFinishPhotos.mockResolvedValue({ finish_analysis: ANALYSIS, finish_review_done: false })
    const { container } = renderSection(scan({ finish_analysis: ANALYSIS }))
    expect(container.querySelector('input[type="file"]')).toBeNull()
    const redo = screen.getByRole('button', { name: 'Qayta tahlil qilish' })
    expect(redo.className).toMatch(/h-11|min-h-\[44px\]/)
    fireEvent.click(redo)
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file('1.jpg'), file('2.jpg'), file('3.jpg')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Tahlil qilish' }))
    await waitFor(() => expect(uploadFinishPhotos).toHaveBeenCalled())
    await waitFor(() => expect(container.querySelector('input[type="file"]')).toBeNull())
    expect(screen.getByRole('button', { name: 'Qayta tahlil qilish' })).toBeTruthy()
  })
})

describe('ScanFinishSection without an analysis', () => {
  it('without analysis offers the photo step; input has accept image/* multiple and no capture', () => {
    const { container } = renderSection(scan())
    expect(screen.getByText("Xonani haqiqiy ko'rinishga keltirish — 3–6 ta rasm qo'shing")).toBeTruthy()
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    expect(input.getAttribute('accept')).toBe('image/*')
    expect(input.multiple).toBe(true)
    expect(input.hasAttribute('capture')).toBe(false)
    const pick = screen.getByText("Rasm qo'shish").closest('label')!
    expect(pick.className).toContain('h-11')
  })

  it('photos accumulate one at a time; analyze enabled at 3, disabled at 7', () => {
    const { container } = renderSection(scan())
    const input = () => container.querySelector('input[type="file"]') as HTMLInputElement
    const analyze = () => screen.getByRole('button', { name: 'Tahlil qilish' }) as HTMLButtonElement
    expect(analyze().disabled).toBe(true)
    fireEvent.change(input(), { target: { files: [file('1.jpg')] } })
    fireEvent.change(input(), { target: { files: [file('2.jpg')] } })
    expect(screen.getByText('2 / 6 ta rasm')).toBeTruthy()
    expect(analyze().disabled).toBe(true)
    fireEvent.change(input(), { target: { files: [file('3.jpg')] } })
    expect(analyze().disabled).toBe(false)
    fireEvent.change(input(), { target: { files: [file('4.jpg'), file('5.jpg'), file('6.jpg'), file('7.jpg')] } })
    expect(screen.getByText('7 / 6 ta rasm')).toBeTruthy()
    expect(analyze().disabled).toBe(true)
    fireEvent.click(screen.getAllByRole('button', { name: 'Rasmni olib tashlash' })[0])
    expect(screen.getByText('6 / 6 ta rasm')).toBeTruthy()
    expect(analyze().disabled).toBe(false)
  })

  it('shows Tahlil qilinmoqda while uploading and the failure text on 502', async () => {
    let fail!: (e: unknown) => void
    uploadFinishPhotos.mockReturnValue(new Promise((_, rej) => { fail = rej }))
    const { container } = renderSection(scan())
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [file('1.jpg'), file('2.jpg'), file('3.jpg')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Tahlil qilish' }))
    await screen.findByText('Tahlil qilinmoqda…')
    await waitFor(() => expect(uploadFinishPhotos).toHaveBeenCalledWith('r1', [expect.any(Blob), expect.any(Blob), expect.any(Blob)]))
    await act(async () => fail(new ApiError('{"detail":"Model error"}', 502)))
    await screen.findByText("Tahlil qilib bo'lmadi, keyinroq urinib ko'ring")
    expect(screen.getByRole('button', { name: 'Tahlil qilish' })).toBeTruthy()
  })

  it("a 429 shows the server's message", async () => {
    uploadFinishPhotos.mockRejectedValue(new ApiError('{"detail":"Bugungi limit tugadi"}', 429))
    const { container } = renderSection(scan())
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file('1.jpg'), file('2.jpg'), file('3.jpg')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Tahlil qilish' }))
    await screen.findByText('Bugungi limit tugadi')
  })

  it('success invalidates the room query', async () => {
    uploadFinishPhotos.mockResolvedValue({ finish_analysis: ANALYSIS, finish_review_done: false })
    const inv = vi.spyOn(qc, 'invalidateQueries')
    const { container } = renderSection(scan())
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file('1.jpg'), file('2.jpg'), file('3.jpg')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Tahlil qilish' }))
    await waitFor(() => expect(inv).toHaveBeenCalledWith({ queryKey: ['room', 'r1'] }))
  })

  it('a fresh pending analysis shows Tahlil qilinmoqda and polls the room every 4 s', () => {
    vi.useFakeTimers()
    const at = new Date(Date.now() - 60_000).toISOString()
    const s = scan({ finish_status: 'pending', finish_status_at: at })
    renderSection(s)
    expect(screen.getByText('Tahlil qilinmoqda…')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Tahlil qilish' })).toBeNull()

    const inv = vi.spyOn(qc, 'invalidateQueries')
    renderHook(() => usePendingFinishPoll('r1', s), { wrapper: wrap })
    act(() => { vi.advanceTimersByTime(4000) })
    expect(inv).toHaveBeenCalledWith({ queryKey: ['room', 'r1'] })
    const n = inv.mock.calls.length
    act(() => { vi.advanceTimersByTime(3 * 60_000) })
    const after = inv.mock.calls.length
    act(() => { vi.advanceTimersByTime(20_000) })
    expect(inv.mock.calls.length).toBe(after) // stopped once 3 min old
    expect(after).toBeGreaterThan(n)
  })

  it('an old pending status offers the photo step again', () => {
    renderSection(scan({ finish_status: 'pending', finish_status_at: new Date(Date.now() - 10 * 60_000).toISOString() }))
    expect(screen.getByRole('button', { name: 'Tahlil qilish' })).toBeTruthy()
  })
})
