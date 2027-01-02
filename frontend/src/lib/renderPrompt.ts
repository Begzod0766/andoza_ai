/**
 * The render prompt, written from the Studio scene (spec 2026-12-12-render-quality-design.md, part 1).
 *
 * Without a prompt the backend asked the render service to describe the panorama itself
 * (`auto_prompt`), and that description reads panorama distortion as shape: "curved" was in 29
 * of 59 prod prompts and 23 renders bent straight furniture. It also dropped the room's own
 * chandeliers and let the service add rows of ceiling lights. The Studio knows exactly what is in
 * the room, so the prompt is written from that instead, in English (the service's language), and
 * sent as the user's prompt — which also skips the paid `auto_prompt` call.
 *
 * Order: room type, walls, floor, ceiling and its real fixtures, furniture, then fixed guards.
 * The render service's `/render/interior` takes no negative prompt (its OpenAPI, 2026-12-12: only
 * text-to-image and style-transfer do), so the guards close the prompt itself.
 */
import type { CatalogFurniture } from '@/lib/api'
import { ceilingDesign, resolveCeilingSettings } from '@/lib/ceilingDesigns'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'
import { lightType } from '@/lib/lightCatalog'
import { isHidden } from '@/lib/ownedItems'
import { shownFurniture } from '@/lib/shownFurniture'
import { isMade } from '@/lib/userShelf'
import type { TextureProfile } from '@/lib/textureColour'
import { guessRoomType, isRoomType } from '@/lib/roomType'
import { hasDaylight } from '@/lib/daylight'
import { resolveWallPanel, resolveWallCovering, type DesignState, type PlacedFurniture, type PlacedLight, type Wall, type WallCovering } from '@/store/types'

/** The backend's `_MAX_PROMPT_CHARS` (routers/render.py) and the textarea's maxLength. */
export const MAX_PROMPT_CHARS = 2000

/** Right after the room: with no word on light the service chose an evening mood, wall lights
 *  on and little daylight, and rooms came out dark (renders 2026-12-13). A mood the user wants
 *  is a relight of the finished render, so the first render is always the bright daytime one. */
export const PROMPT_LIGHTING = 'bright natural daylight from the windows, well-lit, bright and airy'

/** The same, for a room with no window or balcony door (lib/daylight): told "daylight from the
 *  windows", the service painted window-shaped sun patches on its walls (prod, 2026-12-21). */
export const PROMPT_LIGHTING_NO_DAYLIGHT = 'bright even indirect indoor illumination from existing sources only'

/** Added to the guards for a room with no window or balcony door. */
export const PROMPT_NO_DAYLIGHT_GUARD = 'no windows, no sunlight patches on the walls or floor'

/** Always last: what the service kept getting wrong (render review 2026-12-12). */
export const PROMPT_GUARDS =
  'straight walls and straight furniture edges as in the image, keep the exact furniture and fixtures shown, '
  + 'copy the source panorama exactly, preserve each wallpaper motif, colour, repeat size and orientation on its own wall, '
  + 'retain the floor texture and joints, trims, panels, doors and handles, '
  + 'match every object and fitting in shape, size, material, colour, position and quantity, '
  + 'preserve blank ceiling areas, never move, remove or duplicate objects, '
  + 'no added furniture, no added lights, no added appliances, no ceiling fan'

/** One piece in the room, as the prompt needs it. */
export interface PromptPiece {
  /** The catalogue's (Uzbek) name, which says what the piece is: categories are too coarse. */
  name: string
  category?: string | null
  placement?: 'pol' | 'devor' | 'shift' | null
  onCeiling?: boolean
  onTable?: boolean
  colorOverrides?: Record<string, string>
  /** Kitchen set length, cm. */
  lengthCm?: number
  /** Built on /mebel: cabinets, and the name is the user's own. */
  made?: boolean
}

export interface PromptScene {
  roomType?: string | null
  roomName?: string
  walls: Wall[]
  designState: DesignState
  furniture: PromptPiece[]
  lights: Pick<PlacedLight, 'type' | 'xMm' | 'zMm' | 'wallId' | 'wallHM' | 'rotation' | 'dropM' | 'off'>[]
  /** The average colour of each photo covering (texture url → hex), sampled from the image
   *  (`lib/textureColour`). A papered wall's own `color` is a white tint, so without this the
   *  prompt said only "wallpaper" and the service picked dark grey paper (renders 2026-12-13). */
  textureColours?: Record<string, string>
  /** What each photo covering looks like (texture url → ground, drawing colours, contrast), read
   *  from its photo (`lib/textureColour`): «beige wallpaper» let the service invent another paper
   *  (render 2026-12-19). Wins over `textureColours`. */
  textureProfiles?: Record<string, TextureProfile>
}

