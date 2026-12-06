import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { showsEditingCorners } from '../cameraViewChrome'

describe('the corner controls while a camera is chosen (QA 2026-11-05 #1)', () => {
  it('shows the editing corners only while no camera is chosen', () => {
    expect(showsEditingCorners({ panorama: false, cameraStation: null })).toBe(true)
    expect(showsEditingCorners({ panorama: true, cameraStation: null })).toBe(false)
    expect(showsEditingCorners({ panorama: false, cameraStation: 1 })).toBe(false)
    expect(showsEditingCorners({ panorama: false, cameraStation: 4 })).toBe(false)
  })
})
