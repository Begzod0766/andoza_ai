/**
 * What the studio's save needs that is not the page's own state. Split out of StudioPage.tsx.
 */
import { ApiError } from "@/lib/api/client";
import { track } from "@/lib/track";
import { useAuthStore } from "@/store/authStore";
import { useRoomStore } from "@/store/roomStore";

/** What a save says about the room: only counts (spec 2026-12-09-studio-user-events-design). */
export function trackRoomSaved() {
  const s = useRoomStore.getState();
  track("room_edit_saved", { items: s.furniture.length, walls: s.geometry.walls.length }, { throttleMs: 60_000 });
}

export const currentUserId = () => useAuthStore.getState().user?.id ?? null;

/** A save that failed because the device is offline, not because the server refused it. */
export function isOfflineError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return !(err instanceof ApiError) && err instanceof TypeError;
}
