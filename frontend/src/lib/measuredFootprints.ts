/**
 * Each piece's box as the studio measured it from its model (half width, half depth, full height,
 * metres, scale included). The studio's furniture layer writes it; a piece it has not drawn yet
 * falls back to its catalog size.
 */
export const measuredFootprints = new Map<string, { hw: number; hd: number; h?: number; naturalH?: number }>()
