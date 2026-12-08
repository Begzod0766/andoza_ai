/**
 * QA #9 (2026-12-08): the sky file only started downloading once the 3D canvas had mounted — after the
 * ThreeDPage chunk had arrived, been parsed and rendered. `preloadStudioSky` starts it as the chunk is
 * requested (router.tsx), into the very cache entry drei's <Environment files={MOONRISE_HDRI}> reads.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const preload = vi.hoisted(() => vi.fn())
vi.mock('@react-three/drei', () => ({ useEnvironment: { preload } }))

import { preloadStudioSky } from '../preloadStudioSky'
import { MOONRISE_HDRI } from '../hdri'

describe('preloadStudioSky', () => {
  beforeEach(() => { preload.mockReset() })

  it('preloads the studio sky under the key <Environment files> uses', () => {
    preloadStudioSky()
    expect(preload).toHaveBeenCalledWith({ files: MOONRISE_HDRI })
  })

  it('never throws: the page still opens if the preload cannot start', () => {
    preload.mockImplementation(() => { throw new Error('boom') })
    let thrown: unknown = null
    try { preloadStudioSky() } catch (e) { thrown = e }
    expect(thrown).toBeNull()
    expect(preload).toHaveBeenCalledTimes(1)
  })
})
