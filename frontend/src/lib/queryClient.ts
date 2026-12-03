import { QueryClient } from "@tanstack/react-query";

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
