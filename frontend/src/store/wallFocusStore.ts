import { create } from "zustand";
import type { ViewChoice } from "@/lib/viewPresets";

/**
 * The wall the design panel is pointing at, shared with the 3D view.
 *
 * `hovered` lights a wall while its chip is under the pointer or keyboard focus.
 * `turnTo` + `nonce` ask the camera to face a wall: a chip press sets them (the nonce
 * bumps every press, so pressing the same chip after moving the camera turns back to
 * it); "Hamma devorlar" clears `turnTo`, which frames the whole room again. A wall
 * tapped in the 3D view only selects it — the camera stays where the user put it.
 *
 * The camera list's ready views (spec 2026-12-04, 6A) ride the same request: `requestView` sets
 * `turnTo` to `view:<side>` and useCameraGoal works out which wall that is. «Umumiy» is a recentre
 * (the page bumps `presetVersion`), not a request. `view` is the view last picked, for the list's
 * pressed state and the ⟲ button: null once the user has moved the camera themselves.
 */
interface WallFocusState {
  hovered: string | null;
  turnTo: string | null;
  nonce: number;
  setHovered: (id: string | null) => void;
  requestTurn: (id: string | null) => void;
  /** Another room is open. `keepsView`: the camera stayed where it was (lib/roomSwitch). */
  reset: (keepsView?: boolean) => void;
  view: ViewChoice | null;
  setView: (view: ViewChoice | null) => void;
  requestView: (view: Exclude<ViewChoice, "overview">) => void;
}

export const useWallFocusStore = create<WallFocusState>((set) => ({
  hovered: null,
  turnTo: null,
  nonce: 0,
  setHovered: (hovered) => set({ hovered }),
  requestTurn: (turnTo) => set((s) => ({ turnTo, nonce: s.nonce + 1 })),
  // A view kept that was not the overview is the user's own now: a ready view was of the room left.
  reset: (keepsView) => set((s) => ({
    hovered: null, turnTo: null, view: keepsView && s.view !== "overview" ? null : "overview",
  })),
  view: "overview",
  setView: (view) => set({ view }),
  requestView: (view) => set((s) => ({ turnTo: `${VIEW_TURN}${view}`, nonce: s.nonce + 1, view })),
}));

/** The real walls a chip can turn the camera to (not the floor, ceiling or trims). */
export const isWallTarget = (key: string | null): key is string =>
  key != null && !["ALL", "FLOOR", "CEILING", "SKIRTING", "CORNICE"].includes(key);

/** `turnTo`'s prefix for a ready view rather than a wall id. */
export const VIEW_TURN = "view:";
