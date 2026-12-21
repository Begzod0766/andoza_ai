import { describe, it, expect } from 'vitest'
import { sharedRoomSun, SHARED_ROOM_HOUR } from './sharedRoomSun'
import { sunPosition, siteOf } from '@/lib/sunPosition'
import { SUN_INTENSITY } from '@/pages/studio/three-d/SceneEnvironment'
import { ROOM_DAYLIGHT_LAMP_GAIN } from '@/lib/roomLightRig'
import { createUiSlice } from '@/store/slices/uiSlice'
import { DEFAULT_DESIGN_STATE, persistableDesignState } from '@/store/roomStore'
import { LampGainContext } from '@/pages/studio/three-d/lampGain'

// Review 2026-12-21, 09-e: does the shared room light the room as the Studio does?
describe('the shared room\'s light against the Studio\'s', () => {
  const ds = { location: null, facing: 0 }

  it('the sun has the Studio\'s strength on every device (it was 1.3 on a desktop)', () => {
    const sun = sharedRoomSun(ds, 172)
    const studio = sunPosition({ hour: SHARED_ROOM_HOUR, dayOfYear: 172, ...siteOf(null), facing: 0, peakIntensity: SUN_INTENSITY })
    expect(sun.intensity).toBeCloseTo(studio.intensity, 6)
    const old = sunPosition({ hour: 13, dayOfYear: 172, ...siteOf(null), facing: 0, peakIntensity: 1.3 })
    expect(sun.intensity).toBeLessThan(old.intensity)
  })

  it('follows the room\'s saved site and facing', () => {
    const north = sharedRoomSun({ location: null, facing: 0 }, 172)
    const east = sharedRoomSun({ location: null, facing: 90 }, 172)
    expect(east.direction).not.toEqual(north.direction)
  })

  it('there is no saved time or lamp state to follow: the clock is not saved with the room', () => {
    const ui = createUiSlice(() => {}, () => ({}) as never, {} as never)
    expect(typeof ui.sunHour).toBe('number')
    const saved = persistableDesignState(DEFAULT_DESIGN_STATE) as unknown as Record<string, unknown>
    for (const key of ['sunHour', 'lightsOn', 'sceneLightOn', 'lampGain']) expect(saved).not.toHaveProperty(key)
  })

  it('the lamps get the daylight gain once — the context default the Studio also provides with the scene light on', () => {
    // The shared page provides no LampGainContext, so its lamps read the default.
    expect((LampGainContext as unknown as { _currentValue: number })._currentValue).toBe(ROOM_DAYLIGHT_LAMP_GAIN)
    expect(ROOM_DAYLIGHT_LAMP_GAIN).toBeCloseTo(0.33, 2)
  })
})
