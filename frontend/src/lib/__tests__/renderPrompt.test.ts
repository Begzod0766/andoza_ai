import { describe, expect, it } from 'vitest'
import {
  MAX_PROMPT_CHARS, PROMPT_GUARDS, PROMPT_LIGHTING, PROMPT_LIGHTING_NO_DAYLIGHT, PROMPT_NO_DAYLIGHT_GUARD, buildRenderPrompt, textureUrls, colourWord, describePiece, hasFurniture, pluralize,
  promptSceneFromStore, type PromptScene,
} from '@/lib/renderPrompt'
import { DEFAULT_DESIGN_STATE } from '@/store/roomStore'
import type { DesignState, Wall } from '@/store/types'

const opening = (type: 'deraza' | 'eshik' | 'balkon') =>
  ({ id: type, type, width: 1200, height: 1400, sill_height: 900, position: 900 }) as Wall['elements'][number]
/** Four walls, a window on the first: most rooms have one, and the daylight prompt needs one. */
const walls = (n = 4): Wall[] => Array.from({ length: n }, (_, i) => ({ id: String.fromCharCode(65 + i), length: 3000, elements: i === 0 ? [opening('deraza')] : [] }))
/** Four walls with no opening at all — the quick-form room of prod 2026-12-21. */
const bareWalls = (): Wall[] => walls().map((w) => ({ ...w, elements: [] }))

function scene(over: Partial<PromptScene> = {}): PromptScene {
  return {
    roomType: 'mehmonxona',
    walls: walls(),
    designState: { ...DEFAULT_DESIGN_STATE, wallCoverings: { ALL: { kind: 'paint', color: '#f5f3ee' } }, floorType: 'parquet', floorConfigured: true } as DesignState,
    furniture: [],
    lights: [],
    ...over,
  }
}

describe('a bathroom furnished as a lounge', () => {
  const room = (name: string, made?: true) => buildRenderPrompt(scene({ roomType: 'hammom', furniture: [{ name, category: 'shkaf', made }] })).split('.')[0]
  it('is no bathroom by a sofa, but by the name of a piece made on /mebel it is still one', () => {
    expect(room('Kiyim shkafi')).toMatch(/bathroom/)
    expect(room('Divan')).not.toMatch(/bathroom/)
    for (const name of ['Divan yonidagi javon', 'Karavot osti tortma']) expect(room(name, true)).toMatch(/bathroom/)
  })
})

describe('describePiece: shape words', () => {
  it('a round catalogue piece stays round', () => {
    expect(describePiece({ name: 'Jurnal stoli, dumaloq', category: 'stol' })?.one).toBe('round coffee table')
    expect(describePiece({ name: "Devor ko'zgusi Bubble", category: 'boshqa' })?.one).toBe('round mirror')
    expect(describePiece({ name: 'Jurnal stoli ERGO OVALE', category: 'stol' })?.one).toBe('oval coffee table')
  })

  it('a straight-edged catalogue piece is called straight or rectangular', () => {
    expect(describePiece({ name: 'Divan 1', category: 'divan' })?.one).toBe('straight sofa')
    expect(describePiece({ name: "Jurnal stoli, to'rtburchak", category: 'stol' })?.one).toBe('rectangular coffee table')
    expect(describePiece({ name: "Oshxona to'plami 1", category: 'boshqa' })?.one).toBe('straight run of kitchen cabinets with a countertop')
    expect(describePiece({ name: 'Ish stoli Double Tower', category: 'stol' })?.one).toBe('rectangular desk')
    // An L-shaped sofa is straight runs already: no "straight L-shaped".
    expect(describePiece({ name: 'Burchak divan Loft', category: 'divan' })?.one).toBe('L-shaped corner sofa')
  })

  it('reads colour and material from the name, and a colour override wins', () => {
    expect(describePiece({ name: 'Kreslo ERGO Veloce Lounge Black', category: 'divan' })?.one).toBe('black armchair')
    expect(describePiece({ name: "Kitob javoni, eski yog'och", category: 'shkaf' })?.one).toBe('straight wooden bookcase')
    expect(describePiece({ name: 'Divan 1', category: 'divan', colorOverrides: { '*': '#2b3a67' } })?.one).toBe('straight navy blue sofa')
  })

  it('a nightstand is not a TV stand, and an unnamed "other" piece is left out', () => {
    expect(describePiece({ name: "Tumbochka klassik, to'q yog'och", category: 'shkaf' })?.one).toBe('straight wooden nightstand')
    expect(describePiece({ name: 'STB31-03', category: 'boshqa' })).toBeNull()
  })

  it('catalogue lights are lights', () => {
    expect(describePiece({ name: 'Qandil 7311P 800', category: 'lampa', placement: 'shift' })).toMatchObject({ kind: 'light', one: 'chandelier', ceiling: true })
    expect(describePiece({ name: 'Bra chiroq, loft', category: 'lampa', placement: 'devor' })).toMatchObject({ kind: 'light', one: 'wall sconce', ceiling: false })
  })
})

