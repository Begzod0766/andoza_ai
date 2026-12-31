import { baseCabinetParts } from './baseCabinet'
import { tallCabinetParts } from './tallCabinet'
import { wallCabinetParts } from './wallCabinet'
import type { CabinetSpec, Part } from '../model'
import type { CabinetSettings } from './workshop'

/** The box of a cabinet of any type (doors come separately). */
export function cabinetParts(cab: CabinetSpec, d: CabinetSettings): Part[] {
  if (cab.type === 'wall') return wallCabinetParts(cab, d)
  if (cab.type === 'tall') return tallCabinetParts(cab, d)
  return baseCabinetParts(cab, d)
}
