import { describe, expect, it } from 'vitest'
import storyHtml from './story/referenceStory.html?raw'
import {
  WALLPAPERS,
  fmtSum,
  materialsAndLabourTotal,
  wallpaperCost,
  wallsAndFloorTotal,
  withFurnitureTotal,
} from './sample'

describe('the landing sample room', () => {
  it('prices the wallpapers as the review checks them: Romb 9 × 215 000, Tropik barg 9 × 268 000', () => {
    expect(wallpaperCost(1)).toBe(1935000)
    expect(wallpaperCost(3)).toBe(2412000)
    expect(wallpaperCost(3) - wallpaperCost(1)).toBe(477000)
  })

  it('gives each total on the page from the same rows', () => {
    expect(fmtSum(wallsAndFloorTotal())).toBe('4 255 000')
    expect(fmtSum(materialsAndLabourTotal())).toBe('5 792 000')
    expect(fmtSum(withFurnitureTotal())).toBe('5 765 000')
  })

  it('lists the same roll prices in the story as the price list', () => {
    const listed = [...storyHtml.matchAll(/data-k="(\d)"><button[^]*?\[\[pricePerRoll\|([\d ]+)\]\]/g)].map((m) => [
      Number(m[1]),
      Number(m[2].replace(/ /g, '')),
    ])
    expect(listed).toEqual(WALLPAPERS.map((w, i) => [i, w.price]))
  })
})
