import { events as createPointerEvents } from "@react-three/fiber";

type Store = Parameters<typeof createPointerEvents>[0];

/**
 * react-three-fiber's pointer events without its `dblclick` listener (phone QA #414 3a, 2026-11-29).
 *
 * r3f puts a `dblclick` listener on the canvas's box whether or not anything in the scene has an
 * `onDoubleClick`, and a page with one is one where iOS WebKit may wait on a tap for a possible second.
 * Nothing in the studio uses `onDoubleClick` (DoubleClickFocus reads its own double tap from pointer
 * events for the same reason, #173), so the listener can only cost taps.
 */
export function eventsWithoutDblClick(store: Store): ReturnType<typeof createPointerEvents> {
  const manager = createPointerEvents(store);
  const { onDoubleClick: _dropped, ...handlers } = (manager.handlers ?? {}) as NonNullable<typeof manager.handlers>;
  return { ...manager, handlers: handlers as typeof manager.handlers };
}
