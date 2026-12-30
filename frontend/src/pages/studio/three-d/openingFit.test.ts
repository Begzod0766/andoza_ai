import { expect, it } from 'vitest'
import { openingFit } from './useOpeningFocus'

it.each([[375,812,0,365],[771,978,0,440],[1440,900,432,0]])('fits an opening clear of the panel at %i × %i', (w,h,right,bottom) => {
  const fit = openingFit(w,h,right,bottom,0.9,2.1,50)
  const px = h / (2 * fit.distance * Math.tan(25 * Math.PI / 180))
  const mid = h / 2 - fit.y
  expect(mid + px * 1.05).toBeLessThan(h - bottom)
  expect(mid - px * 1.05).toBeGreaterThan(65)
  expect(w / 2 - fit.x + px * 0.45).toBeLessThan(w - right)
})

it.each([[390,844,0,380], [844,390,396,0], [360,740,0,629]])('leaves both edges and the lining of a wide window in view at %i × %i', (w,h,right,bottom) => {
  const fit = openingFit(w,h,right,bottom,1.234,1.3,50)
  const px = h / (2 * fit.distance * Math.tan(25 * Math.PI / 180))
  const mid = { x: w / 2 - fit.x, y: h / 2 - fit.y }
  expect(mid.x - px * (1.234 / 2 + 0.08)).toBeGreaterThan(0)
  expect(mid.x + px * (1.234 / 2 + 0.08)).toBeLessThan(w - right)
  expect(mid.y + px * (1.3 / 2 + 0.08)).toBeLessThan(h - bottom)
  expect(mid.y - px * (1.3 / 2 + 0.08)).toBeGreaterThan(0)
})