// ─── Words ────────────────────────────────────────────────────────────────────

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const countWord = (n: number) => NUMBER_WORDS[n] ?? String(n)

/** "2 straight sofas": the count, then the singular or plural phrase. */
function counted(n: number, one: string, many: string): string {
  return `${countWord(n)} ${n === 1 ? one : many}`
}

/** Plural of the phrase's head noun, which is its last word unless the phrase says "x of y". */
export function pluralize(phrase: string): string {
  const of = phrase.indexOf(' of ')
  if (of > 0) return pluralize(phrase.slice(0, of)) + phrase.slice(of)
  const m = /^(.*?)(\S+)$/.exec(phrase)
  if (!m) return phrase
  const [, head, word] = m
  if (/(s|sh|ch|x|z)$/.test(word)) return `${head}${word}es`
  if (/[^aeiou]y$/.test(word)) return `${head}${word.slice(0, -1)}ies`
  return `${head}${word}s`
}

const ROOM_WORDS: Record<string, string> = {
  mehmonxona: 'living room', yotoqxona: 'bedroom', bolalar: "children's bedroom", oshxona: 'kitchen',
  kabinet: 'home study', hammom: 'bathroom', balkon: 'balcony', dahliz: 'hallway', ofis: 'office', sinf: 'classroom',
}

/**
 * A plain colour word for a hex colour. Hand-tuned bands on lightness and saturation for the
 * neutrals (most walls), then hue — "olive green" beats "#6D6A41" for the service, and a named
 * shade it can match beats a precise one it cannot.
 */
export function colourWord(hex: string | null | undefined): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? '').trim())
  if (!m) return null
  const h6 = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]
  const r = parseInt(h6.slice(0, 2), 16) / 255
  const g = parseInt(h6.slice(2, 4), 16) / 255
  const b = parseInt(h6.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let hue = 0
  if (d > 0) {
    if (max === r) hue = 60 * (((g - b) / d) % 6)
    else if (max === g) hue = 60 * ((b - r) / d + 2)
    else hue = 60 * ((r - g) / d + 4)
  }
  if (hue < 0) hue += 360
  const warm = hue >= 15 && hue < 70

  // Near-neutrals.
  if (s < 0.12 || d < 0.06) {
    if (l > 0.93) return warm && d > 0.01 ? 'warm white' : 'white'
    if (l > 0.82) return warm && d > 0.02 ? 'off-white' : 'light grey'
    if (l > 0.6) return 'light grey'
    if (l > 0.38) return 'grey'
    if (l > 0.18) return 'dark grey'
    return 'black'
  }
  if (l > 0.94) return 'white'
  if (l < 0.1) return 'black'
  // Warm but nearly grey: «beige» made the service paint a yellow wall (render 2026-12-19, paper
  // #d1ccc1 came out at 3× its saturation). Pale is warm light grey, mid is taupe.
  if (warm && s < 0.2 && l > 0.75) return 'warm light grey'
  if (warm && s < 0.25 && l > 0.45) return 'taupe'
  // Pale warm tones read as cream / beige rather than as a hue.
  if (warm && l > 0.78) return s < 0.45 ? 'beige' : 'cream'
  if (warm && l > 0.6 && s < 0.35) return 'beige'

  const dark = l < 0.3
  const light = l > 0.72
  const shade = (name: string) => (dark ? `dark ${name}` : light ? `light ${name}` : name)
  if (hue < 15 || hue >= 345) return l < 0.45 && s < 0.6 ? 'burgundy' : light ? 'pink' : 'red'
  if (hue < 40) {
    if (l < 0.5) return s < 0.75 ? (l < 0.35 ? 'dark brown' : 'terracotta brown') : 'rust'
    return light ? 'peach' : 'orange'
  }
  if (hue < 70) {
    if (l < 0.45) return s < 0.5 ? 'olive' : 'mustard'
    return s < 0.4 ? 'sand' : 'yellow'
  }
  if (hue < 90) return l < 0.5 ? 'olive green' : 'lime green'
  if (hue < 160) return s < 0.25 ? 'sage green' : shade('green')
  if (hue < 200) return shade('teal')
  if (hue < 250) return dark ? 'navy blue' : shade('blue')
  if (hue < 290) return shade('purple')
  return light ? 'pink' : 'magenta'
}

// ─── Furniture ────────────────────────────────────────────────────────────────

type Shape = 'straight' | 'rect' | 'none'
type Kind = 'furniture' | 'light' | 'rug'
interface Noun { re: RegExp; one: string; many?: string; shape: Shape; kind?: Kind }

