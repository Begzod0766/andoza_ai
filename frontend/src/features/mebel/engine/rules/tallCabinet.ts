import { carcassParts } from './carcass'
import type { CabinetSpec, Part } from '../model'
import type { CabinetSettings } from './workshop'

/** A tall cabinet (penal): a closed box on legs, its bottom as the project sets it. */
export function tallCabinetParts(cab: CabinetSpec, d: CabinetSettings): Part[] {
  return carcassParts(cab, d, { top: 'panel', bottomJoint: d.bottomJoint })
}
