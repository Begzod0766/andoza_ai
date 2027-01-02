import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { switchCovers } from "@/lib/roomSwitch";
import { initialRoomFocus } from "@/lib/roomFocus";

/**
 * Which room the canvas shows alone, or null for the whole flat.
 *
 * The focus is set again whenever the room changes: the room just opened is the one focused, even if
 * the flat view was showing (the old focus could otherwise hide the new room). A switch mostly comes
 * with a new page (StudioPage takes this one down until the next room is in the store), so the focus
 * a page starts with goes by the same rule as one set on a page that stayed.
 */
export function useRoomFocus(roomId: string, search: string): [string | null, Dispatch<SetStateAction<string | null>>] {
  const [focused, setFocused] = useState<string | null>(() => openingFocus(search, roomId));
  const openedId = useRef(roomId);
  useEffect(() => {
    if (openedId.current !== roomId) {
      openedId.current = roomId;
      setFocused(openingFocus(search, roomId));
    }
    keepFlat = false; // it was for this room only
  }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { flatShowing = focused === null; }, [focused]);
  return [focused, setFocused];
}

/** Whether the page showing now shows the whole flat. Out here, since the next room's page is a new one. */
let flatShowing = false;

/**
 * The next room opened stays in the flat view: it was opened by a tap on it there, and only its focus
 * button shows a room alone (2026-12-19: a tap on a neighbour opened it alone, doing the button's
 * job). Only read while rendering, and dropped once that room is up: a render may run twice.
 */
let keepFlat: boolean | string = false;

/** Called just before navigating to another room of the flat. A room shown alone hands that over to it. */
export function keepFocusOnNextSwitch(toId?: string): void {
  keepFlat = flatShowing && (toId ?? true);
}

function openingFocus(search: string, roomId: string): string | null {
  const keep = keepFlat === true || (keepFlat === roomId && switchCovers(roomId));
  return keep ? null : initialRoomFocus(search, roomId);
}