/**
 * What a catalogue name is, in English. First match wins, so the specific forms come before the
 * general ones ("burchak(?:li)?(?: \w+)? divan" before "divan", "TV tumba" before "televizor"). Names are the
 * prod catalogue's (2026-12-12): Uzbek, often with a brand or model code.
 */
const NOUNS: Noun[] = [
  // Lights.
  { re: /qandil|chandelier|люстр/, one: 'chandelier', shape: 'none', kind: 'light' },
  { re: /\bbra\b|sconce|бра/, one: 'wall sconce', shape: 'none', kind: 'light' },
  { re: /torsher|floor lamp|торшер/, one: 'floor lamp', shape: 'none', kind: 'light' },
  { re: /stol lampa|table lamp|настольн/, one: 'table lamp', shape: 'none', kind: 'light' },
  { re: /osma chiroq|pendant/, one: 'pendant light', shape: 'none', kind: 'light' },
  { re: /led panel/, one: 'LED panel light', shape: 'none', kind: 'light' },
  { re: /plafon|akril led|chiroq/, one: 'ceiling light', shape: 'none', kind: 'light' },
  // Rugs lie flat: a word in the prompt, never an obstacle for the camera.
  { re: /gilam|rug|carpet|ков[её]р|ковр/, one: 'rug', shape: 'rect', kind: 'rug' },
  // Kitchen.
  { re: /oshxona\s+(?:to.?plami|garnituri)|kitchen\s+(?:set|unit)|гарнитур/, one: 'straight run of kitchen cabinets with a countertop', many: 'straight runs of kitchen cabinets with countertops', shape: 'none' },
  { re: /orol vityajka/, one: 'island range hood', shape: 'none' },
  { re: /vityajka/, one: 'range hood', shape: 'none' },
  { re: /oshxona rakovina|moyka/, one: 'kitchen sink', shape: 'none' },
  { re: /mikroto.?lqin/, one: 'microwave', shape: 'none' },
  { re: /plita/, one: 'cooker', shape: 'none' },
  { re: /duxovka/, one: 'built-in oven', shape: 'none' },
  { re: /muzlatgich|sovutgich|sovutkich|xolodilnik|fridge|refrigerator/, one: 'fridge', shape: 'none' },
  { re: /oshxona bufeti|bufet/, one: 'kitchen sideboard', shape: 'straight' },
  { re: /osma shkaf/, one: 'wall cabinet', shape: 'straight' },
  // Bathroom.
  { re: /unitaz|toilet/, one: 'toilet', shape: 'none' },
  { re: /\bbide\b|bidet/, one: 'bidet', shape: 'none' },
  { re: /vanna|bathtub/, one: 'bathtub', shape: 'rect' },
  { re: /\bdush\b|shower/, one: 'glass shower enclosure', shape: 'rect' },
  { re: /rakovina|sink|washbasin/, one: 'washbasin', shape: 'none' },
  { re: /kir yuvish|washing machine/, one: 'washing machine', shape: 'none' },
  { re: /oynali shkafcha/, one: 'mirrored bathroom cabinet', shape: 'straight' },
  // Other appliances.
  { re: /konditsioner/, one: 'wall-mounted air conditioner', shape: 'none' },
  { re: /tv tumba|tumba(?!ch|li)/, one: 'TV stand', shape: 'straight' },
  { re: /televizor|\btv\b/, one: 'flat-screen TV', shape: 'none' },
  { re: /trelyaj/, one: 'dressing table with a mirror', many: 'dressing tables with mirrors', shape: 'none' },
  { re: /ko.?zgu|mirror/, one: 'mirror', shape: 'rect' },
  // Seating.
  { re: /p shaklidagi divan/, one: 'U-shaped sofa', shape: 'straight' },
  { re: /burchak(?:li)?(?: \w+)? divan/, one: 'L-shaped corner sofa', shape: 'straight' },
  { re: /modulli divan/, one: 'modular sofa', shape: 'straight' },
  { re: /kreslo-krovat/, one: 'chair bed', shape: 'straight' },
  { re: /bir kishilik divan/, one: 'single-seat sofa', shape: 'straight' },
  { re: /divan|sofa/, one: 'sofa', shape: 'straight' },
  { re: /tebranma kreslo/, one: 'rocking armchair', shape: 'none' },
  { re: /reklayner/, one: 'recliner armchair', shape: 'none' },
  { re: /kreslo|armchair|кресл|kursi/, one: 'armchair', shape: 'none' },
  { re: /\bpuf\b|pouf/, one: 'pouf', shape: 'none' },
  // Beds.
  { re: /ikki qavatli/, one: 'bunk bed', shape: 'rect' },
  { re: /bolalar karavot/, one: "child's bed", many: "children's beds", shape: 'rect' },
  { re: /ikki kishilik karavot/, one: 'double bed', shape: 'rect' },
  { re: /karavot|bed/, one: 'bed', shape: 'rect' },
  // Toys.
  { re: /o.?rdakcha/, one: 'toy duck', shape: 'none' },
  { re: /qo.?g.?irchoq/, one: 'doll', shape: 'none' },
  { re: /quyoncha/, one: 'toy rabbit', shape: 'none' },
  // Tables.
  { re: /burchakli ish stoli/, one: 'L-shaped desk', shape: 'none' },
  { re: /jurnal|kofe|coffee/, one: 'coffee table', shape: 'rect' },
  { re: /\bish stoli|yozuv|parta|desk/, one: 'desk', shape: 'rect' },
  { re: /muzokara/, one: 'meeting table', shape: 'rect' },
  { re: /ovqatlanish stoli|oshxona stoli|dining table/, one: 'dining table', shape: 'rect' },
  { re: /\bish joyi/, one: 'workstation desk', shape: 'rect' },
  { re: /stol va stul/, one: 'table with chairs', many: 'tables with chairs', shape: 'rect' },
  { re: /stol|table/, one: 'table', shape: 'rect' },
  // Chairs.
  { re: /bolalar stul/, one: "child's chair", many: "children's chairs", shape: 'none' },
  { re: /ovqatlanish stul|oshxona stul/, one: 'dining chair', shape: 'none' },
  { re: /stul|chair/, one: 'chair', shape: 'none' },
  // Storage.
  { re: /kiyim shkaf|garderob|wardrobe/, one: 'wardrobe', shape: 'straight' },
  { re: /kitob shkaf|kitob javon|bookcase/, one: 'bookcase', shape: 'straight' },
  { re: /stellaj|javon|shelv/, one: 'open shelving unit', shape: 'straight' },
  { re: /komod/, one: 'chest of drawers', many: 'chests of drawers', shape: 'straight' },
  { re: /tumbochka/, one: 'nightstand', shape: 'straight' },
  { re: /yo.?lak mebeli|dahliz shkaf/, one: 'hallway cabinet', shape: 'straight' },
  { re: /shkaf|cabinet/, one: 'cabinet', shape: 'straight' },
]