describe('buildRenderPrompt', () => {
  it('counts the real light fixtures by type', () => {
    const p = buildRenderPrompt(scene({
      lights: [
        { xMm: 1000, zMm: 1000, type: 'chandelier' },
        { xMm: 2000, zMm: 1000, type: 'chandelier' },
        { xMm: 1500, zMm: 2000, type: 'pendant' },
        { xMm: 2500, zMm: 2500, type: 'floor_lamp' },
      ],
    }))
    expect(p).toContain('with only two chandeliers and one pendant light')
    expect(p).toContain('one floor lamp')
  })

  it('a fixture doubled on one spot counts once', () => {
    const p = buildRenderPrompt(scene({ lights: [{ xMm: 726, zMm: 1303, type: 'chandelier' }, { xMm: 726, zMm: 1303, type: 'chandelier' }] }))
    expect(p).toContain('with only one chandelier')
  })

  it('a catalogue chandelier counts with the ceiling fixtures, and no lights says so', () => {
    expect(buildRenderPrompt(scene({ furniture: [{ name: 'Qandil TILDA', category: 'lampa', placement: 'shift', onCeiling: true }] })))
      .toContain('with only one chandelier')
    expect(buildRenderPrompt(scene())).toContain('with no light fixtures')
  })

  it('merges duplicates into counts', () => {
    const chair = { name: 'Ovqatlanish stuli ERGO Roero', category: 'stul' }
    const p = buildRenderPrompt(scene({ furniture: [chair, chair, chair, chair, { name: 'Ovqatlanish stoli Maria', category: 'stol' }] }))
    expect(p).toContain('four dining chairs')
    expect(p).toContain('one rectangular dining table')
  })

  it('starts with the room type and ends with the guards', () => {
    const p = buildRenderPrompt(scene({ roomType: 'oshxona' }))
    expect(p.startsWith('photorealistic interior of a kitchen')).toBe(true)
    expect(p.endsWith(PROMPT_GUARDS)).toBe(true)
    expect(p).toContain('no added lights')
  })

  it('takes the room type from the name when the room has none', () => {
    expect(buildRenderPrompt(scene({ roomType: null, roomName: 'Yotoqxona 2' }))).toContain('interior of a bedroom')
    expect(buildRenderPrompt(scene({ roomType: null, roomName: 'Mening xonam' }))).toContain('interior of a room')
  })

  it('describes the walls, the accent wall and the floor', () => {
    const ds = {
      ...scene().designState,
      wallCoverings: { ALL: { kind: 'paint', color: '#f5f3ee' }, C: { kind: 'paint', color: '#6D6A41' } },
      floorPattern: { id: 'herringbone', settings: {} },
    } as DesignState
    const p = buildRenderPrompt(scene({ designState: ds }))
    expect(p).toContain('walls painted warm white, one wall painted olive')
    expect(p).toContain('herringbone wooden parquet floor')
  })

  it('an empty room says so', () => {
    expect(buildRenderPrompt(scene())).toContain('empty room with no furniture')
  })

  it('stays under the 2000-character limit, keeping the guards', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ name: `Stellaj Model-${i} ${i % 2 ? 'oq' : 'qora'}`, category: 'shkaf', colorOverrides: { '*': `#${(i * 40503).toString(16).padStart(6, '0').slice(0, 6)}` } }))
    const p = buildRenderPrompt(scene({ furniture: many }))
    expect(p.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS)
    expect(p.endsWith(PROMPT_GUARDS)).toBe(true)
  })
})

