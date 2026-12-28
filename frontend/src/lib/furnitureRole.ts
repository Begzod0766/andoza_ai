/**
 * What a piece of furniture is FOR. The studio lays pieces out by role (a sofa with a coffee table
 * in front, chairs around the dining table...), grouped lounge / dining / sleep / work / storage /
 * extra. Mirrors `infer_role` in backend/app/services/ai_designer.py: keep the two in step.
 */

export type FurnitureRole =
  | 'sofa' | 'armchair' | 'coffee_table' | 'tv_unit'
  | 'dining_table' | 'dining_chair'
  | 'bed' | 'nightstand'
  | 'desk' | 'desk_chair'
  | 'wardrobe' | 'shelf'
  | 'decor' | 'rug'
  | 'bathtub' | 'sink' | 'toilet' | 'shower' | 'bidet'
  | 'kitchen_set'

export type GroupId = 'lounge' | 'dining' | 'sleep' | 'work' | 'storage' | 'extra' | 'plumbing'

export const ROLE_GROUP: Record<FurnitureRole, GroupId> = {
  sofa: 'lounge', armchair: 'lounge', coffee_table: 'lounge', tv_unit: 'lounge',
  dining_table: 'dining', dining_chair: 'dining',
  bed: 'sleep', nightstand: 'sleep',
  desk: 'work', desk_chair: 'work',
  wardrobe: 'storage', shelf: 'storage',
  decor: 'extra', rug: 'extra',
  bathtub: 'plumbing', sink: 'plumbing', toilet: 'plumbing', shower: 'plumbing', bidet: 'plumbing',
  // Made to measure along a wall, priced per running metre (prod e2e 2026-11-18).
  kitchen_set: 'storage',
}

/**
 * A kitchen set (kitchen QA 2026-11-18): its cabinets hold the kitchen sink, so the sink stands on its
 * wall and inside it rather than clear of it.
 */
export const KITCHEN_SET_NAME = /oshxona\s+(?:to.?plami|garnituri)|кухонн\S*\s+гарнитур|(?<![а-яё])гарнитур|kitchen\s+(?:set|unit)/i
export const isKitchenSet = (name: string | null | undefined): boolean => !!name && KITCHEN_SET_NAME.test(name)

export function isRole(v: unknown): v is FurnitureRole {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(ROLE_GROUP, v)
}

// Name rules, first match wins; Latin, Uzbek and Russian names. Cyrillic "тв" is matched with
// lookarounds, not \b: JavaScript's \b knows only ASCII letters. "tumbochka" is a bedside table, so it must not reach "tumba" (a TV stand).
// "ish" must start a word: "ovqatlanish stuli" is a dining chair, not a desk chair.
// A Russian name that is just "Стол <model>" is an office shop's desk: a dining table says
// "обеденный" or "кухонный", and "Стол-книжка" / "Стол-трансформер" are folding tables.
// Plumbing fixtures first: the shop files them under "boshqa", and "Ванна" must reach no later rule.
// Only the word itself ("ванна", not "ванной"): a "Шкаф для ванной" is a cabinet.
const ROLE_BY_NAME: Array<[RegExp, FurnitureRole]> = [
  // A whole kitchen set first (isKitchenSet; mirrors KITCHEN_SET_NAME in ai_designer.py): its name may say
  // "moyka" or "shkaf", and it is neither a sink nor a wardrobe.
  [KITCHEN_SET_NAME, 'kitchen_set'],
  [/^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:(?<![а-яё])ванна(?![а-яё])|\bvanna\b(?!\s+xona)|bathtub)/i, 'bathtub'],
  [/^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:rakovina|umivalnik|moyka|раковин|умывальник|мойк|\bsink\b|washbasin)/i, 'sink'],
  [/^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:unitaz|унитаз|\btoilet\b|\bwc\b)/i, 'toilet'],
  [/^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:\bdush(?!anba)|(?<![а-яё])душ(?!ист)|shower)/i, 'shower'],
  [/^(?!.*(?:shkaf|шкаф|cabinet|tumb|тумб|polka|полк|javon|oyna|зеркал|mirror|parda|штор|curtain|gilam|коврик|qopqo|крышк|[её]ршик|brush|holder|держател|boshi|лейк)).*(?:\bbide\b|(?<![а-яё])биде(?![а-яё])|bidet)/i, 'bidet'],
  [/gilam|rug|carpet|kovrolin|ков[её]р|ковр|палас/i, 'rug'],
  [/jurnal|kofe|coffee|журнальн|кофейн/i, 'coffee_table'],
  [/tumbochka|nightstand|prikrovat|тумбочк|прикроватн/i, 'nightstand'],
  [/\btv\b|televizor|tumba|(?<![а-яё])тв(?![а-яё])|телевизор|тумб/i, 'tv_unit'],
  [/\bish stuli|ofis stuli|kompyuter stuli|kreslo-kompyuter|office chair|desk chair|(офисн|компьютерн)\S*\s+(стул|кресл)/i, 'desk_chair'],
  [/yozuv|kompyuter|desk|\bish stoli|(компьютерн|письменн|офисн|рабоч)\S*\s+стол|^\s*стол(?![-а-яё])(?!.*(?:обеден|кухон))/i, 'desk'],
  [/kreslo|armchair|кресл/i, 'armchair'],
  [/shkaf|garderob|wardrobe|шкаф|гардероб/i, 'wardrobe'],
  [/javon|komod|stellaj|vitrina|bookcase|стеллаж|комод|витрин/i, 'shelf'],
]
// The admin's "shkaf" holds wardrobes and open shelving alike; one whose name says neither
// ("LOFT", "Quadro") is read as a shelf: a shelf stands anywhere, a wardrobe in a living room or
// study does not. A bedroom's wardrobe is picked by name (`WARDROBE_NAME`), not by this.
// The seller's types of 2026-12-12: an office piece named neither a chair nor a shelf is a desk; a kitchen
// or bathroom piece named for nothing else is a cabinet, which stands on a wall as a shelf does. A
// children's piece keeps no role: it may be a bed or a desk (its rooms are furnitureRoomFit's).
const ROLE_BY_CATEGORY: Record<string, FurnitureRole> = {
  divan: 'sofa', karavot: 'bed', stol: 'dining_table', stul: 'dining_chair', shkaf: 'shelf',
  ofis: 'desk', oshxona: 'shelf', hammom: 'shelf',
}