/** A category's noun when the name matched nothing. `boshqa` ("other") has none: an unnamed piece
 *  is left out rather than guessed at — a wrong guess is how a cabinet became a shower. */
const CATEGORY_NOUN: Record<string, Noun> = {
  divan: { re: /$^/, one: 'sofa', shape: 'straight' },
  stol: { re: /$^/, one: 'table', shape: 'rect' },
  stul: { re: /$^/, one: 'chair', shape: 'none' },
  karavot: { re: /$^/, one: 'bed', shape: 'rect' },
  shkaf: { re: /$^/, one: 'cabinet', shape: 'straight' },
  lampa: { re: /$^/, one: 'lamp', shape: 'none', kind: 'light' },
}

/** A catalogue piece that really is curved or round keeps that word; everything else is straight. */
const ROUND = /dumaloq|yumaloq|\bshar\b|\bmoon\b|lunar|bubble|\bround\b|круг/
const OVAL = /\boval|ovale/
const CURVED = /egri|yoysimon|curved|радиус/

/** Colour and material words in a name (Uzbek, Russian, English). Order matters: "to'q sariq" before "sariq". */
const NAME_COLOURS: Array<[RegExp, string]> = [
  [/to.?q sariq|orange/, 'orange'], [/\boq\b|white|бел/, 'white'], [/qora|black|чёрн|черн/, 'black'],
  [/kulrang|gr[ae]y|сер/, 'grey'], [/jigarrang|brown|walnut|коричн/, 'brown'], [/sutrang|qaymoq|milky|cream/, 'cream'],
  [/beige|bejev|бежев/, 'beige'], [/ko.?k\b|blue|син|голуб/, 'blue'], [/yashil|green|pista/, 'green'],
  [/qizil|\bred\b|красн/, 'red'], [/pushti|pink|розов/, 'pink'], [/sariq|yellow|жёлт|желт/, 'yellow'],
  [/binafsha|purple|фиолет/, 'purple'], [/mis rangli|copper|медн/, 'copper'],
  [/xaki|khaki/, 'khaki'], [/gold|oltin/, 'gold'], [/bronza|bronze/, 'bronze'], [/xrom|chrome/, 'chrome'],
]
const NAME_MATERIALS: Array<[RegExp, string]> = [
  [/yog.?och|wood|\bdub\b|oak/, 'wooden'], [/po.?lat|steel/, 'steel'], [/\bshisha\b|glass/, 'glass'],
  [/marmar|marble/, 'marble'], [/metall/, 'metal'], [/velvet|baxmal/, 'velvet'],
]

