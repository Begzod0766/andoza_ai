/**
 * The plaster layer chosen in the Suvoq stage (phone QA 2026-12 K11). Kept in
 * designState.plaster; the estimate reads it (backend smeta.plaster_thickness_mm)
 * and prices the plaster as a line of its own at this thickness, even before any
 * wall finish is picked. The norm's rate is for 10 mm.
 */
export const PLASTER_LAYERS_MM = [10, 15, 20, 30] as const

export interface PlasterState {
  /** The layer, in millimetres. */
  thicknessMm: number
}
