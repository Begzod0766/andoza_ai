import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as T from 'three'
import { useProgress } from '@react-three/drei'
import '@/i18n'
import { useStudioDisplay } from '@/lib/studioDisplay'
import { renderLocalStill } from '@/lib/localStill'
import { StudioRenderPanel, type LiveView } from '../StudioRenderPanel'

vi.mock('@/lib/localStill', () => ({ renderLocalStill: vi.fn() }))

const capture = vi.mocked(renderLocalStill)
const read = { current: (() => ({
  scene: new T.Scene(), camera: new T.PerspectiveCamera(), invalidate: vi.fn(),
  gl: { domElement: { width: 360, height: 780 }, getContext: () => ({ isContextLost: () => false }) },
})) as unknown as LiveView }
const id = (s: string) => screen.getByTestId(s)
const click = (s: string) => fireEvent.click(id(s))
const props = { read, tier: 'standard', ready: true, panorama: false } as const

beforeEach(() => {
  capture.mockReset()
  useStudioDisplay.setState({ mode: 'auto', open: true })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:preview')
    static revokeObjectURL = vi.fn()
  })
  const modal = document.createElement('dialog')
  for (const method of ['showModal', 'close'] as const) {
    if (!modal[method]) Object.defineProperty(HTMLDialogElement.prototype, method, { configurable: true, value: () => {} })
    vi.spyOn(HTMLDialogElement.prototype, method).mockImplementation(function (this: HTMLDialogElement) {
      this.open = method === 'showModal'
    })
  }
})
afterEach(() => {
  cleanup()
  useProgress.setState({ active: false })
  useStudioDisplay.setState({ mode: 'auto', open: false })
  localStorage.removeItem('andoza.studio.quality.v1')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Studio on-device render', () => {
  it('blocks rendering while a GLB is loading, before first frame and in panorama', () => {
    useProgress.setState({ active: true })
    const panel = render(<StudioRenderPanel {...props} />)
    expect(id('still-start')).toBeDisabled()
    act(() => useProgress.setState({ active: false }))
    expect(id('still-start')).toBeEnabled()
    panel.rerender(<StudioRenderPanel {...props} ready={false} />)
    expect(id('still-start')).toBeDisabled()
    panel.rerender(<StudioRenderPanel {...props} panorama />)
    expect(screen.queryByTestId('still-start')).toBeNull()
    expect(capture).not.toHaveBeenCalled()
  })

  it('remembers quality on this device and releases the download URL', async () => {
    capture.mockResolvedValue(new Blob(['image']))
    render(<StudioRenderPanel {...props} />)
    click('quality-ultra')
    expect(localStorage.getItem('andoza.studio.quality.v1')).toBe('ultra')
    click('samples-balanced')
    click('still-start')
    const image = await screen.findByTestId('still-result')
    expect(image).toHaveAttribute('src', 'blob:preview')
    expect(screen.getByRole('link')).toHaveAttribute('download', 'andoza-studio.png')
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ samples: 16, height: 960 }))
    act(() => useStudioDisplay.getState().show(false))
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('cancels work and ignores late completion', async () => {
    let complete!: (blob: Blob) => void
    capture.mockImplementation(({ onProgress }) => {
      onProgress?.(0.4)
      return new Promise(resolve => { complete = resolve })
    })
    render(<StudioRenderPanel {...props} />)
    click('still-start')
    await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('value', '40'))
    click('still-cancel')
    expect(capture.mock.calls[0][0].signal?.aborted).toBe(true)
    await act(async () => complete(new Blob()))
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(id('still-start')).toBeEnabled()
  })

  it('returns to usable controls on a GPU failure', async () => {
    capture.mockRejectedValue(new Error('no float targets'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(<StudioRenderPanel {...props} />)
    click('still-start')
    await screen.findByRole('alert')
    expect(id('still-start')).toBeEnabled()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })
})