interface Described { kind: Kind; one: string; many: string; ceiling: boolean }

/** What a piece is, as words; null for a piece the prompt is better without. */
export function describePiece(p: PromptPiece): Described | null {
  const name = p.made ? '' : (p.name ?? '').toLowerCase()
  const noun = p.made ? CATEGORY_NOUN.shkaf : NOUNS.find((n) => n.re.test(name)) ?? CATEGORY_NOUN[p.category ?? '']
  if (!noun) return null
  const kind: Kind = noun.kind ?? (p.category === 'lampa' ? 'light' : 'furniture')

  // Shape first: a round piece says so, a straight-edged one says so too, so the service stops
  // reading the panorama's bend as the furniture's.
  let shape = ''
  if (ROUND.test(name)) shape = 'round'
  else if (OVAL.test(name)) shape = 'oval'
  else if (CURVED.test(name)) shape = 'curved'
  // "straight L-shaped corner sofa" reads oddly: L- and U-shaped already say straight runs.
  else if (noun.shape === 'straight' && !/^straight|shaped/.test(noun.one)) shape = 'straight'
  else if (noun.shape === 'rect') shape = 'rectangular'

  const override = p.colorOverrides?.['*'] ?? Object.values(p.colorOverrides ?? {})[0]
  const colour = colourWord(override) ?? NAME_COLOURS.find(([re]) => re.test(name))?.[1] ?? ''
  const material = NAME_MATERIALS.find(([re]) => re.test(name))?.[1] ?? ''
  const detail = /naqshli|patterned/.test(name) ? 'patterned' : /gul shaklli/.test(name) ? 'flower-shaped' : ''
  const finish = /yog.?och rom/.test(name) ? 'wood-framed' : /shisha asos/.test(name) ? 'glass-based' : material
  const adjectives = [shape, colour, detail, finish === colour ? '' : finish].filter(Boolean)
  const lead = adjectives.join(' ')
  const one = [lead, noun.one].filter(Boolean).join(' ')
  const many = [lead, noun.many ?? pluralize(noun.one)].filter(Boolean).join(' ')
  const ceiling = kind === 'light' && (!!p.onCeiling || p.placement === 'shift'
    || /chandelier|pendant|ceiling|panel/.test(noun.one))
  return p.onTable ? { kind, one: one + ' on the tabletop', many: many + ' on tabletops', ceiling: false } : { kind, one, many, ceiling }
}

// ─── Surfaces ─────────────────────────────────────────────────────────────────

/** Below this luminance spread (0–255, on a 256 px sample) a paper reads as plain; from the
 *  second on its drawing is distinct. Prod papers 2026-12-19: Elpe 5.6, Anjan 7.9, Buxoro 10.7, Begi 18.3. */
const PLAIN_STD = 4
const DISTINCT_STD = 12

/** «warm light grey wallpaper with a subtle taupe and off-white pattern», from the photo. */
function paperWords(p: TextureProfile): string {
  const base = colourWord(p.base) ?? ''
  const accents = (p.accents ?? []).map(colourWord).filter(w => w && w !== base)
  if (p.std < PLAIN_STD && !accents.length) return `plain ${base} wallpaper`.replace(/\s+/g, ' ')
  const inks = [...new Set([...accents, colourWord(p.dark), colourWord(p.light)])].filter((w): w is string => !!w && w !== base)
  const strength = p.std < DISTINCT_STD ? 'subtle' : 'distinct'
  return `${base} wallpaper with a ${strength} ${inks.length ? inks.join(' and ') : 'tone-on-tone'} pattern`.trim()
}

function wallWords(c: WallCovering, textureColours?: Record<string, string>, textureProfiles?: Record<string, TextureProfile>): string {
  switch (c.kind) {
    case 'plaster': return 'bare grey plaster'
    case 'paint': return `painted ${colourWord(c.color) ?? 'white'}`
    case 'oboy': {
      const base = colourWord(c.baseColor)
      return `${base ? `${base} ` : ''}patterned wallpaper`
    }
    case 'texture': {
      const own = colourWord(c.color)
      const profile = textureProfiles?.[c.url]
      // A white tint says nothing about the paper; its photo does.
      const sampled = colourWord(profile?.base ?? textureColours?.[c.url])
      const tint = own && own !== 'white' ? own : sampled ?? own
      if (c.finish === 'tile') {
        const tiles = `${tint && tint !== 'white' ? `${tint} ` : ''}glazed tiles`
        const above = c.tileHeightMm && c.tileHeightMm > 0 ? colourWord(c.aboveColor ?? '#ffffff') : null
        return above ? `${tiles} to ${(c.tileHeightMm! / 1000).toFixed(1)} m with ${above} paint above` : tiles
      }
      if (profile && !(own && own !== 'white')) return paperWords(profile)
      return `${tint && (tint !== 'white' || sampled) ? `${tint} ` : ''}wallpaper`
    }
  }
}

