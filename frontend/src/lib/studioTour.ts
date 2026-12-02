export type StudioTourStepId =
  | "surface" | "furniture" | "room" | "stage" | "design" | "undo" | "camera" | "lock" | "ai" | "menu" | "help";

/**
 * `targets` are `data-tour` values, shallowest first; a `do` step asks the user to act, a `show` step only
 * points. A target may say which text its step shows (`data-tour-variant`, StudioTour): a flat, a room of
 * no kind, a lock the tour lifted, the desktop's own wording.
 */
export type StudioTourStep = { id: StudioTourStepId; kind: "do" | "show"; targets: readonly string[] };

const SURFACE: StudioTourStep = { id: "surface", kind: "do", targets: ["scene"] };
// «Polni bosing → Mebel → buyum»: the hole is the 3D, the floor's ring opens in it (2026-12-02; it was
// the corner menu's Mebel until the owner had that menu taken off the phone).
const FURNITURE: StudioTourStep = { id: "furniture", kind: "do", targets: ["floor-mebel"] };

/** The phone's tour: six steps (2026-12-02, spec studio-qollanma-yangilash; the room and stage steps became one ⋮ step). */
export const STUDIO_TOUR_STEPS: readonly StudioTourStep[] = [
  SURFACE,
  FURNITURE,
  // The stage and the room's kind are ⋮ rows on a phone now (owner's brief 2026-12-02, «ha, topshir»):
  // one step shows ⋮ and says what is in it (its text follows the room: data-tour-variant on ⋮).
  { id: "menu", kind: "show", targets: ["menu"] },
  { id: "undo", kind: "show", targets: ["undo"] },
  { id: "camera", kind: "show", targets: ["camera"] },
  { id: "lock", kind: "show", targets: ["lock"] },
];

/** The desktop's tour, from «?» only: the left stage list, the design panel, the header, the camera row. */
export const STUDIO_TOUR_STEPS_DESKTOP: readonly StudioTourStep[] = [
  SURFACE,
  FURNITURE,
  { id: "stage", kind: "do", targets: ["stage"] },
  { id: "design", kind: "show", targets: ["design"] },
  { id: "room", kind: "show", targets: ["room-chip"] },
  { id: "undo", kind: "show", targets: ["undo"] },
  { id: "camera", kind: "show", targets: ["camera"] },
  { id: "lock", kind: "show", targets: ["lock"] },
  { id: "ai", kind: "show", targets: ["ai"] },
  { id: "menu", kind: "show", targets: ["menu"] },
  { id: "help", kind: "show", targets: ["help"] },
];

export function studioTourSteps(compact: boolean): readonly StudioTourStep[] {
  return compact ? STUDIO_TOUR_STEPS : STUDIO_TOUR_STEPS_DESKTOP;
}

/** v3 (2026-12-02): the phone's tour changed a lot, so it is shown once more to everyone. */
export const STUDIO_TOUR_KEY = "studio.tour.v3.done";

const TAP_HINT_KEY = "studio.tapHint.seen";

function defaultStorage(): Storage | null {
  try { return localStorage; } catch { return null; }
}

/** Whether the tour was finished or skipped; a storage that is missing or throws just shows it again next time. */
export function isStudioTourDone(storage: Storage | null = defaultStorage()): boolean {
  try { return storage?.getItem(STUDIO_TOUR_KEY) === "1"; } catch { return false; }
}

/** Marks the tour done, and the tap hint seen with it (the tour already says what the hint says). */
export function markStudioTourDone(storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(STUDIO_TOUR_KEY, "1");
    storage?.setItem(TAP_HINT_KEY, "1");
  } catch { /* shown again next time */ }
}

/** The steps whose first target is on screen right now, in order. */
export function presentSteps(
  steps: readonly StudioTourStep[],
  isPresent: (target: string) => boolean,
): StudioTourStep[] {
  return steps.filter((s) => isPresent(s.targets[0]));
}

export function shouldStartStudioTour(o: { done: boolean; compact: boolean; editingView: boolean }): boolean {
  return !o.done && o.compact && o.editingView;
}

/** Event the mobile app dispatches on the page (its system Back) to skip a running tour. */
export const TOUR_SKIP_EVENT = "andoza:tour-skip";

/**
 * Tells the mobile app (Flutter WebView channel `AndozaStudioTour`) whether the tour is open,
 * so it can hide its own Back button over the blur. A no-op in a plain browser.
 */
export function notifyAppTour(open: boolean): void {
  try {
    (window as unknown as { AndozaStudioTour?: { postMessage: (m: string) => void } })
      .AndozaStudioTour?.postMessage(open ? "open" : "closed");
  } catch { /* the app is optional */ }
}

/**
 * Targets drawn over the 3D scene (spec 2026-12-02, K2): one cut by a screen edge is a camera
 * matter, so the tour takes the camera back to the normal view and measures it again.
 */
export const SCENE_TARGETS: readonly string[] = ["floor-mebel"];
