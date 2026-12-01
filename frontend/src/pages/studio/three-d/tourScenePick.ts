import { emitTourEvent } from "@/lib/studioTourEvents";

/**
 * A scene pick (a light, a towel rail or machine, a pipe, a door or window, a furniture part) as
 * the tour's "tap a wall or the floor" step sees it: any real pick does the step, and nothing is
 * selected — no outline, no card over the tour (the wall and furniture picks keep their own
 * handling in ThreeDPage). The hand points at the upper middle of the scene, where a ceiling
 * light or a towel rail usually hangs; a tap there used to select it and leave the step hanging
 * (tour QA 2026-12-01). A deselect (null) passes through. `onSurfaceStep` is read at the tap.
 */
export function tourScenePick<T>(select: (value: T) => void, onSurfaceStep: () => boolean): (value: T) => void {
  return (value: T) => {
    if (value !== null && value !== undefined && onSurfaceStep()) {
      emitTourEvent("surface-picked");
      return;
    }
    select(value);
  };
}