/** "walls painted warm white, one wall painted olive green, one wall with wallpaper". */
function wallsPhrase(walls: Wall[], ds: DesignState, textureColours?: Record<string, string>, textureProfiles?: Record<string, TextureProfile>): string {
  const ids = walls.length ? walls.map((w) => w.id) : ['ALL']
  const groups = new Map<string, number>()
  for (const id of ids) {
    const panel = resolveWallPanel(ds.wallPanels, id)
    let words = wallWords(resolveWallCovering(ds.wallCoverings, id), textureColours, textureProfiles)
    if (panel?.enabled) {
      const orientation = panel.rotation === 90 ? 'horizontal' : 'vertical'
      words += ` and ${orientation} ${colourWord(panel.color) ?? ''} decorative wall panels`
    }
    groups.set(words, (groups.get(words) ?? 0) + 1)
  }
  const sorted = [...groups.entries()].sort((a, b) => b[1] - a[1])
  const verb = (w: string) => (w.startsWith('painted') ? w : `with ${w}`)
  const [main, ...rest] = sorted
  const parts = [`${rest.length ? '' : 'all '}walls ${verb(main[0])}`.trim()]
  for (const [words, n] of rest) parts.push(`${counted(n, 'wall', 'walls')} ${verb(words)}`)

  const trim = (name: string, state: DesignState['skirting']) =>
    [colourWord(state?.color), state?.id === 'tekis' ? 'plain' : '', name,
      state?.heightMm ? `${state.heightMm} mm high` : ''].filter(Boolean).join(' ')
  parts.push(ds.skirting === null ? 'no skirting' : trim('skirting board', ds.skirting))
  parts.push(ds.cornice ? trim('ceiling cornice', ds.cornice) : 'no cornice')
  for (const b of ds.backsplashes ?? []) {
    const c = colourWord(b.color)
    parts.push(`${c ? `${c} ` : ''}${b.material === 'skinali' ? 'glass' : 'tile'} kitchen backsplash`)
  }
  const radiators = ds.radiators?.length ?? 0
  if (radiators) parts.push(counted(radiators, 'white panel radiator', 'white panel radiators'))
  return parts.join(', ')
}

const PATTERN_WORDS: Record<string, string> = {
  herringbone: 'herringbone', double_herringbone: 'double herringbone', chevron: 'chevron',
  wood_strip: 'straight plank', brick_bond: 'brick-bond', stake_bond: 'stacked',
}
const FLOOR_WORDS: Record<string, string> = {
  parquet: 'wooden parquet floor', laminate: 'wood laminate floor', tile: 'large-format tile floor', concrete: 'polished concrete floor',
}

function floorImage(ds: DesignState) {
  return ds.floorPattern ? ds.floorPattern.settings?.textureUrl : ds.floorTexture
}

function floorPhrase(ds: DesignState, profiles: PromptScene['textureProfiles']): string {
  // Never picked: the Studio draws a plain placeholder, not planks (designState.floorConfigured).
  if (!ds.floorPattern && !ds.floorTexture && ds.floorConfigured === false) return 'plain neutral floor'
  const url = floorImage(ds)
  const colour = (url && colourWord(profiles?.[url]?.base)) || colourWord(ds.floorPattern?.settings?.baseColor)
  const base = [colour, FLOOR_WORDS[ds.floorType] ?? 'floor'].filter(Boolean).join(' ')
  const pattern = ds.floorPattern?.id ? PATTERN_WORDS[ds.floorPattern.id] : undefined
  return pattern ? `${pattern} ${base}` : base
}

const CEILING_WORDS: Record<string, string> = {
  flat: 'flat ceiling', double_layer: 'two-level drop ceiling', floating: 'floating ceiling with a shadow gap',
  border: 'drop ceiling with a perimeter border', non_drop: 'plain flat ceiling', recessed: 'recessed tray ceiling',
  stretch: 'stretch ceiling',
}

const LIGHT_WORDS: Record<string, string> = {
  pendant: 'pendant light', chandelier: 'chandelier', ceiling: 'flush ceiling light', downlight: 'recessed downlight',
  spotlight: 'ceiling spotlight', ies: 'ceiling spotlight', led_panel: 'LED panel light', led_linear: 'linear LED light',
  track: 'track light', led_track: 'LED track light', bra: 'wall sconce', bath: 'wall-mounted linear light',
  floor_lamp: 'floor lamp',
}