/**
 * A wardrobe for clothes, by name. "Shkaf" alone names any cupboard (a bookcase, a bathroom cabinet),
 * which `inferRole` reads as a wardrobe too; only one named like this stands in for a wardrobe or is
 * worth a wardrobe's weight in a bedroom.
 */
export const WARDROBE_NAME = /kiyim shkaf|garderob|wardrobe|шкаф для одежды|гардероб/i

/** The role of a catalog piece from its name, then its category; anything else is decor. */
export function inferRole(category: string | null | undefined, name: string): FurnitureRole {
  if (category === 'gilam') return 'rug'
  for (const [pattern, role] of ROLE_BY_NAME) if (pattern.test(name || '')) return role
  const categoryRole = ROLE_BY_CATEGORY[category ?? '']
  if (categoryRole) return categoryRole
  // A bed may be listed under miscellaneous furniture. Leave sofa beds and accessories alone.
  if (/^(?:karavot(?:i)?\b|krovat\b|кровать(?![а-яё])|(?:single |double )?bed\b(?!\s+(side|linen|cover|frame)))/i.test(name.trim())) return 'bed'
  return 'decor'
}

/** Pieces read as decor that still stand with their back on a wall (phone QA 2026-12-06 #6: an electric
 *  stove was put in the middle of the kitchen). Low ones keep a window free to stand under; tall ones not. */
const LOW_WALL_PIECE = /\bplita\b|(?<![а-яё])плита(?![а-яё])|\bstove\b|\bcooker\b|duxovka|духовк|\boven\b|kir yuvish|стиральн|idish yuvish|посудомо/i
const TALL_WALL_PIECE = /muzlatgich|xolodilnik|holodilnik|холодильник|fridge|refrigerator|trelyaj|трельяж|tryumo|трюмо|bufet|буфет|dresser|konditsioner|кондиционер/i

/**
 * The role a piece is placed by when added: its own, except that a decor piece named like a stove or a
 * fridge goes against a wall as a desk (low) or a shelf (tall) would. Only placement reads this; the
 * layout groups and the backend's infer_role keep the piece's own role.
 */
export function placementRole(role: FurnitureRole, name: string | null | undefined): FurnitureRole {
  if (role !== 'decor' || !name) return role
  if (LOW_WALL_PIECE.test(name)) return 'desk'
  if (TALL_WALL_PIECE.test(name)) return 'shelf'
  return role
}