describe('helpers', () => {
  it('colour words', () => {
    expect(colourWord('#ffffff')).toBe('white')
    expect(colourWord('#000000')).toBe('black')
    expect(colourWord('#4a4a4a')).toBe('dark grey')
    expect(colourWord('#E7DAC9')).toBe('beige')
    expect(colourWord('not a colour')).toBeNull()
  })

  it('plurals', () => {
    expect(pluralize('sofa')).toBe('sofas')
    expect(pluralize('wall sconce')).toBe('wall sconces')
    expect(pluralize('chest of drawers')).toBe('chests of drawers')
    expect(pluralize('pouf')).toBe('poufs')
    expect(pluralize('vanity')).toBe('vanities')
  })

  it('hasFurniture: lights and rugs alone are an empty room', () => {
    expect(hasFurniture(scene({ furniture: [{ name: 'Gilam 1', category: 'boshqa' }, { name: 'Qandil', category: 'lampa' }] }))).toBe(false)
    expect(hasFurniture(scene({ furniture: [{ name: 'Divan 1', category: 'divan' }] }))).toBe(true)
  })

  it('reads the store: catalogue name and category, hidden owned pieces left out', () => {
    const sc = promptSceneFromStore({
      geometry: { walls: walls() },
      designState: scene().designState,
      lights: [],
      catalogFurniture: [{ id: 'c1', name_uz: 'Divan 1', category: 'divan', placement: 'pol' } as never],
      furniture: [
        { id: 'a', furniture_id: 'c1', x: 0, y: 0, rotation: 0 },
        { id: 'b', furniture_id: 'gone', name: 'Katta shkaf', x: 0, y: 0, rotation: 0, owned: true, removed: true },
      ],
    }, { roomType: 'mehmonxona' })
    expect(sc.furniture).toEqual([expect.objectContaining({ name: 'Divan 1', category: 'divan', placement: 'pol' })])
  })
})

describe('light and papered walls (renders 2026-12-13 came out dark)', () => {
  const paper = { kind: 'texture', url: '/media/wallpapers/a.jpg', color: '#ffffff', repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0 } as const
  const papered = (over: Partial<PromptScene> = {}) => scene({
    designState: { ...DEFAULT_DESIGN_STATE, wallCoverings: { ALL: paper }, floorType: 'parquet', floorConfigured: true } as DesignState,
    ...over,
  })

  it('every prompt asks for bright daylight, right after the room', () => {
    const out = buildRenderPrompt(scene())
    expect(out.startsWith(`photorealistic interior of a living room, ${PROMPT_LIGHTING},`)).toBe(true)
  })

  it('a papered wall takes its colour from the photo', () => {
    const out = buildRenderPrompt(papered({ textureColours: { '/media/wallpapers/a.jpg': '#e8e2d6' } }))
    expect(out).toContain('all walls with beige wallpaper')
    expect(out).not.toContain('all walls with wallpaper')
  })

  it('without a sampled colour it says only wallpaper, as before', () => {
    expect(buildRenderPrompt(papered())).toContain('all walls with wallpaper')
  })

  it('a tinted paper keeps its own tint over the photo', () => {
    const tinted = papered({ textureColours: { '/media/wallpapers/a.jpg': '#e8e2d6' } })
    tinted.designState = { ...tinted.designState, wallCoverings: { ALL: { ...paper, color: '#6D6A41' } } } as DesignState
    expect(buildRenderPrompt(tinted)).not.toMatch(/beige[a-z ]* wallpaper/)
  })

  it('lists each photo covering once', () => {
    expect(textureUrls(papered())).toEqual(['/media/wallpapers/a.jpg'])
    expect(textureUrls(scene())).toEqual([])
  })
})