/** A light's words in this room: the `bath` fixture is a wall light bar, and only in a bathroom is
 *  it the vanity light — «bathroom ceiling light» in a living room drew a ceiling lamp (2026-12-19). */
function lightWord(type: string, room: string | null): string {
  if (type === 'bath' && room === 'hammom') return 'wall-mounted bathroom vanity light'
  return LIGHT_WORDS[type] ?? 'ceiling light'
}

/** On the ceiling (hung, sunk in or on a rail), by the catalogue's own mount, not a hand list. */
function onCeiling(type: string): boolean {
  return lightType(type).mount !== 'wall' && lightType(type).mount !== 'floor'
}

/** Counts in first-seen order: "two chandeliers, one pendant light". */
function tally(items: Array<{ one: string; many: string }>): string[] {
  const order: string[] = []
  const map = new Map<string, { one: string; many: string; n: number }>()
  for (const it of items) {
    const seen = map.get(it.one)
    if (seen) seen.n++
    else { map.set(it.one, { ...it, n: 1 }); order.push(it.one) }
  }
  return order.map((k) => { const e = map.get(k)!; return counted(e.n, e.one, e.many) })
}

function listPhrase(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/** Two lights of one type in one spot are one fixture to look at (a doubled click). */
function distinctLights(lights: PromptScene['lights']): PromptScene['lights'] {
  const out: PromptScene['lights'] = []
  for (const l of lights) {
    const dup = out.some((o) => (o.type ?? 'ceiling') === (l.type ?? 'ceiling')
      && o.xMm === l.xMm && o.zMm === l.zMm && o.wallId === l.wallId
      && o.wallHM === l.wallHM && o.rotation === l.rotation && o.dropM === l.dropM)
    if (!dup) out.push(l)
  }
  return out
}

// ─── The prompt ───────────────────────────────────────────────────────────────

/** English prompt for the render service, from the Studio scene. Always under MAX_PROMPT_CHARS. */
export function buildRenderPrompt(scene: PromptScene): string {
  const ds = scene.designState
  const type = (isRoomType(scene.roomType) ? scene.roomType : null) ?? guessRoomType(scene.roomName ?? '')
  // A legacy room name can survive a complete redesign. Do not invite
  // bathroom fixtures into a furnished lounge, even if a basin remains.
  const mixedUse = type === 'hammom' && scene.furniture.some(f => /divan|sofa|karavot|coffee table|jurnal stoli/i.test(f.name))
  const room = (!mixedUse && type && ROOM_WORDS[type]) || 'room'

  const pieces = scene.furniture.map(describePiece).filter((d): d is Described => !!d)
  const furniture = pieces.filter((d) => d.kind !== 'light')
  const catalogLights = pieces.filter((d) => d.kind === 'light')

  const lights = distinctLights(scene.lights).map((l) => {
    const word = (l.off ? 'unlit ' : '') + lightWord(l.type ?? 'ceiling', mixedUse ? null : type)
    return { one: word, many: pluralize(word), ceiling: onCeiling(l.type ?? 'ceiling') }
  })
  const ceilingLights = [...lights.filter((l) => l.ceiling), ...catalogLights.filter((l) => l.ceiling)]
  const otherLights = [...lights.filter((l) => !l.ceiling), ...catalogLights.filter((l) => !l.ceiling)]

  const design = ceilingDesign(ds.ceiling?.design)
  const settings = resolveCeilingSettings(design, ds.ceiling?.settings)
  const ceilingColour = colourWord(settings.color) ?? 'white'
  const glossy = design.id === 'stretch' && settings.finish === 'glossy' ? 'glossy ' : ''
  const strip = design.uses.includes('strip') && settings.strip ? ' with a concealed perimeter LED strip (edge glow only)' : ''
  const fixtures = ceilingLights.length
    ? ` with only ${listPhrase(tally(ceilingLights))}`
    : ' with no light fixtures'
  const ceiling = `${ceilingColour} ${glossy}${CEILING_WORDS[design.id] ?? 'ceiling'}${strip}${fixtures}`

  const daylight = hasDaylight(scene.walls)
  const head = [
    `photorealistic interior of ${room === 'office' ? 'an' : 'a'} ${room}`,
    daylight ? PROMPT_LIGHTING : PROMPT_LIGHTING_NO_DAYLIGHT,
    wallsPhrase(scene.walls, ds, scene.textureColours, scene.textureProfiles),
    floorPhrase(ds, scene.textureProfiles),
    ceiling,
    ...(otherLights.length ? [listPhrase(tally(otherLights))] : []),
  ]
  const openings = openingsPhrase(scene.walls)
  if (openings) head.push(openings)

  const items = tally(furniture)
  const unknown = scene.furniture.length - pieces.length
  if (unknown) items.push(counted(unknown, 'other object as pictured', 'other objects as pictured'))
  if (!items.length) items.push('empty room with no furniture')
  const tail = daylight ? PROMPT_GUARDS : `${PROMPT_GUARDS}, ${PROMPT_NO_DAYLIGHT_GUARD}`

  // The furniture list is what grows; drop from its end until the whole fits. Every other part
  // is a fixed handful of words.
  if ([...head, tail].join(', ').length > MAX_PROMPT_CHARS) {
    head[2] = 'keep each wall finish exactly as pictured'
  }
  let kept = items.length
  const compose = () => [...head, ...items.slice(0, kept), tail].join(', ')
  let out = compose()
  while (out.length > MAX_PROMPT_CHARS && kept > 0) { kept--; out = compose() }
  if (out.length <= MAX_PROMPT_CHARS) return out
  return `${out.slice(0, MAX_PROMPT_CHARS - tail.length - 2)}, ${tail}`
}

/** "one window and two doors" — so the service neither walls up a window nor adds one. */
function openingsPhrase(walls: Wall[]): string {
  let windows = 0
  let doors = 0
  let balconies = 0
  let passages = 0
  let customLeaf = false
  for (const w of walls) for (const e of w.elements ?? []) {
    if (e.type === 'deraza') windows++
    else if (e.type === 'balkon') balconies++
    else if (e.type === 'eshik') {
      if (e.doorKind === 'opening') passages++
      else {
        doors++
        if (e.styleId?.startsWith('glb:')) customLeaf = true
      }
    }
  }
  const parts = [
    ...(windows ? [counted(windows, 'window', 'windows')] : []),
    ...(doors ? [counted(doors, 'door', 'doors')] : []),
    ...(balconies ? [counted(balconies, 'glazed balcony door', 'glazed balcony doors')] : []),
    ...(passages ? [counted(passages, 'open passage without a door', 'open passages without doors')] : []),
  ]
  return listPhrase(parts) + (customLeaf ? ', preserve visible door leaf designs, glazing, handle sides and opening angles' : '')
}

// ─── From the store ───────────────────────────────────────────────────────────

/** The prompt's scene from the room store's state (pass `useRoomStore.getState()`). */
export function promptSceneFromStore(
  s: {
    geometry: { walls: Wall[] }
    designState: DesignState
    furniture: PlacedFurniture[]
    emptyMade?: string[]
    lights: PlacedLight[]
    catalogFurniture: CatalogFurniture[]
    userFurniture?: Array<{ id: string; name: string; category?: string; placement?: 'pol' | 'devor' | 'shift'; mebelPart?: string }>
  },
  room: { roomType?: string | null; roomName?: string },
): PromptScene {
  const furniture: PromptPiece[] = shownFurniture({ furniture: s.furniture, emptyMade: s.emptyMade ?? [] }).filter((f) => !isHidden(f)).map((f) => {
    const row = s.catalogFurniture.find((c) => c.id === f.furniture_id)
    const user = s.userFurniture?.find((e) => e.id === f.furniture_id)
    const builtIn = FURNITURE_CATALOG.find((e) => e.id === f.furniture_id)
    return {
      name: row?.name_uz ?? user?.name ?? builtIn?.name ?? f.name ?? '',
      category: row?.category ?? user?.category ?? builtIn?.category ?? null,
      placement: row?.placement ?? user?.placement ?? null,
      onCeiling: f.onCeiling,
      ...(f.tabletop ? { onTable: true } : {}),
      colorOverrides: f.colorOverrides,
      lengthCm: f.lengthCm,
      ...(isMade(user) ? { made: true } : {}),
    }
  })
  return {
    roomType: room.roomType ?? null,
    roomName: room.roomName,
    walls: s.geometry.walls,
    designState: s.designState,
    furniture,
    lights: s.lights,
  }
}

/** The photo coverings on the room's walls, whose colour the prompt wants (`textureColours`). */
export function textureUrls(scene: PromptScene): string[] {
  const ids = scene.walls.length ? scene.walls.map((w) => w.id) : ['ALL']
  const urls = ids
    .map((id) => resolveWallCovering(scene.designState.wallCoverings, id))
    .flatMap((c) => (c.kind === 'texture' && c.url ? [c.url] : []))
  const ds = scene.designState
  const image = floorImage(ds)
  if (image) urls.push(image)
  return [...new Set(urls)]
}

/** Whether the room holds any piece of furniture (lights and rugs aside) — the render sheet warns
 *  before an empty room is rendered (spec part 3). */
export function hasFurniture(scene: PromptScene): boolean {
  return scene.furniture.some((p) => describePiece(p)?.kind === 'furniture' || (p.name && !describePiece(p)))
}
