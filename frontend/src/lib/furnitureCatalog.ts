import type { CatalogFurniture } from '@/lib/api'
import type { TKey } from '@/i18n'
// Type only: modelYaw.ts pulls in three, which this module (read by light pages too) should not.
import type { ModelYaw } from '@/lib/modelYaw'

export interface MaterialSlot {
  /** Internal GLB material name */
  name: string
  /** Locale key of the label shown in the UI (translated at render) */
  labelKey: TKey
}

export type FurnitureCategory =
  | 'divan'
  | 'stol'
  | 'stul'
  | 'karavot'
  | 'shkaf'
  | 'lampa'
  | 'gilam'
  | 'parda'
  | 'maishiy_texnika'
  | 'dekor'
  | 'boshqa'
  | 'oshxona'
  | 'bolalar'
  | 'ofis'
  | 'hammom'

/** Locale keys of the category names (the studio renders them with `t`). */
export const CATEGORY_LABELS = {
  divan:  'studio.lib.category.divan',
  stol:   'studio.lib.category.stol',
  stul:   'studio.lib.category.stul',
  karavot:'studio.lib.category.karavot',
  shkaf:  'studio.lib.category.shkaf',
  lampa:  'studio.lib.category.lampa',
  gilam: 'studio.lib.category.gilam',
  parda: 'studio.lib.category.parda',
  maishiy_texnika: 'studio.lib.category.maishiy_texnika',
  dekor: 'studio.lib.category.dekor',
  boshqa: 'studio.lib.category.boshqa',
  oshxona:'studio.lib.category.oshxona',
  bolalar:'studio.lib.category.bolalar',
  ofis:   'studio.lib.category.ofis',
  hammom: 'studio.lib.category.hammom',
} as const satisfies Record<FurnitureCategory, string>

/** Where a model sits once placed in the room. Matches the admin catalog's
 * pol/devor/shift vocabulary (backend Furniture.placement). */
export type FurniturePlacement = 'pol' | 'devor' | 'shift'

export const PLACEMENT_LABELS = {
  pol:   'studio.lib.placement.pol',
  devor: 'studio.lib.placement.devor',
  shift: 'studio.lib.placement.shift',
} as const satisfies Record<FurniturePlacement, string>

/**
 * Rough starting price (so'm) by category for a freshly-imported user model —
 * a placeholder the user edits in the panel, not a real market quote. Used
 * so an uploaded model gets a category-appropriate default instead of one
 * flat number for every kind of furniture.
 */
const DEFAULT_PRICE_BY_CATEGORY_UZS: Record<FurnitureCategory, number> = {
  divan:   6_000_000,
  stol:    3_500_000,
  stul:    1_200_000,
  karavot: 5_000_000,
  shkaf:   4_000_000,
  lampa:     900_000,
  gilam: 1_500_000,
  parda: 1_500_000,
  maishiy_texnika: 1_500_000,
  dekor: 1_500_000,
  boshqa:  1_500_000,
  oshxona: 8_000_000,
  bolalar: 3_000_000,
  ofis:    2_500_000,
  hammom:  2_000_000,
}

export function estimateFurniturePriceUzs(category?: FurnitureCategory): number {
  return DEFAULT_PRICE_BY_CATEGORY_UZS[category ?? 'boshqa']
}

export interface FurnitureCatalogEntry {
  id: string
  name: string
  emoji: string
  modelPath: string
  dracoPath: string
  scale: number
  sizeM: { w: number; d: number; h: number }
  category: FurnitureCategory
  /** Named material slots for per-material color overrides */
  materialSlots?: MaterialSlot[]
}

export const FURNITURE_CATALOG: FurnitureCatalogEntry[] = [
  {
    id: 'boconcept_hauge_table',
    name: "Bo Concept Hauge stol to'plami",
    emoji: '🍽️',
    modelPath: '/models/table_boconcept_hauge.glb',
    dracoPath: '',
    scale: 0.001,
    sizeM: { w: 1.84, d: 1.83, h: 0.82 },
    category: 'stol',
    materialSlots: [
      { name: 'wire_115115115', labelKey: 'studio.mebel.slot_wood' },
      { name: 'wire_086086086', labelKey: 'studio.mebel.slot_fabric' },
      { name: 'wire_088144225', labelKey: 'studio.mebel.slot_metal' },
    ],
  },
  {
    id: 'couch_84',
    name: "Uch o'rinli divan",
    emoji: '🛋️',
    // Keep 2D and 3D on the same R3F cache key. The loader can retry the
    // original without changing the saved catalog ID or material overrides.
    modelPath: typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches
      ? '/models/couch_84.opt.glb?v=2'
      : '/models/couch_84.glb?v=2',
    dracoPath: '',
    scale: 1,
    sizeM: { w: 2.10, d: 0.90, h: 0.80 },
    category: 'divan',
    materialSlots: [
      { name: 'Fabric', labelKey: 'studio.mebel.slot_fabric' },
      { name: 'Wood', labelKey: 'studio.mebel.slot_wood' },
    ],
  },
]

/** A do'kon (shop) catalog model resolved to the shape every furniture
 *  consumer (3D viewport, 2D plan) already understands. Shared by
 *  ThreeDPage.tsx and PlanFurniture.tsx so there is exactly one definition
 *  of "what a shop entry looks like before its real geometry is known". */
export interface ResolvedCatalogEntry {
  id: string
  name: string
  emoji: string
  modelPath: string
  scale: number
  sizeM: { w: number; d: number; h: number }
  /** No authored scale exists for a shop upload — true tells every renderer
   *  to auto-detect it from the loaded GLB's own geometry once available
   *  (see catalogScale.ts), taking the listed dimensions into account. */
  autoScale: true
  exactSize?: boolean
  /** How far to turn the GLB about +Y so it faces the room (see lib/modelYaw).
   *  `sizeM` is already the turned size; only extents measured from the raw
   *  GLB need turning. 0 for a row that predates it. */
  modelYaw: ModelYaw
}

/** A stored yaw as a quarter turn; anything else (missing in an older cached
 *  row, or not one of the four) is no turn at all. */
function asModelYaw(yaw: number | undefined): ModelYaw {
  return yaw === 90 || yaw === 180 || yaw === 270 ? yaw : 0
}

/** Undefined for a shop listing with no GLB yet (admin created the entry
 *  before uploading a model) — not placeable, same as a still-loading upload. */
export function catalogToFurnitureEntry(f: CatalogFurniture | undefined): ResolvedCatalogEntry | undefined {
  if (!f?.glb_url) return undefined
  return {
    id: f.id,
    name: f.name_uz,
    emoji: '🏪',
    modelPath: f.glb_url,
    scale: 1,
    sizeM: { w: (f.footprint_w ?? 0) / 100, d: (f.footprint_d ?? 0) / 100, h: (f.height_cm ?? 0) / 100 },
    autoScale: true,
    exactSize: f.exact_size === true,
    modelYaw: asModelYaw(f.model_yaw),
  }
}