describe('lights follow their mount and the room (render 2026-12-19: «bathroom ceiling light» in a living room)', () => {
  // The Anjan room: two sconces and a bath light bar, all on wall A.
  const anjanLights = [
    { xMm: 1584, zMm: 2044, type: 'bra', wallId: 'A' },
    { xMm: 1460, zMm: 1918, type: 'bra', wallId: 'A' },
    { xMm: 1460, zMm: 1918, type: 'bath', wallId: 'A' },
  ]

  it('a wall light bar is never a ceiling fixture, and outside a bathroom it is not a bathroom light', () => {
    const p = buildRenderPrompt(scene({ roomType: 'mehmonxona', lights: anjanLights }))
    expect(p).toContain('ceiling with no light fixtures')
    expect(p).not.toContain('bathroom')
    expect(p).toContain('two wall sconces and one wall-mounted linear light')
  })

  it('in a bathroom the same fixture is the vanity light', () => {
    const p = buildRenderPrompt(scene({ roomType: 'hammom', lights: [{ xMm: 1000, zMm: 0, type: 'bath', wallId: 'A' }] }))
    expect(p).toContain('ceiling with no light fixtures')
    expect(p).toContain('one wall-mounted bathroom vanity light')
  })

  it('recessed and track fixtures still count as ceiling ones', () => {
    const p = buildRenderPrompt(scene({ lights: [{ xMm: 1000, zMm: 1000, type: 'downlight' }, { xMm: 2000, zMm: 1000, type: 'track' }] }))
    expect(p).toContain('with only one recessed downlight and one track light')
  })
})

describe('a photo wallpaper is described from its photo (Anjan, 2026-12-19)', () => {
  const paper = { kind: 'texture', url: '/media/wallpapers/anjan.jpg', color: '#ffffff', repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0 } as const
  const papered = (over: Partial<PromptScene> = {}) => scene({
    designState: { ...DEFAULT_DESIGN_STATE, wallCoverings: { ALL: paper }, floorType: 'parquet', floorConfigured: true } as DesignState,
    ...over,
  })
  // Measured from the prod photo (256 px sample): ground, the 8 % darkest and the 8 % lightest pixels.
  const anjan = { base: '#d2ccc2', dark: '#c3bbb0', light: '#ded9d0', std: 7.9 }

  it('names the ground and the colours of the drawing, not just «beige wallpaper»', () => {
    const out = buildRenderPrompt(papered({ textureProfiles: { [paper.url]: anjan } }))
    expect(out).toContain('all walls with warm light grey wallpaper with a subtle taupe and off-white pattern')
    expect(out).not.toContain('beige')
  })

  it('a strong drawing is called distinct, and a plain paper has no pattern words', () => {
    const bold = { base: '#a5a9ab', dark: '#7b8082', light: '#c2c8c9', std: 18.3 }
    expect(buildRenderPrompt(papered({ textureProfiles: { [paper.url]: bold } }))).toMatch(/wallpaper with a distinct [a-z ]+ pattern/)
    const plain = { base: '#adb1b1', dark: '#a9adad', light: '#b1b5b5', std: 2.5 }
    const out = buildRenderPrompt(papered({ textureProfiles: { [paper.url]: plain } }))
    expect(out).toContain('all walls with plain light grey wallpaper')
    expect(out).not.toContain('pattern')
  })

  it('a drawing in the ground colour itself is tone-on-tone', () => {
    const grey = { base: '#878a89', dark: '#7a7c7b', light: '#969999', std: 7.5 }
    expect(buildRenderPrompt(papered({ textureProfiles: { [paper.url]: grey } }))).toContain('grey wallpaper with a subtle tone-on-tone pattern')
  })

  it('a tinted paper keeps its own tint and says nothing about the photo', () => {
    const tinted = papered({ textureProfiles: { [paper.url]: anjan } })
    tinted.designState = { ...tinted.designState, wallCoverings: { ALL: { ...paper, color: '#6D6A41' } } } as DesignState
    const out = buildRenderPrompt(tinted)
    expect(out).toContain('all walls with olive wallpaper')
    expect(out).not.toContain('taupe')
  })

  it('pale low-chroma warm colours are warm light grey, mid ones taupe; real beige stays beige', () => {
    expect(colourWord('#d1ccc1')).toBe('warm light grey')
    expect(colourWord('#c3bbb0')).toBe('taupe')
    expect(colourWord('#E7DAC9')).toBe('beige')
    expect(colourWord('#e8e2d6')).toBe('beige')
  })
})

