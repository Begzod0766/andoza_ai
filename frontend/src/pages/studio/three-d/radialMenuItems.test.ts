/**
 * What each surface offers when it is tapped, and what picking one does.
 *
 * Two of these encode decisions that were made deliberately and would be easy
 * to undo by accident: sockets belong to the wall that was tapped (not the
 * corner menu, which knew neither wall nor spot), and the ceiling's fixtures
 * fan out in the ring rather than sending the user to the design panel — a
 * ceiling tap already says where the light goes, and the panel threw that away.
 */
import { describe, it, expect } from 'vitest'
import i18n from '@/i18n'
import { buildRadialItems } from './radialMenuItems'
import type { RadialItem } from '@/components/studio/SurfaceRadialMenu'
import { trimProfilesOf } from '@/lib/trimProfiles'
import { WINDOW_STYLES } from '@/lib/windowStyles'
import { DOOR_STYLES } from '@/lib/doorStyles'
import { FLOOR_PATTERN_DEFS } from '@/lib/floorGeometry'
import { TILE_SIZES, TILE_FACES } from '@/lib/tileCatalog'
import { WALL_COLORS } from '@/lib/wallPalette'
import { CEILING_DESIGNS } from '@/lib/ceilingDesigns'
import type { RadialState } from './useSurfaceRadialMenu'

type Call = [string, ...unknown[]]

function harness() {
  const calls: Call[] = []
  const settings: Record<string, unknown>[] = []
  return {
    calls,
    settings,
    deps: {
      setSelectedWall: (id: string | null) => calls.push(['selectWall', id]),
      setActivePhase: (p: string) => calls.push(['phase', p]),
      setShowPanel: (v: boolean) => calls.push(['panel', v]),
      createOpening: (w: string, p: unknown, t: string) => calls.push(['opening', w, t]),
      setShowAddSheet: (v: boolean) => calls.push(['addSheet', v]),
      placeElectrical: (w: string, p: unknown, t: string, h: number) => calls.push(['electrical', w, t, h]),
      placeLight: (p: unknown, t: string) => calls.push(['light', t]),
      setCornice: (trim: { id: string; heightMm: number; widthMm: number } | null) =>
        calls.push(trim ? ['cornice', trim.id, trim.heightMm, trim.widthMm] : ['cornice', null]),
      wallpapers: [{ id: 7, name: 'Oq gul', url: '/media/oq-gul.jpg' }],
      applyWallpaper: (url: string) => calls.push(['paper', url]),
      applyWallColor: (hex: string) => calls.push(['color', hex]),
      applyWallTile: (size: { label: string }, face: { slug: string }) =>
        calls.push(['wallTile', size.label, face.slug]),
      createWindowStyled: (w: string, p: unknown, styleId: string) =>
        calls.push(['window', w, styleId]),
      createDoorStyled: (w: string, p: unknown, styleId: string) =>
        calls.push(['door', w, styleId]),
      restyleOpening: (w: string, elId: string, styleId: string) =>
        calls.push(['restyle', w, elId, styleId]),
      setSkirting: (trim: { id: string } | null) => calls.push(['skirting', trim?.id ?? null]),
      setCeilingDesign: (id: string) => calls.push(['ceiling', id]),
      setFloorPattern: (floorType: string, patternId: string, st: Record<string, unknown>) => {
        settings.push(st)
        calls.push(['floor', floorType, patternId, st.plankLengthCm, st.plankWidthCm])
      },
    },
  }
}

const WALL: RadialState = { surface: 'wall', wallId: 'A', point: { x: 0.4, y: 1.2, z: -1.5 } }
const CEILING: RadialState = { surface: 'ceiling', point: { x: 0.4, y: 2.6, z: -0.8 } }
const FLOOR: RadialState = { surface: 'floor', point: { x: 0.4, y: 0, z: -0.8 } }

