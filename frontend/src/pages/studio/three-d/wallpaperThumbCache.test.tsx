/**
 * Picking a wallpaper must not download it a second time.
 *
 * The swatch the user taps is already showing the image, but it used to be an
 * ordinary <img src={url}> while the wall's texture loader asks for
 * `url?for=tex` in CORS mode (see textureFetchUrl). Two URLs, two cache
 * entries: every pick went back to the server for the full-size original and
 * the wall stayed bare for that whole round trip (~0.85–1.5 s on prod per
 * picture, more on a phone; GPU upload is ~10 ms of it).
 *
 * The swatch now asks for exactly what the loader asks for — same URL, same
 * CORS mode — so the tap is served from the cache the thumbnail filled.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { isValidElement, type ReactElement } from 'react'
import * as THREE from 'three'
import { buildRadialItems } from './radialMenuItems'
import type { RadialState } from './useSurfaceRadialMenu'
import { requestSharedTexture, textureThumbProps } from '@/lib/sharedWallTexture'

const PAPER = { id: 7, name: 'Gul', url: 'https://andozaai.uz/media/wallpapers/gul.jpg' }

/** What the wall's texture loader actually requests for `url`. */
function loaderRequestFor(url: string): { src: string; crossOrigin: string } {
  const seen: { src: string; crossOrigin: string }[] = []
  const spy = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(function (this: THREE.TextureLoader, src: string) {
    seen.push({ src, crossOrigin: this.crossOrigin })
    return new THREE.Texture()
  })
  requestSharedTexture(url, () => {}, () => {})
  spy.mockRestore()
  return seen[0]
}

function ringSwatch(): HTMLImageElement {
  const noop = () => {}
  // The wiring ThreeDPage passes, as wallRingApplies.test does — only what the ring reads.
  const deps = {
    setSelectedWall: noop, setActivePhase: noop, setShowPanel: noop, createOpening: noop,
    setShowAddSheet: noop, placeElectrical: noop, placeLight: noop, setCornice: noop,
    setCeilingDesign: noop, setSkirting: noop, wallpapers: [PAPER], applyWallpaper: noop,
    applyWallColor: noop, applyWallTile: noop, createWindowStyled: noop, setFloorPattern: noop,
  }
  const state = { surface: 'wall', wallId: 'A', point: { x: 0, y: 1.2, z: -1.5 } } as NonNullable<RadialState>
  const oboy = buildRadialItems(state, deps as never).find((i) => i.key === 'oboy')!
  const fill = oboy.children!.find((c) => c.key === `wp:${PAPER.id}`)!.fill
  expect(isValidElement(fill)).toBe(true)
  const { container } = render(fill as ReactElement)
  return container.querySelector('img')!
}

describe('a wallpaper swatch fills the cache the wall texture reads from', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('textureThumbProps asks for exactly what the texture loader asks for', () => {
    const req = loaderRequestFor(PAPER.url + '?a')
    const props = textureThumbProps(PAPER.url + '?a')
    expect(props.src).toBe(req.src)
    expect(props.crossOrigin).toBe(req.crossOrigin)
  })

  it('the Oboy ring swatch requests the texture URL in CORS mode', () => {
    const req = loaderRequestFor(PAPER.url)
    const img = ringSwatch()
    expect(img.getAttribute('src')).toBe(req.src)
    expect(img.getAttribute('crossorigin')).toBe(req.crossOrigin)
  })
})