describe('a room with no window (prod 2026-12-21: window-shaped sun patches on a windowless room)', () => {
  it('is lit by its lights, with no word of daylight or windows in the light', () => {
    const p = buildRenderPrompt(scene({ walls: bareWalls() }))
    expect(p.startsWith(`photorealistic interior of a living room, ${PROMPT_LIGHTING_NO_DAYLIGHT},`)).toBe(true)
    expect(PROMPT_LIGHTING_NO_DAYLIGHT).not.toMatch(/daylight|window|sun/i)
    expect(p).not.toContain('daylight')
    expect(p).not.toContain(PROMPT_LIGHTING)
  })

  it('guards against added windows and sun patches, last', () => {
    const p = buildRenderPrompt(scene({ walls: bareWalls() }))
    expect(p.endsWith(`${PROMPT_GUARDS}, ${PROMPT_NO_DAYLIGHT_GUARD}`)).toBe(true)
    expect(PROMPT_NO_DAYLIGHT_GUARD).toContain('no windows')
    expect(PROMPT_NO_DAYLIGHT_GUARD).toContain('no sunlight patches')
  })

  it('a door alone lets no daylight in', () => {
    const doorOnly = bareWalls().map((w, i) => (i === 1 ? { ...w, elements: [opening('eshik')] } : w))
    expect(buildRenderPrompt(scene({ walls: doorOnly }))).toContain(PROMPT_LIGHTING_NO_DAYLIGHT)
  })

  it('a window or a balcony door keeps the daylight prompt as it was', () => {
    const p = buildRenderPrompt(scene())
    expect(p).toContain(PROMPT_LIGHTING)
    expect(p.endsWith(PROMPT_GUARDS)).toBe(true)
    expect(p).not.toContain(PROMPT_NO_DAYLIGHT_GUARD)
    const balcony = bareWalls().map((w, i) => (i === 2 ? { ...w, elements: [opening('balkon')] } : w))
    expect(buildRenderPrompt(scene({ walls: balcony }))).toContain(PROMPT_LIGHTING)
  })

  it('a room with no walls known yet keeps the daylight prompt', () => {
    expect(buildRenderPrompt(scene({ walls: [] }))).toContain(PROMPT_LIGHTING)
  })
})

