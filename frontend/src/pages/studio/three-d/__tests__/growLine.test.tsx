/**
 * The growing pipe's lines must be drawable (iOS QA #409, 2026-11-29): drei's <Line> spreads its other
 * props onto the LineMaterial as well as the Line2, so a `visible={false}` on it hid the material for
 * good. GrowLine only turns the Line2 itself on and off, so the material stayed hidden, nothing was ever
 * drawn while the pipe grew, and the whole pipe appeared in one frame when the static line came back.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, render } from '@testing-library/react'

const lineProps: Array<Record<string, unknown>> = []
vi.mock('@react-three/drei', () => ({
  Line: (props: Record<string, unknown>) => { lineProps.push(props); return null },
}))
vi.mock('@react-three/fiber', () => ({ useFrame: () => {}, useThree: () => ({}) }))

import { GrowLine } from '../PlumbingPoints3D'

afterEach(() => { cleanup(); lineProps.length = 0 })

describe('GrowLine', () => {
  it('hands drei <Line> no `visible` prop, so its material is never hidden', () => {
    const run: Array<[number, number, number]> = [[0, 0.2, 0], [1, 0.2, 0], [1, 1, 0]]
    // Rendered outside a Canvas: the head mesh is an unknown DOM tag here, which is fine for this check.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<GrowLine runs={[run, run]} colour="#3B82F6" width={3} getT={() => 0.5} />)
    const calls = lineProps.filter(Boolean) // jsdom may call the mock once more without props
    expect(calls.length).toBeGreaterThanOrEqual(2) // one per run
    for (const p of calls) expect(p).not.toHaveProperty('visible')
  })
})
