import { expect, it } from 'vitest'
import { fixturePose } from '@/components/studio/LightFixtures'
import { lightType } from '../lightCatalog'
import { visibleLights } from '../visibleLights'

const led = { id: 'a', type: 'led_linear', xMm: 2000, zMm: 1500 }
const flat = { design: 'flat', settings: { strip: true } } as const

it('anchors the LED below the panel and keeps the open border centre on the slab', () => {
  const t = lightType(led.type)
  const slab = fixturePose(led, t, 4, 3, 2.7)
  expect(fixturePose(led, t, 4, 3, 2.7, flat).y).toBeCloseTo(slab.y - .13)
  expect(fixturePose(led, t, 4, 3, 2.7, {design:'border'}).y).toBe(slab.y)
  expect(fixturePose(led, lightType('floor_lamp'), 4, 3, 2.7, flat).y).toBe(0)
})

it('budgets identical LEDs once without changing saved lights or merging distinct poses', () => {
  const saved = [led, {...led, id:'b'}, {...led, id:'c', rotation:1}, {...led, id:'d', xMm:900}]
  expect(visibleLights(saved).map(l=>l.id)).toEqual(['a','c','d'])
  expect(saved).toHaveLength(4)
})
