import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'

const seen = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }))
vi.mock('@/components/studio/SafeEnvironment', () => ({
  SafeEnvironment: (p: Record<string, unknown>) => { seen.props = p; return null },
}))
vi.mock('@react-three/postprocessing', () => ({ EffectComposer: () => null, N8AO: () => null, SMAA: () => null }))

import { MoonriseSky, MOON_TURN_Y } from '../SceneEnvironment'
import { MOONRISE_ENVIRONMENT_INTENSITY } from '@/lib/moonriseSky'

describe('MoonriseSky', () => {
  it('preserves the half turn of the reflection map', () => {
    render(<MoonriseSky />)
    expect(MOON_TURN_Y).toBeCloseTo(Math.PI)
    expect(seen.props?.environmentRotation).toEqual([0, MOON_TURN_Y, 0])
  })

  it('retains the calibrated light without drawing stars over the backdrop', () => {
    render(<MoonriseSky />)
    expect(seen.props?.background).toBe(false)
    expect(seen.props?.intensity).toBe(MOONRISE_ENVIRONMENT_INTENSITY)
  })
})
