import { expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { requestPaper, silverBase, silverFinish, silverRepeat } from '../silverWallpaper'

const photo = '/media/wallpapers/05660df2-7bd4-47c7-bd36-70e51147dfc1.jpg'
const url = photo + '?v=2'

it('only calibrates the reviewed asset revision, including absolute Studio URLs', () => {
  expect(silverBase(url)).toBe(url.replace('wallpapers/', 'wallpapers/pre-tone/'))
  expect(silverBase('https://andozaai.uz' + url)).toBe('https://andozaai.uz' + silverBase(url))
  for (const other of [photo, photo + '?v=3', '/media/wallpapers/another.jpg?v=2', '/other?file=' + url])
    expect(silverBase(other)).toBeNull()
})

it('preserves explicit repeat and custom scale', () => {
  expect(silverRepeat(100 / 30, 1)).toBeCloseTo(100 / 60)
  expect(silverRepeat(100 / 30, 1.4)).toBe(100 / 30)
  expect(silverRepeat(100 / 53, 1)).toBe(100 / 53)
})

it('retains the paper mip bias and only gives the light flecks a metallic component', () => {
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader }
  silverFinish.onBeforeCompile(shader)
  expect(shader.fragmentShader).toContain('vMapUv, -0.50')
  expect(shader.fragmentShader).toContain('metalnessFactor = 0.24 * fleck')
})

it('falls back on every mounted wall when the shared pre-tone file is missing', () => {
  const spy = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture())
  try {
    const removed = vi.fn(), a = vi.fn(), b = vi.fn(), fail = vi.fn()
    const unsubscribe = requestPaper(url, silverBase(url), removed, fail)
    requestPaper(url, silverBase(url), a, fail)
    requestPaper(url, silverBase(url), b, fail)
    unsubscribe()
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mock.calls[0][3]?.(new Error('404'))
    expect(spy.mock.calls[1][0]).toBe(url + '&for=tex')
    const tex = new THREE.Texture()
    tex.image = { width: 300, height: 400 }
    spy.mock.calls[1][1]?.(tex)
    for (const callback of [a, b]) expect(callback).toHaveBeenCalledWith({ tex, aspect: 0.75 }, false)
    expect(removed).not.toHaveBeenCalled()
    expect(fail).not.toHaveBeenCalled()
  } finally { spy.mockRestore() }
})
