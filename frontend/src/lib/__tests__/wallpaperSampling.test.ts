import { describe, expect, it } from 'vitest'
import { ShaderChunk } from 'three'
import {
  WALLPAPER_MIP_BIAS, wallpaperAnisotropy, wallpaperOnBeforeCompile, wallpaperProgramKey, withMipBias,
} from '@/lib/wallpaperSampling'

describe('photo wallpaper sampling (spec 2026-12-19-anjan-wallpaper-render, part 2)', () => {
  it('takes the GPU maximum anisotropy, capped at 16, never below 1', () => {
    expect(wallpaperAnisotropy(16)).toBe(16)
    expect(wallpaperAnisotropy(32)).toBe(16)
    expect(wallpaperAnisotropy(4)).toBe(4)
    expect(wallpaperAnisotropy(0)).toBe(1)
  })

  it('biases the diffuse map lookup of three 0.165 and only that one', () => {
    const fragment = `#include <common>\n#include <map_fragment>\n#include <emissivemap_fragment>`
    const out = withMipBias(fragment, -0.5)
    expect(out).not.toContain('#include <map_fragment>')
    expect(out).toContain('texture2D( map, vMapUv, -0.50 )')
    expect(out).toContain('#include <emissivemap_fragment>')
    // The chunk we replace still looks the way the replacement assumes.
    expect(ShaderChunk.map_fragment).toContain('vec4 sampledDiffuseColor = texture2D( map, vMapUv );')
    expect(ShaderChunk.map_fragment).toContain('diffuseColor *= sampledDiffuseColor;')
  })

  it('a sharper, not a different, picture: the bias is a small negative one', () => {
    expect(WALLPAPER_MIP_BIAS).toBeLessThan(0)
    expect(WALLPAPER_MIP_BIAS).toBeGreaterThanOrEqual(-0.75)
  })

  it('the material hooks: a biased program under its own cache key', () => {
    expect(wallpaperProgramKey()).toContain('wallpaper-mip-bias')
    const shader = { fragmentShader: '#include <map_fragment>' }
    wallpaperOnBeforeCompile(shader)
    expect(shader.fragmentShader).toContain('vMapUv, -0.50')
  })
})
