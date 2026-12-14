import { isWallHung } from './bathroomBoxes'

/**
 * The plumbing parts a room's estimate prices by the piece (seller catalogue step 5, 2026-12-14):
 * a fixture's mixer, trap and hoses, a wall-hung toilet's frame, a tray-less shower's floor drain,
 * a machine's tap and trap. The Studio offers a shop pick list for each; this mirrors the backend's
 * smeta.FIXTURE_PARTS / _fixture_part_lines, so a list shows only for a line the estimate has.
 */
export type PlumbingPartKey =
  | 'smesitel_rakovina' | 'smesitel_oshxona' | 'smesitel_vanna' | 'smesitel_dush' | 'smesitel_bide'
  | 'sifon_rakovina' | 'sifon_oshxona' | 'sifon_vanna' | 'sifon_dush' | 'gofra_unitaz' | 'podvodka'
  | 'installyatsiya' | 'trap_pol' | 'kran_kir' | 'sifon_kir' | 'kran_idish' | 'sifon_idish'

/** The water inlet unit's parts and the collector (the Quvurlar stage's switches). */
export const WATER_INLET_KEYS = ['hisoblagich_suv', 'filtr_suv', 'reduktor', 'klapan_teskari'] as const
export type PlumbingSmetaKey = PlumbingPartKey | (typeof WATER_INLET_KEYS)[number] | 'kollektor' | 'boyler'

type PartKind = 'sink' | 'kitchen_sink' | 'bathtub' | 'shower' | 'shower_own_mixer' | 'toilet' | 'toilet_wall_hung' | 'bidet'

const FIXTURE_PARTS: Record<PartKind, readonly PlumbingPartKey[]> = {
  sink: ['smesitel_rakovina', 'sifon_rakovina', 'podvodka'],
  kitchen_sink: ['smesitel_oshxona', 'sifon_oshxona', 'podvodka'],
  bathtub: ['smesitel_vanna', 'sifon_vanna'],
  shower: ['smesitel_dush', 'sifon_dush'],
  shower_own_mixer: ['sifon_dush'],
  toilet: ['gofra_unitaz', 'podvodka'],
  toilet_wall_hung: ['installyatsiya'],
  bidet: ['smesitel_bide', 'sifon_rakovina', 'podvodka'],
}
/** The estimate's line order (smeta.FIXTURE_PART_LABELS), then the machines'. */
const ORDER: readonly PlumbingPartKey[] = [
  'smesitel_rakovina', 'smesitel_oshxona', 'smesitel_vanna', 'smesitel_dush', 'smesitel_bide',
  'sifon_rakovina', 'sifon_oshxona', 'sifon_vanna', 'sifon_dush', 'gofra_unitaz', 'podvodka',
  'installyatsiya', 'trap_pol', 'kran_kir', 'sifon_kir', 'kran_idish', 'sifon_idish',
]
/** A shower sold with its own mixer: a cabin or a shower panel (smeta._OWN_MIXER). */
const OWN_MIXER = /kabin|кабин|cabin|panel|панел/i

function partKind(role: string, name: string, kitchen: boolean): PartKind | null {
  if (role === 'sink') return kitchen ? 'kitchen_sink' : 'sink'
  if (role === 'shower') return OWN_MIXER.test(name) ? 'shower_own_mixer' : 'shower'
  if (role === 'toilet') return isWallHung(name) ? 'toilet_wall_hung' : 'toilet'
  if (role === 'bathtub' || role === 'bidet') return role
  return null
}

export function plumbingPartKeys({ fixtures, kitchen = false, kitchenSinks = 0, machines = 0, dishwashers = 0, floorDrain = false }: {
  /** The placed fixtures, by role (furnitureRole.inferRole) and name. */
  fixtures: ReadonlyArray<{ role: string | null; name: string }>
  kitchen?: boolean
  /** The panel's own kitchen sinks (washers that are sinks). */
  kitchenSinks?: number
  machines?: number
  dishwashers?: number
  /** `designState.floorDrain === true`: a shower drains through the floor, not a tray's trap. */
  floorDrain?: boolean
}): PlumbingPartKey[] {
  const need = new Set<PlumbingPartKey>()
  for (const f of fixtures) {
    const kind = f.role ? partKind(f.role, f.name, kitchen) : null
    if (kind) FIXTURE_PARTS[kind].forEach((k) => need.add(k))
  }
  if (kitchenSinks > 0) FIXTURE_PARTS.kitchen_sink.forEach((k) => need.add(k))
  if (floorDrain && need.delete('sifon_dush')) need.add('trap_pol')
  if (machines > 0) { need.add('kran_kir'); need.add('sifon_kir') }
  if (dishwashers > 0) { need.add('kran_idish'); need.add('sifon_idish') }
  return ORDER.filter((k) => need.has(k))
}
