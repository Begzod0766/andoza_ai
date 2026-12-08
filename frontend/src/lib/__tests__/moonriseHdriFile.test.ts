/**
 * QA #9 (2026-12-08): the 3D studio took ~20 s to come up on a phone. The single biggest download was the
 * moonrise sky — the original 5.1 MB EXR (32-bit float, PIZ, barely compressible), served without gzip. It is
 * now the same pixels as Radiance RGBE: ~1.25 MB, decoded by the RGBELoader drei reaches for on a `.hdr` path.
 *
 * These tests pin what the swap must not change: the file is the one `MOONRISE_HDRI` names, it is small, and
 * it decodes to the sky `moonriseSky.ts` and `skyLightSource.ts` were measured on — the same size, the same
 * way up (the moon's pixel where it was) and the same brightness.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { RGBELoader } from 'three-stdlib'
import { MOONRISE_HDRI } from '../hdri'
import { MOONRISE_SKY } from '../moonriseSky'

const file = path.resolve(__dirname, '../../../public', MOONRISE_HDRI.replace(/^\//, ''))

describe('the moonrise sky file', () => {
  it('is a Radiance .hdr under 1.5 MB', () => {
    expect(MOONRISE_HDRI).toMatch(/\.hdr$/)
    expect(fs.statSync(file).size).toBeLessThan(1.5 * 1024 * 1024)
  })

  it('decodes to the measured sky: 1024x512, the moon at its measured spot and brightness', () => {
    const buf = fs.readFileSync(file)
    const tex = new RGBELoader().setDataType(THREE.FloatType)
      .parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer)
    expect(tex.width).toBe(1024)
    expect(tex.height).toBe(512)
    const d = tex.data as Float32Array
    let peak = 0
    let peakAt = 0
    for (let i = 0; i < 1024 * 512; i++) {
      const l = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]
      if (l > peak) { peak = l; peakAt = i }
    }
    // RGBE keeps 8 bits of mantissa: within 1% of the EXR's 91,250.
    expect(Math.abs(peak - MOONRISE_SKY.peakRadiance) / MOONRISE_SKY.peakRadiance).toBeLessThan(0.01)
    // The moon sits 13.8 degrees above the horizon: in the top half of a top-down file (RGBELoader, flipY),
    // 13.8 / 180 * 512 = ~39 rows above the middle. Upside down, it would be ~39 rows below it.
    const row = Math.floor(peakAt / 1024)
    expect(row).toBeGreaterThan(256 - 39 - 3)
    expect(row).toBeLessThan(256 - 39 + 3)
  })
})
