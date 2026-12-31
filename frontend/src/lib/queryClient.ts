import { QueryClient, type Query } from "@tanstack/react-query";

/**
 * The app's one react-query client. A module, not something made in main.tsx, so the API
 * functions that change what a cached list shows can refresh it themselves, whichever page
 * called them.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
    },
  },
});

/**
 * The /projects list (`["apartments", showDeleted]`) carries each project's rooms. Adding or
 * removing a room or a project anywhere refreshes it, or /projects showed the old room count
 * until a reload (prod QA 2026-12-03).
 */
export function invalidateApartments(): void {
  void queryClient.invalidateQueries({ queryKey: ["apartments"] });
}

/**
 * Forgets everything read so far: it was another account's, and someone else has signed in. What a
 * page on screen still shows is read again, as theirs (queryClient.clear() would leave it loading).
 */
export function forgetCachedData(): void {
  queryClient.removeQueries({ type: "inactive" });
  queryClient.getMutationCache().clear();
  void queryClient.resetQueries();
}

/**
 * The same when nobody is signed in after it (a sign-out, a session that ran out): with no session
 * nothing is read again, a private page would only get a 401 and load /login once more. What is on
 * screen at that moment goes when it leaves the screen.
 */
export function forgetOffScreen(): void {
  queryClient.getMutationCache().clear();
  const cache = queryClient.getQueryCache();
  const shown = new Set<Query>(cache.getAll().filter((q) => q.getObserversCount() > 0));
  cache.getAll().forEach((q) => { if (!shown.has(q)) cache.remove(q); });
  if (shown.size === 0) return;
  const stop = cache.subscribe(({ type, query }) => {
    if (type !== "observerRemoved" || !shown.has(query)) return;
    // The next page may show it too, and takes it over a moment later.
    setTimeout(() => {
      if (query.getObserversCount() > 0) return;
      shown.delete(query);
      cache.remove(query);
      if (shown.size === 0) stop();
    });
  });
}