describe('tapping a wall', () => {
  it('offers paint, paper, tile, a window, a door and the electrics', () => {
    const { deps } = harness()
    expect(buildRadialItems(WALL!, deps as never).map((i) => i.label))
      .toEqual(['Rang', 'Oboy', 'Kafel', 'Shpaklovka', 'Oyna', 'Eshik', 'Elektr', 'Isitish', 'Demontaj'])
  })

  it('tiles the wall with the size and the face that were picked', () => {
    const { calls, deps } = harness()
    const kafel = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'wall-kafel')!
    // Every size leads on to every face: a tile is both, and half of one is
    // not a choice.
    expect(kafel.children!.map((c) => c.label)).toEqual(TILE_SIZES.map((t) => t.label))
    for (const size of kafel.children!) {
      expect(size.children!.map((c) => c.label)).toEqual(TILE_FACES.map((f) => i18n.t(f.labelKey)))
    }
    kafel.children![1].children![2].onSelect()
    expect(calls).toContainEqual(['wallTile', TILE_SIZES[1].label, TILE_FACES[2].slug])
  })

  it('keeps Rang to colours — every one of them, and nothing else', () => {
    const { deps } = harness()
    const rang = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'paint')!
    const colours = rang.children!.filter((c) => c.key.startsWith('color:') && c.key !== 'color:panel')
    expect(colours.map((c) => c.key.slice('color:'.length))).toEqual([...WALL_COLORS])
    expect(rang.children!.some((c) => c.key.startsWith('wp:'))).toBe(false)
  })

  it('paints the wall the colour that was tapped', () => {
    const { calls, deps } = harness()
    const rang = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'paint')!
    rang.children!.find((c) => c.key === `color:${WALL_COLORS[2]}`)!.onSelect()
    expect(calls).toContainEqual(['color', WALL_COLORS[2]])
  })

  it('keeps Oboy to the papers', () => {
    const { calls, deps } = harness()
    const oboy = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'oboy')!
    expect(oboy.children!.some((c) => c.key.startsWith('color:'))).toBe(false)
    oboy.children!.find((c) => c.key === 'wp:7')!.onSelect()
    expect(calls).toContainEqual(['paper', '/media/oq-gul.jpg'])
  })

  it('a paper named after its file shows a clean name, not «_ (21).jpeg» (phone QA 2026-12, K12)', () => {
    const { deps } = harness()
    deps.wallpapers = [{ id: 7, name: '_ (21).jpeg', url: '/media/21.jpeg' }]
    const oboy = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'oboy')!
    expect(oboy.children!.find((c) => c.key === 'wp:7')!.label).toBe(`${i18n.t('studio.radial.oboy')} 21`)
  })

  it('papers the wall from the ring, without a trip to the panel', () => {
    const { calls, deps } = harness()
    const oboy = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'oboy')!
    oboy.children!.find((c) => c.key === 'wp:7')!.onSelect()
    expect(calls).toContainEqual(['paper', '/media/oq-gul.jpg'])
    expect(calls.some((c) => c[0] === 'panel')).toBe(false)
  })

  it("always ends Oboy with the paint panel, where a paper is uploaded and the shop's paints are (owner, 2026-12-01)", () => {
    const withPapers = harness()
    const oboy = buildRadialItems(WALL!, withPapers.deps as never).find((i) => i.key === 'oboy')!
    expect(oboy.children!.map((c) => c.key)).toEqual(['wp:7', 'wp:panel'])

    const bare = harness()
    bare.deps.wallpapers = []
    const empty = buildRadialItems(WALL!, bare.deps as never).find((i) => i.key === 'oboy')!
    expect(empty.children!.map((c) => c.key)).toEqual(['wp:panel'])
    expect(empty.children![0].label).toBe(i18n.t('studio.radial.panel_boyoq'))
    empty.children![0].onSelect()
    expect(bare.calls).toEqual([['selectWall', 'A'], ['phase', 'boyoq'], ['panel', true]])
  })

  it('ends the colours with the paint panel: the corner menu no longer leads there (owner, 2026-12-01)', () => {
    const { calls, deps } = harness()
    const rang = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'paint')!
    expect(rang.children!.slice(0, -1).every((c) => c.key.startsWith('color:'))).toBe(true)
    const panel = rang.children!.at(-1)!
    expect(panel).toMatchObject({ key: 'paint:panel', label: i18n.t('studio.radial.panel_boyoq'), closesMenu: true })
    panel.onSelect()
    expect(calls).toEqual([['selectWall', 'A'], ['phase', 'boyoq'], ['panel', true]])
  })

  it('offers the leaf designs, and hangs the picked one on the tapped wall', () => {
    const { calls, deps } = harness()
    const eshik = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'door')!
    expect(eshik.children!.length).toBe(DOOR_STYLES.length)
    // Drawn, not iconised — the panel layout is the whole choice.
    expect(eshik.children!.every((c) => c.fill != null)).toBe(true)
    eshik.children!.find((c) => c.key === 'door:p032')!.onSelect()
    expect(calls).toContainEqual(['door', 'A', 'p032'])
  })

  it('draws every window style, rather than one grid icon eighteen times', () => {
    const { deps } = harness()
    const oyna = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'window')!
    const styles = oyna.children!.filter((c) => c.key !== 'win:custom')
    expect(styles.every((c) => c.fill != null)).toBe(true)
  })

  it('offers the window styles, and puts the picked one on the tapped wall', () => {
    const { calls, deps } = harness()
    const oyna = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'window')!
    expect(oyna.children!.length).toBeGreaterThan(WINDOW_STYLES.length - 1)
    oyna.children!.find((c) => c.key === 'win:double')!.onSelect()
    expect(calls).toContainEqual(['window', 'A', 'double'])
  })

  it('keeps the sheet for a window that has to be exact', () => {
    // Style alone does not fix width, height or colour, so the long way in
    // must not disappear behind the shortcut.
    const { calls, deps } = harness()
    const oyna = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'window')!
    oyna.children!.find((c) => c.key === 'win:custom')!.onSelect()
    expect(calls).toContainEqual(['opening', 'A', 'deraza'])
  })

  it('puts a device on the wall that was tapped, at its catalogue height', () => {
    const { calls, deps } = harness()
    const elektr = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'elektr')!
    const socket = elektr.children!.find((c) => c.key === 'el:socket1')!
    socket.onSelect()
    expect(calls).toContainEqual(['electrical', 'A', 'socket1', 300])
  })

  it('in a kitchen, puts a socket over the worktop and offers the cooker and hood outlets', () => {
    const { calls, deps } = harness()
    const elektr = buildRadialItems(WALL!, { ...deps, roomType: 'oshxona' } as never).find((i) => i.key === 'elektr')!
    const pick = (key: string) => elektr.children!.find((c) => c.key === key)!.onSelect()
    pick('el:socket1')
    pick('el:socket2')
    pick('el:socket1:hood')
    pick('el:socket_power')
    expect(calls).toEqual([
      ['electrical', 'A', 'socket1', 1100],
      ['electrical', 'A', 'socket2', 1100],
      ['electrical', 'A', 'socket1', 2000],
      ['electrical', 'A', 'socket_power', 150],
    ])
  })

  it('offers no cooker outlet outside a kitchen', () => {
    const { deps } = harness()
    const elektr = buildRadialItems(WALL!, { ...deps, roomType: 'mehmonxona' } as never).find((i) => i.key === 'elektr')!
    expect(elektr.children!.map((c) => c.key)).not.toContain('el:socket_power')
  })

  it('draws each fitting, rather than one socket icon seven times', () => {
    const { deps } = harness()
    const elektr = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'elektr')!
    expect(elektr.children!.filter((c) => c.key !== 'montaj:panel').every((c) => c.fill != null)).toBe(true)
  })

  it('offers the air conditioner, at the height it hangs', () => {
    const { calls, deps } = harness()
    const elektr = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'elektr')!
    expect(elektr.children!.map((c) => c.label)).toContain('Konditsioner')
    elektr.children!.find((c) => c.key === 'el:ac')!.onSelect()
    expect(calls).toContainEqual(['electrical', 'A', 'ac', 2400])
  })
})