describe('source fidelity', () => {
  it('preserves distinct wallpaper inks, trim, tile and fixtures in a renamed room', () => {
    const ds = scene().designState
    ds.wallCoverings = { ALL: { kind: 'texture', url: '/paper', color: '#ffffff', repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0 } }
    ds.floorType = 'tile'
    ds.floorTexture = '/tile'
    ds.skirting = { id: 'tekis', color: '#000000', heightMm: 90 }
    const sample = { base: '#eeeeee', dark: '#bbbbbb', light: '#ffffff', std: 14 }
    const sc = scene({ roomName: 'Hammom', roomType: null, designState: ds,
      furniture: [{ name: 'Divan Loft' }, { name: 'Rakovina oq' }],
      textureProfiles: { '/paper': { ...sample, accents: ['#99bbdd', '#609460'] }, '/tile': { ...sample, base: '#444444' } },
      lights: [0, 0, 99].map(xMm => ({ xMm, zMm: 0, type: 'led_linear' })),
    })
    expect(textureUrls(sc)).toEqual(['/paper', '/tile'])
    const p = buildRenderPrompt(sc)
    for (const part of ['light blue', 'green', 'black plain skirting board 90 mm high', 'dark grey large-format tile floor',
      'one straight sofa', 'one white washbasin', 'only two linear LED lights']) expect(p).toContain(part)
    expect(p).not.toContain('bathroom')
  })

  it('does not label a room with an unclassified custom object empty', () => {
    expect(buildRenderPrompt(scene({ furniture: [{ name: 'XYZ-001' }] }))).not.toContain('empty room')
  })
})

it('distinguishes balcony glazing, doorless passages and visible GLB leaves', () => {
  const roomWalls = bareWalls()
  roomWalls[0].elements = [opening('balkon'), { ...opening('eshik'), doorKind: 'opening' },
    { ...opening('eshik'), styleId: 'glb:custom' }]
  const prompt = buildRenderPrompt(scene({ walls: roomWalls }))
  expect(prompt).toContain('one glazed balcony door')
  expect(prompt).toContain('one open passage without a door')
  expect(prompt).toContain('one door')
  expect(prompt).toContain('handle sides and opening angles')
  expect(prompt).not.toContain('glb:')
})

it.each([
  ['Keng sovutgich', 'fridge'], ['Ikki tumbali ish stoli', 'rectangular desk'],
  ['Burchakli ish stoli', 'L-shaped desk'], ['Burchakli qora divan', 'black L-shaped corner sofa'],
  ['Sariq o‘rdakcha', 'yellow toy duck'], ['Qo‘g‘irchoq', 'doll'], ['Oq quyoncha', 'white toy rabbit'],
])('identifies the catalog item %s', (name, expected) => {
  expect(describePiece({ name })?.one).toBe(expected)
})

it('names the office and preserves the shop fabric and metal colours', () => {
  const prompt = buildRenderPrompt(scene({ roomType: 'ofis', furniture: [
    { name: 'Binafsha naqshli stul', category: 'stul' },
    { name: 'Mis rangli devor bra', category: 'lampa', placement: 'devor' },
    { name: 'Yoysimon ko‘k baxmal divan', category: 'divan' },
  ] }))
  expect(prompt).toContain('interior of an office')
  expect(prompt).toContain('purple patterned chair')
  expect(prompt).toContain('copper wall sconce')
  expect(prompt).toContain('curved blue velvet sofa')
})

it('keeps the tabletop and distinctive finishes in the free render description', () => {
  const furniture = [
    { name: 'Shisha asosli stol lampasi', onTable: true }, { name: 'Yog‘och romli klassik divan' },
    { name: 'Yoysimon ko‘k baxmal divan' }, { name: 'Binafsha naqshli stul' },
    { name: 'Gul shaklli bronza torsher' }, { name: 'Mis rangli devor bra' }, { name: 'To‘q sariq baxmal stul' },
  ]
  const prompt = buildRenderPrompt(scene({ furniture }))
  for (const part of ['glass-based table lamp on the tabletop', 'wood-framed sofa', 'curved blue velvet sofa',
    'purple patterned chair', 'flower-shaped', 'copper wall sconce', 'orange velvet chair']) expect(prompt).toContain(part)
})
