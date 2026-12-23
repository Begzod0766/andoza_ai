/** Offered in the Studio's pickers (owner, 2026-12-18): only a shop's piece, one a user can buy.
 * The full catalog stays loaded so pieces already standing in a room keep their model.
 * The API always sends `store_id`; only a null one (the admin library) is held back. */
export function isOfferedFurniture(f: { store_id?: string | null; category?: string }): boolean {
  return f.store_id !== null && f.category !== 'eshik';
}