describe('tapping the ceiling', () => {
  it('fans the fixtures out rather than opening the design panel', () => {
    const { calls, deps } = harness()
    const chiroq = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'light')!
    expect(chiroq.children!.length).toBeGreaterThan(5)
    chiroq.children![0].onSelect()
    expect(calls.some((c) => c[0] === 'light')).toBe(true)
    expect(calls.some((c) => c[0] === 'panel'), 'must not jump to the panel').toBe(false)
  })

  it('hangs the fixture that was actually picked', () => {
    const { calls, deps } = harness()
    const chiroq = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'light')!
    const chandelier = chiroq.children!.find((c) => c.key === 'light:chandelier')!
    chandelier.onSelect()
    expect(calls).toContainEqual(['light', 'chandelier'])
  })

  it('offers the cornice profiles, since the cornice runs along the ceiling edge', () => {
    const { deps } = harness()
    const karniz = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'karniz')!
    expect(karniz.label).toBe('Karniz')
    // The whole T-series sheet, not a handful of them — plus the way out.
    expect(karniz.children!.length).toBe(trimProfilesOf('cornice').length + 1)
    expect(karniz.children![0].key).toBe('cornice:none')
    expect(karniz.children!.map((c) => c.label)).toContain('T 140')
  })

  it("previews each profile with the catalogue's own drawing", () => {
    // A flat silhouette loses the milled detail that tells one profile from
    // another, which is the whole basis for picking one.
    const { deps } = harness()
    const karniz = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'karniz')!
    const withDrawings = trimProfilesOf('cornice').filter((d) => d.previewUrl)
    expect(withDrawings.length).toBeGreaterThan(0)
    // "Yo'q" is not a profile and has nothing to draw.
    expect(karniz.children!.slice(1).every((c) => c.fill != null)).toBe(true)
  })

  it('runs the picked profile at its own catalogue size', () => {
    // Adopting the profile's sizes is what the panel and the corner menu do;
    // keeping the previous profile's numbers would render the wrong section.
    const { calls, deps } = harness()
    const karniz = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'karniz')!
    const def = trimProfilesOf('cornice')[3]
    karniz.children!.find((c) => c.key === `cornice:${def.id}`)!.onSelect()
    expect(calls).toContainEqual(['cornice', def.id, def.defaultHeightMm, def.defaultWidthMm])
  })

  it('picks a cornice without sending the user to the panel', () => {
    const { calls, deps } = harness()
    const karniz = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'karniz')!
    karniz.children![0].onSelect()
    expect(calls.some((c) => c[0] === 'panel')).toBe(false)
  })

  it('gives every fixture its own drawing, not one lamp icon repeated', () => {
    const { deps } = harness()
    const chiroq = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'light')!
    expect(chiroq.children!.every((c) => c.fill != null)).toBe(true)
  })

  it('fans the ceiling profiles out too, drawings only', () => {
    const { calls, deps } = harness()
    const shift = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'ceiling')!
    expect(shift.label).toBe('Shift turi')
    // The profiles, then «Shift paneli» last (phone QA 2026-12-07).
    const profiles = shift.children!.filter((c) => c.key.startsWith('ceil:'))
    expect(profiles.length).toBe(CEILING_DESIGNS.length)
    expect(shift.children!.map((c) => c.key)).toEqual([...profiles.map((c) => c.key), 'ceiling:panel'])
    // Picked by eye: the drawing carries it, a name under each is noise.
    expect(profiles.every((c) => c.hideLabel && c.fill != null)).toBe(true)
    profiles.find((c) => c.key === 'ceil:floating')!.onSelect()
    expect(calls).toContainEqual(['ceiling', 'floating'])
    expect(calls.some((c) => c[0] === 'panel')).toBe(false)
  })

  it('«Shift paneli» opens the Bo\'yoq panel at the ceiling: a stretch film, the drop, the cove light (phone QA 2026-12-07)', () => {
    const { calls, deps } = harness()
    const shift = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'ceiling')!
    const panel = shift.children!.find((c) => c.key === 'ceiling:panel')!
    expect(panel.label).toBe('Shift paneli')
    expect(panel.closesMenu).toBe(true)
    panel.onSelect()
    expect(calls).toEqual([['selectWall', 'CEILING'], ['phase', 'boyoq'], ['panel', true]])
  })
})

