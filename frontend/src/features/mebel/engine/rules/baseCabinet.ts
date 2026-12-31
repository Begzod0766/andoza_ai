import { carcassParts } from './carcass'
import type { CabinetSpec, FurnitureProject, Part } from '../model'
import { RULES, type CabinetSettings, type RulesNumber } from './workshop'

/** The project's construction settings with this cabinet's overrides on top, and the rules it is
 *  drawn by; each nested group (board, back, sheet, slide, each edge band) is merged on its own. */
export function resolveDefaults(project: FurnitureProject, cab: CabinetSpec, rules: RulesNumber = RULES): CabinetSettings {
  const d = project.defaults
  const o = cab.overrides ?? {}
  return {
    ...d,
    ...o,
    board: { ...d.board, ...o.board },
    back: { ...d.back, ...o.back },
    sheet: { ...d.sheet, ...o.sheet },
    slide: { ...d.slide, ...o.slide },
    edge: {
      ...d.edge,
      ...o.edge,
      visible: { ...d.edge.visible, ...o.edge?.visible },
      hidden: { ...d.edge.hidden, ...o.edge?.hidden },
    },
    rules,
  }
}

/** An open kitchen base cabinet: two top rails instead of a top panel (spec section 3). */
export function baseCabinetParts(cab: CabinetSpec, d: CabinetSettings): Part[] {
  return carcassParts(cab, d, { top: 'rails', bottomJoint: d.bottomJoint })
}
