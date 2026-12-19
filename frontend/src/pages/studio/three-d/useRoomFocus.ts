import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { initialRoomFocus } from "@/lib/roomFocus";

/**
 * Which room the canvas shows alone, or null for the whole flat.
 *
 * `/studio/:roomId` keeps the canvas mounted across a room switch, so the focus is
 * set again whenever the room changes: the room just opened is the one focused, even
 * if the flat view was showing (the old focus could otherwise hide the new room).
 */
export function useRoomFocus(roomId: string, search: string): [string | null, Dispatch<SetStateAction<string | null>>] {
  const [focused, setFocused] = useState<string | null>(() => takeRoomFocus(search, roomId, null));
  useEffect(() => { setFocused((prev) => takeRoomFocus(search, roomId, prev)); }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps
  return [focused, setFocused];
}

/**
 * How the next room switch treats the focus. 'keep': a room opened by a tap on it in the flat view
 * stays in the flat view — only its focus button shows a room alone (2026-12-19: a tap on a
 * neighbour opened it alone, doing the button's job). Unset: the room opened is the one focused.
 */
let nextSwitchFocus: 'keep' | null = null;

/** Called just before navigating to another room of the flat. */
export function keepFocusOnNextSwitch(): void {
  nextSwitchFocus = 'keep';
}

function takeRoomFocus(search: string, roomId: string, prev: string | null): string | null {
  const keep = nextSwitchFocus === 'keep';
  nextSwitchFocus = null;
  // Kept: the flat stays the flat; a room shown alone hands that over to the room opened.
  if (keep) return prev === null ? null : roomId;
  return initialRoomFocus(search, roomId);
}