describe('tapping the floor', () => {
  it('offers the two materials a floor is, then the Pol panel (mobile QA 2026-11-18 #5)', () => {
    // "Narsa" and "Rang" stay out (the user's call); the panel is where the heated floor and the
    // shop's floor are, and a phone had no other way to it from the floor.
    const { deps } = harness()
    expect(buildRadialItems(FLOOR!, deps as never).map((i) => i.key))
      .toEqual(['parket', 'kafel', 'skirting', 'floor:panel', 'demontaj'])
  })

  it('the panel button opens the Pol panel and closes the ring', () => {
    const { calls, deps } = harness()
    const panel = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'floor:panel')!
    expect(panel.closesMenu).toBe(true)
    expect(panel.label).toBe(i18n.t('studio.radial.panel_pol'))
    panel.onSelect()
    expect(calls).toEqual([['phase', 'pol'], ['panel', true]])
  })

  it('lays the picked parquet pattern with the pattern\'s own numbers', () => {
    // No overrides from the ring: the sizes, the arris and the tone variation
    // all belong to the pattern now, so passing any of them here would only
    // be a chance to disagree with it.
    const { calls, settings, deps } = harness()
    const parket = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'parket')!
    parket.children!.find((c) => c.key === 'parket:chevron')!.onSelect()
    expect(calls).toContainEqual(['floor', 'parquet', 'chevron', undefined, undefined])
    expect(settings[0]).toEqual({})
  })

  it('offers the tile sizes, 600x600 first', () => {
    const { deps } = harness()
    const kafel = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'kafel')!
    expect(kafel.children!.map((c) => c.label))
      .toEqual(['600×600', '300×600', '1200×600', '400×400'])
  })

  it('lays the tile once its face is picked — size and face are one choice', () => {
    const { calls, deps } = harness()
    const kafel = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'kafel')!
    const size = kafel.children!.find((c) => c.label === '300×600')!
    // The size alone does nothing: it leads on to the face.
    size.onSelect()
    expect(calls).toEqual([])
    size.children!.find((c) => c.label === 'Oddiy')!.onSelect()
    // Tile is always the same stack bond; size and face are the choices.
    expect(calls).toContainEqual(['floor', 'tile', 'stake_bond', 60, 30])
  })

  it('offers a plain tile and the three marbles for every size', () => {
    const { deps } = harness()
    const kafel = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'kafel')!
    for (const size of kafel.children!) {
      expect(size.children!.map((c) => c.label))
        .toEqual(['Oddiy', 'Marmar oq', 'Marmar qora', 'Marmar kulrang'])
    }
  })

  it('lets the marble keep its own colours', () => {
    // Multiplied by the tile grey, a white marble comes out grey.
    const { settings, deps } = harness()
    const kafel = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'kafel')!
    kafel.children![0].children!.find((c) => c.label === 'Marmar oq')!.onSelect()
    expect(settings[0].textureUrl).toBe('/floor/tile/marble-white.jpg')
    expect(settings[0].baseColor).toBe('#ffffff')
  })

  it('runs the veining down a long tile, not across it', () => {
    const { settings, deps } = harness()
    const kafel = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'kafel')!
    const long = kafel.children!.find((c) => c.label === '1200×600')!
    long.children!.find((c) => c.label === 'Marmar kulrang')!.onSelect()
    expect(settings[0].textureRotation).toBe(90)
    const square = kafel.children!.find((c) => c.label === '600×600')!
    square.children!.find((c) => c.label === 'Marmar kulrang')!.onSelect()
    expect(settings[1].textureRotation).toBe(0)
  })
})

describe('staying open', () => {
  // Picking a finish is a matter of trying a few: a ring that shut after every
  // pick had to be reopened for each one.
  it('keeps every finish choice open', () => {
    const { deps } = harness()
    const items = [
      ...buildRadialItems(WALL!, deps as never),
      ...buildRadialItems(CEILING!, deps as never),
      ...buildRadialItems(FLOOR!, deps as never),
    ]
    const finishes = items
      .flatMap((i) => i.children ?? [])
      .filter((c) => !c.key.endsWith(':panel') && c.key !== 'win:custom')
    expect(finishes.length).toBeGreaterThan(20)
    expect(finishes.some((c) => c.closesMenu)).toBe(false)
  })

  it('closes for the ones that open a panel or a sheet behind it', () => {
    const { deps } = harness()
    const wall = buildRadialItems(WALL!, deps as never)
    const bare = harness()
    bare.deps.wallpapers = []
    const panels = [
      wall.find((i) => i.key === 'window')!.children!.find((c) => c.key === 'win:custom')!,
      buildRadialItems(WALL!, bare.deps as never)
        .find((i) => i.key === 'oboy')!.children!.find((c) => c.key === 'wp:panel')!,
    ]
    expect(panels.every((c) => c.closesMenu)).toBe(true)
  })
})

describe('tapping an opening', () => {
  const DOOR: RadialState = { surface: 'door', wallId: 'B', elId: 'e9', point: { x: 0, y: 1, z: 0 } }
  const WIN: RadialState = { surface: 'window', wallId: 'B', elId: 'e4', point: { x: 0, y: 1.4, z: 0 } }

  it('offers the leaf designs for the door that was tapped', () => {
    const { calls, deps } = harness()
    const items = buildRadialItems(DOOR!, deps as never)
    expect(items.length).toBe(DOOR_STYLES.length)
    expect(items.every((i) => i.fill != null)).toBe(true)
    items.find((i) => i.key === 'door:p034')!.onSelect()
    // Changes THAT door — it does not hang another one beside it.
    expect(calls).toEqual([['restyle', 'B', 'e9', 'p034']])
  })

  it('offers the sash layouts for a tapped window', () => {
    const { calls, deps } = harness()
    const items = buildRadialItems(WIN!, deps as never)
    expect(items.length).toBe(WINDOW_STYLES.length)
    items.find((i) => i.key === 'win:triple')!.onSelect()
    expect(calls).toEqual([['restyle', 'B', 'e4', 'triple']])
  })

  it('does nothing when the ring somehow has no opening to change', () => {
    const { calls, deps } = harness()
    const orphan = { surface: 'door', wallId: 'B', point: { x: 0, y: 1, z: 0 } } as NonNullable<RadialState>
    buildRadialItems(orphan, deps as never)[0].onSelect()
    expect(calls).toEqual([])
  })
})

describe('tapping a trim run', () => {
  const SKIRTING: RadialState = { surface: 'skirting', point: { x: 0.4, y: 0.05, z: -1.5 } }
  const CORNICE: RadialState = { surface: 'cornice', point: { x: 0.4, y: 2.5, z: -1.5 } }

  it('goes straight to the boards — the tap already said which run', () => {
    const { deps } = harness()
    const items = buildRadialItems(SKIRTING!, deps as never)
    expect(items.length).toBe(trimProfilesOf('skirting').length + 1)
    // No drilling: these ARE the choices.
    expect(items.every((i) => i.children == null)).toBe(true)
  })

  it('offers taking the run out, first, on both trims', () => {
    // A room can have no cornice, and a user who added one needs a way back.
    const { calls, deps } = harness()
    const skirting = buildRadialItems(SKIRTING!, deps as never)
    expect(skirting[0].key).toBe('skirting:none')
    skirting[0].onSelect()
    expect(calls).toContainEqual(['skirting', null])

    const cornice = buildRadialItems(CORNICE!, deps as never)
    expect(cornice[0].key).toBe('cornice:none')
    cornice[0].onSelect()
    expect(calls).toContainEqual(['cornice', null])
  })

  it('changes the skirting to the board that was picked', () => {
    const { calls, deps } = harness()
    const def = trimProfilesOf('skirting')[1]
    buildRadialItems(SKIRTING!, deps as never).find((i) => i.key === `skirting:${def.id}`)!.onSelect()
    expect(calls).toContainEqual(['skirting', def.id])
  })

  it('offers cornice profiles for the cornice, not skirting boards', () => {
    const { calls, deps } = harness()
    const items = buildRadialItems(CORNICE!, deps as never)
    expect(items.map((i) => i.label)).toContain('T 140')
    items[1].onSelect()
    expect(calls.some((c) => c[0] === 'cornice')).toBe(true)
    expect(calls.some((c) => c[0] === 'skirting')).toBe(false)
  })
})

