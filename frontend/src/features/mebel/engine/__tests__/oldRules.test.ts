import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { computeProject, RULES, rulesOf } from '../index'
import { materialKey, partFingerprint } from '../../export/labels'
import { fingerprint, openProject } from '../../openProject'
import type { CatalogPrices, FurnitureProject, PriceBook, Result, StockPiece } from '../index'

/**
 * Jobs cut before 2026-12-31 stay as they were drawn. The fixture holds four projects and all the
 * engine made of them on master e3814185c, the last commit with one set of rules: it is not to be
 * written anew from this code.
 */
interface Fixture {
  prices: PriceBook; catalog: CatalogPrices; stock: StockPiece[]
  projects: { project: FurnitureProject; fingerprint: string; labels: Record<string, string>; result: Result }[]
}
const fixture = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/oldRules.json'), 'utf8')) as Fixture
const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown
const RANK = { board: 0, back: 1, facade: 2 }
/** What was made of it, with the cut list's lines in the order they have had since cutting-16 (HDF
 *  and fronts were mixed): the same lines, and the layout is not worked out from that order. */
const listed = (r: Result): Result => ({
  ...r,
  groups: [...r.groups].sort((a, b) => RANK[a.material] - RANK[b.material]
    || b.thickness - a.thickness || b.cut.length - a.cut.length || b.cut.width - a.cut.width),
})

describe.each(fixture.projects.map((p) => [p.project.name, p] as const))('cut by the old rules: %s', (name, saved) => {
  const opened = () => openProject(name, structuredClone(saved.project))
  const old = () => computeProject(opened(), fixture.prices, fixture.catalog, fixture.stock, 1)

  it('gives the same parts, holes, grooves, layout, order, warnings and price as before', () => {
    expect(plain(old())).toStrictEqual(listed(saved.result))
  })
  it('its printed labels still name the same parts', () => {
    expect(Object.fromEntries(old().parts.map((p) => [p.id, partFingerprint(p, materialKey(p))]))).toEqual(saved.labels)
  })
  it('its drawings do not follow the settings made for the new rules', () => {
    const p = opened()
    p.defaults.slide = { type: 'roller15', narrower: 27 }
    p.defaults.back.grooveWidth = 5
    expect(plain(computeProject(p, fixture.prices, fixture.catalog, fixture.stock, 1))).toStrictEqual(listed(saved.result))
  })
  it('is drawn otherwise by the new ones', () => {
    expect(plain(computeProject(opened(), fixture.prices, fixture.catalog, fixture.stock))).not.toEqual(listed(saved.result))
  })
  it('keeps the fingerprint an earlier version of the page gave it', () => {
    expect(fingerprint({ name, data: saved.project })).toBe(saved.fingerprint)
  })
})

describe('which rules a project is drawn by', () => {
  it.each([
    ['not cut', { cut: false }, 2],
    ['not cut, whatever is said', { cut: false, number: 1 }, 2],
    ['cut before the rules had numbers', { cut: true }, 1],
    ['cut from a page that said none', { cut: true, number: null }, 1],
    ['cut by the old rules', { cut: true, number: 1 }, 1],
    ['cut by the new ones', { cut: true, number: 2 }, 2],
    ['cut by rules newer than this page', { cut: true, number: 3 }, 2],
  ] as const)('%s', (_, said, rules) => {
    expect(rulesOf(said)).toBe(rules)
    expect(RULES).toBe(2)
  })
})
