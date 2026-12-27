import { afterEach, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { CanvasTexture, SRGBColorSpace, TextureLoader, Texture } from 'three'
import { WoodFloor } from '../FloorCeiling'

vi.mock('@react-three/fiber', () => {
  const invalidate = vi.fn()
  return { useThree: () => ({ invalidate }), useFrame: vi.fn() }
})

afterEach(() => vi.restoreAllMocks())

it('reserves the canvas for generated finishes and samples CSS colours in sRGB', () => {
  // React DOM doesn't recognise Three tags.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const ctx = { fillRect: vi.fn(), strokeRect: vi.fn() }
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  const dispose = vi.spyOn(CanvasTexture.prototype, 'dispose')
  const props = { width: 3, depth: 4.2, floorType: 'tile' }
  const view = render(<WoodFloor {...props} floorConfigured={false} />)
  expect(canvas).not.toHaveBeenCalled()
  view.rerender(<WoodFloor {...props} />)
  expect(ctx.strokeRect).toHaveBeenCalledTimes(1)
  view.unmount()
  const tex = dispose.mock.instances[0] as unknown as CanvasTexture
  expect(tex.colorSpace).toBe(SRGBColorSpace)
  expect(tex.repeat.x).toBeCloseTo(5)
  expect(tex.repeat.y).toBeCloseTo(7)
})

it('reuses an uploaded floor image through UV edits and releases it when replaced', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
  const texture = new Texture()
  const dispose = vi.spyOn(texture, 'dispose')
  const loader = vi.spyOn(TextureLoader.prototype, 'load').mockReturnValue(texture)
  const props = { width: 3, depth: 4, floorType: 'tile', floorTexture: '/floor.png' }
  const view = render(<WoodFloor {...props} />)
  act(() => { loader.mock.calls[0][1]?.(texture) })
  const version = texture.version
  view.rerender(<WoodFloor {...props} floorTextureSettings={{ repeatX: 2, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0.5 }} />)
  expect(texture.repeat.toArray()).toEqual([6, 4])
  expect(texture.rotation).toBe(0.5)
  expect(texture.version).toBe(version)
  expect(loader).toHaveBeenCalledTimes(1)
  expect(canvas).not.toHaveBeenCalled()
  view.rerender(<WoodFloor {...props} floorConfigured={false} floorTexture={null} />)
  expect(dispose).toHaveBeenCalledTimes(1)
})