describe('adding a room through the tapped wall', () => {
  it('offers it on a wall, and hands over that wallid', () => {
    const calls: string[] = []
    const { deps } = harness()
    const items = buildRadialItems(WALL!, {
      ...deps, addRoomThroughWall: (id: string) => calls.push(id),
    } as never)
    const item = items.find((i) => i.key === 'new-room')
    expect(item).toBeTruthy()
    item!.onSelect()
    // WALL is the ring state for wall 'A' — the id has to arrive intact, or
    // the side cannot be worked out and the sheet silently never opens.
    expect(calls).toEqual(['A'])
  })

  it('closes the ring, because a sheet opens over it', () => {
    const { deps } = harness()
    const items = buildRadialItems(WALL!, { ...deps, addRoomThroughWall: () => {} } as never)
    expect(items.find((i) => i.key === 'new-room')!.closesMenu).toBe(true)
  })

  it('is absent where there is nothing to add a room to', () => {
    // A shared or read-only view passes no handler; an item that does nothing
    // is worse than no item.
    const { deps } = harness()
    expect(buildRadialItems(WALL!, deps as never).find((i) => i.key === 'new-room')).toBeUndefined()
  })

  it('is offered only on walls — a floor or ceiling has no far side', () => {
    const { deps } = harness()
    const withHandler = { ...deps, addRoomThroughWall: () => {} } as never
    for (const state of [CEILING!, FLOOR!]) {
      expect(buildRadialItems(state, withHandler).find((i) => i.key === 'new-room')).toBeUndefined()
    }
  })
})

/**
 * The ring re-opens turned to whatever was last picked in it, and it finds
 * that item by its `key` (see `lib/lastChoice.ts`). That makes a key part of
 * the contract rather than just a React hint: two siblings sharing one, or a
 * key that moves about between builds, and the user's remembered choice points
 * at the wrong swatch or at none.
 */
describe('the keys the ring remembers choices by', () => {
  /** Every sibling list in the tree, each with the path that reaches it. */
  function siblingLists(items: RadialItem[], path = 'root'): [string, RadialItem[]][] {
    const out: [string, RadialItem[]][] = [[path, items]]
    for (const item of items) {
      if (item.children?.length) out.push(...siblingLists(item.children, `${path}/${item.key}`))
    }
    return out
  }

  const STATES: [string, RadialState][] = [
    ['wall', WALL], ['ceiling', CEILING], ['floor', FLOOR],
    ['skirting', { surface: 'skirting' } as RadialState],
    ['cornice', { surface: 'cornice' } as RadialState],
    ['door', { surface: 'door', wallId: 'A', elId: 'e1' } as RadialState],
    ['window', { surface: 'window', wallId: 'A', elId: 'e1' } as RadialState],
  ]

  it('are unique among siblings, on every surface and at every depth', () => {
    for (const [name, state] of STATES) {
      const { deps } = harness()
      const built = buildRadialItems(state!, { ...deps, addRoomThroughWall: () => {} } as never)
      for (const [path, list] of siblingLists(built)) {
        const keys = list.map((i) => i.key)
        expect(new Set(keys).size, `${name} ${path}`).toBe(keys.length)
      }
    }
  })

  it('carry no image path, which would go stale the moment the file moved', () => {
    for (const [name, state] of STATES) {
      const { deps } = harness()
      const built = buildRadialItems(state!, { ...deps, addRoomThroughWall: () => {} } as never)
      for (const [path, list] of siblingLists(built)) {
        for (const key of list.map((i) => i.key)) {
          expect(key.includes('/'), `${name} ${path} ${key}`).toBe(false)
        }
      }
    }
  })
})

describe('the wall ring Santexnika (PR3, 2026-11-24)', () => {
  const ring = (roomType: string, extra: Record<string, unknown> = {}) => {
    const { calls, deps } = harness()
    const placed: unknown[][] = []
    const items = buildRadialItems(WALL!, { ...deps, roomType, placeFixture: (...a: unknown[]) => placed.push(a), ...extra } as never)
    return { calls, placed, sx: items.find((i) => i.key === 'santexnika') }
  }

  it('a bathroom wall offers the rail, the machine, the boiler and the three kinds of point, in front with the tiles (spec 2026-12-01)', () => {
    const { deps } = harness()
    const items = buildRadialItems(WALL!, { ...deps, roomType: 'hammom', placeFixture: () => {} } as never)
    expect(items.map((i) => i.key).slice(0, 5)).toEqual(['wall-kafel', 'paint', 'santexnika', 'radiator', 'elektr'])
    expect(ring('hammom').sx!.children!.map((c) => c.key)).toEqual(['sx:rail', 'sx:washer', 'sx:heater', 'sx:cold', 'sx:hot', 'sx:drain'])
  })

  it('a kitchen wall offers the sink and the dishwasher, not the rail', () => {
    expect(ring('oshxona').sx!.children!.map((c) => c.key)).toEqual(['sx:sink', 'sx:dish', 'sx:washer', 'sx:heater', 'sx:cold', 'sx:hot', 'sx:drain'])
  })

  it('a living room has none, as it has no Jihozlar stage', () => {
    expect(ring('mehmonxona').sx).toBeUndefined()
  })

  it('a room with its boiler on is not offered another', () => {
    expect(ring('hammom', { waterHeater: true }).sx!.children!.map((c) => c.key)).not.toContain('sx:heater')
  })

  it('each closes the ring once picked: left open, it covered the new piece\'s card (phone QA #392, 13)', () => {
    for (const room of ['hammom', 'oshxona']) {
      for (const c of ring(room).sx!.children!) expect(c.closesMenu, c.key).toBe(true)
    }
  })

  it('each puts its piece on the tapped wall, at the tapped point', () => {
    const r = ring('hammom')
    r.sx!.children!.find((c) => c.key === 'sx:rail')!.onSelect()
    r.sx!.children!.find((c) => c.key === 'sx:drain')!.onSelect()
    expect(r.placed).toEqual([['A', WALL!.point, 'rail'], ['A', WALL!.point, 'drain']])
  })
})

