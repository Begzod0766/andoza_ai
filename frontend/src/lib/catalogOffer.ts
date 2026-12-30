/** Offered in the Studio's pickers (owner, 2026-12-18): only a shop's piece, one a user can buy.
 * The full catalog stays loaded so pieces already standing in a room keep their model.
 * Public pickers skip admin library and test uploads. Estimated samples remain usable. */
export function isOfferedFurniture(f: { store_id?: string | null; category?: string; studio_fixture?: boolean }): boolean {
  return f.store_id !== null && f.category !== 'eshik' && !f.studio_fixture;
}
