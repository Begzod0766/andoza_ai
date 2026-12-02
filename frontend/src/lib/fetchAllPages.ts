/** One page of a paginated list, as the backend's `Paginated*` responses send it. */
export interface Page<T> {
  items: T[]
  total: number
}

/**
 * Every row of a paginated list, read page by page from 1 until `total` rows are in, a page comes
 * back empty, or `maxPages` pages are read. The backend caps `per_page` at 100, so a list that
 * must be whole (the Studio's catalog: prod QA 2026-12-02, #451 — the 101st model, the only
 * «Unitaz», never reached the bathroom) cannot be one request. A failed page fails the whole
 * read, so the caller's query shows an error rather than a list with rows silently missing.
 */
export async function fetchAllPages<T>(fetchPage: (page: number) => Promise<Page<T>>, maxPages = 20): Promise<T[]> {
  const all: T[] = []
  for (let page = 1; page <= maxPages; page++) {
    const { items, total } = await fetchPage(page)
    all.push(...items)
    if (items.length === 0 || all.length >= total) break
  }
  return all
}