describe('the Montaj panel, from the wall (the corner menu no longer leads there)', () => {
  it('is the last button under Elektr, and opens the Montaj panel', () => {
    const { calls, deps } = harness()
    const elektr = buildRadialItems(WALL!, deps as never).find((i) => i.key === 'elektr')!
    const panel = elektr.children!.at(-1)!
    expect(panel).toMatchObject({ key: 'montaj:panel', label: i18n.t('studio.radial.panel_montaj'), closesMenu: true })
    panel.onSelect()
    expect(calls).toEqual([['phase', 'montaj'], ['panel', true]])
  })
})

describe('the floor offers the skirting (owner, 2026-12-01)', () => {
  it('as the skirting ring does: none, then every profile at its own size', () => {
    const { calls, deps } = harness()
    const skirting = buildRadialItems(FLOOR!, deps as never).find((i) => i.key === 'skirting')!
    expect(skirting.label).toBe(i18n.t('studio.shared.plintus'))
    expect(skirting.children!.map((c) => c.key))
      .toEqual(['skirting:none', ...trimProfilesOf('skirting').map((d) => `skirting:${d.id}`)])
    skirting.children![0].onSelect()
    skirting.children![1].onSelect()
    expect(calls).toEqual([['skirting', null], ['skirting', trimProfilesOf('skirting')[0].id]])
  })
})

describe('the rings by room type (spec 2026-12-01)', () => {
  const ROOMS = ['mehmonxona', 'yotoqxona', 'bolalar', 'oshxona', 'kabinet', 'hammom', 'balkon'] as const
  const SURFACES = { WALL, FLOOR, CEILING } as const

  /** The full harness: a room can be grown and a fixture placed, so every wall button is there. */
  const full = (roomType?: string) => {
    const h = harness()
    return { ...h.deps, roomType, addRoomThroughWall: () => {}, placeFixture: () => {} }
  }
  const keys = (items: RadialItem[]) => items.map((i) => i.key)
  /** Every button a user can reach, down every ring and through «Boshqalar». */
  const leaves = (items: RadialItem[]): string[] =>
    items.flatMap((i) => (i.children ? [i.key, ...leaves(i.children)] : [i.key])).filter((k) => k !== 'more').sort()

  it('changes nothing in a room of no known type: no «Boshqalar»', () => {
    for (const roomType of [undefined, 'garaj']) {
      expect(keys(buildRadialItems(WALL!, full(roomType) as never)))
        .toEqual(['paint', 'oboy', 'wall-kafel', 'shpaklovka', 'window', 'door', 'new-room', 'elektr', 'radiator', 'demontaj'])
      expect(keys(buildRadialItems(FLOOR!, full(roomType) as never))).toEqual(['parket', 'kafel', 'skirting', 'floor:panel', 'demontaj'])
      expect(keys(buildRadialItems(CEILING!, full(roomType) as never))).toEqual(['light', 'karniz', 'ceiling'])
    }
  })

  it('puts each room\'s own buttons in front and the rest under «Boshqalar», last', () => {
    const expected: Record<string, Record<keyof typeof SURFACES, [string[], string[]]>> = {
      hammom: {
        WALL: [['wall-kafel', 'paint', 'santexnika', 'radiator', 'elektr', 'window', 'door'], ['oboy', 'shpaklovka', 'new-room', 'demontaj']],
        FLOOR: [['kafel', 'skirting', 'floor:panel'], ['parket', 'demontaj']],
        CEILING: [['light', 'ceiling'], ['karniz']],
      },
      oshxona: {
        WALL: [['paint', 'wall-kafel', 'santexnika', 'radiator', 'elektr', 'window', 'door', 'oboy'], ['shpaklovka', 'new-room', 'demontaj']],
        FLOOR: [['kafel', 'parket', 'skirting', 'floor:panel'], ['demontaj']],
        CEILING: [['light', 'ceiling', 'karniz'], []],
      },
      yotoqxona: {
        WALL: [['paint', 'oboy', 'radiator', 'elektr', 'window', 'door'], ['wall-kafel', 'shpaklovka', 'new-room', 'demontaj']],
        FLOOR: [['parket', 'skirting', 'floor:panel'], ['kafel', 'demontaj']],
        CEILING: [['light', 'ceiling', 'karniz'], []],
      },
      mehmonxona: {
        WALL: [['paint', 'oboy', 'radiator', 'elektr', 'window', 'door', 'new-room'], ['wall-kafel', 'shpaklovka', 'demontaj']],
        FLOOR: [['parket', 'skirting', 'floor:panel'], ['kafel', 'demontaj']],
        CEILING: [['light', 'ceiling', 'karniz'], []],
      },
      balkon: {
        WALL: [['paint', 'wall-kafel', 'radiator', 'elektr', 'window', 'door'], ['oboy', 'shpaklovka', 'new-room', 'demontaj']],
        FLOOR: [['kafel', 'skirting', 'floor:panel'], ['parket', 'demontaj']],
        CEILING: [['light', 'ceiling'], ['karniz']],
      },
    }
    expected.bolalar = expected.yotoqxona
    expected.kabinet = expected.mehmonxona
    for (const room of ROOMS) {
      for (const [name, state] of Object.entries(SURFACES) as [keyof typeof SURFACES, RadialState][]) {
        const [front, rest] = expected[room][name]
        const items = buildRadialItems(state!, full(room) as never)
        const more = items.find((i) => i.key === 'more')
        expect(keys(items), `${room} ${name}`).toEqual(rest.length ? [...front, 'more'] : front)
        expect(more ? keys(more.children!) : [], `${room} ${name}`).toEqual(rest)
      }
    }
  })

  it('«Boshqalar» is a ring of its own, named, that does nothing itself', () => {
    const { calls, deps } = harness()
    const more = buildRadialItems(WALL!, { ...deps, roomType: 'hammom' } as never).find((i) => i.key === 'more')!
    expect(more.label).toBe(i18n.t('studio.radial.boshqalar'))
    expect(more.childLabel).toBe(more.label)
    more.onSelect()
    expect(calls).toEqual([])
    // A paper is still put on a bathroom wall, from inside «Boshqalar».
    more.children!.find((c) => c.key === 'oboy')!.children!.find((c) => c.key === 'wp:7')!.onSelect()
    expect(calls).toContainEqual(['paper', '/media/oq-gul.jpg'])
  })

  it('loses no button, in any room, on any surface', () => {
    // What is in front plus what is under «Boshqalar» is the whole ring, each button whole (a button
    // moved under «Boshqalar» keeps its own rings). Santexnika is a bathroom's and a kitchen's only, as
    // before (no Jihozlar stage elsewhere), so it is left out of the comparison.
    const noPlumbing = (ks: string[]) => ks.filter((k) => k !== 'santexnika').sort()
    const reachable = (items: RadialItem[]) =>
      items.flatMap((i) => (i.key === 'more' ? i.children! : [i]))
    for (const room of ROOMS) {
      for (const state of Object.values(SURFACES)) {
        const ring = reachable(buildRadialItems(state!, full(room) as never))
        const plain = buildRadialItems(state!, full(undefined) as never)
        expect(noPlumbing(keys(ring)), room).toEqual(noPlumbing(keys(plain)))
        for (const item of ring) {
          const same = plain.find((p) => p.key === item.key)
          if (same && item.key !== 'elektr') expect(leaves([item])).toEqual(leaves([same]))
        }
      }
    }
  })

  it('keeps Elektr in front in every room, so the Montaj stage can open the wall ring on it', () => {
    for (const room of ROOMS) {
      expect(keys(buildRadialItems(WALL!, full(room) as never))).toContain('elektr')
    }
  })
})

describe('«Mebel» on the floor and wall rings (spec 2026-12-02)', () => {
  const row = (id: string, name: string, category: string, room_type: string | null, placement: 'pol' | 'devor' | 'shift', thumb: string | null = null) =>
    ({ id, name_uz: name, category, room_type, placement, store_id: null, store_name: null, price_uzs: null, glb_url: `/m/${id}.glb`, thumbnail_url: thumb, footprint_w: 60, footprint_d: 40, height_cm: 80 })
  const CATALOG = [
    row('bed', 'Karavot 1', 'karavot', 'yotoqxona', 'pol'),
    row('sofa', 'Divan 1', 'divan', 'mehmonxona', 'pol'),
    row('mirror', 'Oyna 1', 'boshqa', 'hammom', 'devor'),
    row('bra', 'Bra 1', 'lampa', null, 'devor'),
    row('rak', 'Rakovina 3', 'boshqa', 'hammom', 'pol'),
    row('lustr', 'Lyustra', 'boshqa', null, 'shift'),
  ]
  const upload = (id: string, placement?: 'pol' | 'devor') =>
    ({ id, name: `Mine ${id}`, emoji: '🪑', blobId: id, modelPath: '', scale: 1, sizeM: { w: 0.5, d: 0.5, h: 0.9 }, hasTextures: false, placement })
  const keys = (items: RadialItem[]) => items.map((i) => i.key)
  function withMebel(roomType: string | undefined, catalog = CATALOG, uploads: ReturnType<typeof upload>[] = []) {
    const h = harness()
    const picks: Call[] = []
    return {
      picks,
      deps: {
        ...h.deps, roomType, addRoomThroughWall: () => {}, placeFixture: () => {},
        mebel: {
          catalog, uploads,
          onFloor: (pick: { furnitureId: string }, point: { x: number; z: number }) => picks.push(['floor', pick.furnitureId, point.x, point.z]),
          onWall: (pick: { furnitureId: string }, wallId: string, point?: { y: number }) => picks.push(['wall', pick.furnitureId, wallId, point?.y]),
        },
      } as never,
    }
  }
  const mebelOf = (items: RadialItem[]) => items.find((i) => i.key === 'mebel')

  it('the floor offers it after the floor material and before the skirting, in every room', () => {
    for (const [room, before] of [['yotoqxona', 'parket'], ['hammom', 'kafel'], ['oshxona', 'parket'], ['mehmonxona', 'parket']] as const) {
      const k = keys(buildRadialItems(FLOOR!, withMebel(room).deps))
      expect(k.indexOf('mebel'), room).toBe(k.indexOf(before) + 1)
      expect(k.indexOf('skirting'), room).toBe(k.indexOf('mebel') + 1)
    }
  })

  it('the wall offers it right after Elektr when a hanging piece exists', () => {
    const k = keys(buildRadialItems(WALL!, withMebel('hammom').deps))
    expect(k.indexOf('mebel')).toBe(k.indexOf('elektr') + 1)
  })

  it('the floor lists only floor pieces: the room\'s own first, then «Boshqa xonalar»; no lamps, no plumbing, no wall or ceiling pieces', () => {
    const m = mebelOf(buildRadialItems(FLOOR!, withMebel('yotoqxona').deps))!
    expect(keys(m.children!)).toEqual(['mebel:yotoqxona:bed', 'mebel:others'])
    const others = m.children![1]
    expect(others.label).toBe(i18n.t('studio.radial.other_rooms'))
    expect(keys(others.children!)).toEqual(['room:mehmonxona'])
    expect(keys(others.children![0].children!)).toEqual(['mebel:mehmonxona:sofa'])
  })

  it('the wall lists only the hanging pieces, the room\'s own first, then the catalog\'s wall lamps (2026-12-06)', () => {
    const m = mebelOf(buildRadialItems(WALL!, withMebel('hammom').deps))!
    expect(keys(m.children!)).toEqual(['mebel:hammom:mirror', 'mebel:lampa:bra'])
  })

  it('no hanging piece at all: no «Mebel» on the wall (no empty button)', () => {
    const catalog = CATALOG.filter((r) => r.placement !== 'devor')
    expect(mebelOf(buildRadialItems(WALL!, withMebel('hammom', catalog).deps))).toBeUndefined()
  })

  it('the ceiling\'s «Chiroq»: the studio\'s fixtures, then the catalog\'s ceiling lamps, hung over the tapped spot (2026-12-06)', () => {
    const calls: Array<[string, number | undefined]> = []
    const catalog = [...CATALOG, row('qandil', 'Qandil chiroq', 'lampa', null, 'shift')]
    const base = withMebel('mehmonxona', catalog).deps as unknown as { mebel: Record<string, unknown> }
    const deps = { ...base, mebel: { ...base.mebel, onCeiling: (pick: { furnitureId: string }, point?: { x: number }) => calls.push([pick.furnitureId, point?.x]) } }
    const chiroq = buildRadialItems(CEILING!, deps as never).find((i) => i.key === 'light')!
    const lamp = chiroq.children!.find((c) => c.key === 'mebel:shift:qandil')!
    // After the fixtures; the wall lamp and a non-lamp ceiling piece are not here.
    expect(chiroq.children!.findIndex((c) => c.key === 'mebel:shift:qandil')).toBe(chiroq.children!.length - 1)
    expect(keys(chiroq.children!)).not.toContain('mebel:shift:bra')
    expect(keys(chiroq.children!)).not.toContain('mebel:shift:lustr')
    lamp.onSelect()
    expect(calls).toEqual([['qandil', 0.4]])
  })

  it('an empty catalog and no uploads: no «Mebel» on the floor either', () => {
    expect(mebelOf(buildRadialItems(FLOOR!, withMebel('yotoqxona', []).deps))).toBeUndefined()
  })

  it('one uploaded wall model is enough for the wall\'s «Mebel», under «Yuklanganlar», last', () => {
    const m = mebelOf(buildRadialItems(WALL!, withMebel('yotoqxona', [], [upload('u1', 'devor'), upload('u2')]).deps))!
    expect(keys(m.children!)).toEqual(['mebel:uploads'])
    expect(m.children![0].label).toBe(i18n.t('studio.radial.uploads'))
    expect(keys(m.children![0].children!)).toEqual(['mebel:user:u1'])
  })

  it('an upload of no placement is a floor piece', () => {
    const m = mebelOf(buildRadialItems(FLOOR!, withMebel('yotoqxona', [], [upload('u2')]).deps))!
    expect(keys(m.children![0].children!)).toEqual(['mebel:user:u2'])
  })

  it('a room of no known kind gets the rooms, as the corner menu does', () => {
    const m = mebelOf(buildRadialItems(FLOOR!, withMebel(undefined).deps))!
    expect(keys(m.children!)).toEqual(['room:mehmonxona', 'room:yotoqxona'])
  })

  it('picking puts the piece where the floor was tapped, or hangs it where the wall was, and closes the ring', () => {
    const f = withMebel('yotoqxona')
    const bed = mebelOf(buildRadialItems(FLOOR!, f.deps))!.children![0]
    expect(bed.closesMenu).toBe(true)
    bed.onSelect()
    const w = withMebel('hammom')
    mebelOf(buildRadialItems(WALL!, w.deps))!.children![0].onSelect()
    expect(f.picks).toEqual([['floor', 'bed', 0.4, -0.8]])
    expect(w.picks).toEqual([['wall', 'mirror', 'A', 1.2]])
  })

  it('a ring with no Mebel source (a shared view) has none, as before', () => {
    expect(mebelOf(buildRadialItems(FLOOR!, harness().deps as never))).toBeUndefined()
  })
})

describe('«Hozirgi holat» on the wall and floor rings (spec 2026-12-10)', () => {
  const withRestore = (can: boolean) => {
    const h = harness()
    const asked: string[] = []
    const deps = { ...h.deps, restoreExistingFinish: {
      can: (target: string) => { asked.push(target); return can },
      run: (target: string) => h.calls.push(['restore', target]),
    } }
    return { h, asked, deps }
  }
  const find = (items: RadialItem[]) => items.find((it) => it.key === 'existing-finish')

  it('is first on the wall ring when the wall has an old finish under a new pick, and restores that wall', () => {
    const { h, asked, deps } = withRestore(true)
    const items = buildRadialItems(WALL, deps as never)
    expect(items[0].key).toBe('existing-finish')
    expect(items[0].label).toBe(i18n.t('studio.existing_finish.current_state'))
    expect(asked).toContain('A')
    items[0].onSelect()
    expect(h.calls).toContainEqual(['restore', 'A'])
    expect(items[0].closesMenu).toBe(true)
  })
  it('in a room of known type it stays in front, not under «Boshqalar»', () => {
    const { deps } = withRestore(true)
    const items = buildRadialItems(FLOOR, { ...deps, roomType: 'yotoqxona' } as never)
    expect(items[0].key).toBe('existing-finish')
  })
  it('on the floor ring it restores the floor', () => {
    const { h, deps } = withRestore(true)
    const item = find(buildRadialItems(FLOOR, deps as never))!
    item.onSelect()
    expect(h.calls).toContainEqual(['restore', 'floor'])
  })
  it('absent when there is nothing to restore, or no restore wired', () => {
    expect(find(buildRadialItems(WALL, withRestore(false).deps as never))).toBeUndefined()
    expect(find(buildRadialItems(FLOOR, withRestore(false).deps as never))).toBeUndefined()
    expect(find(buildRadialItems(WALL, harness().deps as never))).toBeUndefined()
    expect(find(buildRadialItems(CEILING, withRestore(true).deps as never))).toBeUndefined()
  })
})
