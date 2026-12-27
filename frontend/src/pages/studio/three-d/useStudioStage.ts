import { useCallback, useEffect, useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { Room } from "@/lib/api";
import { initialPhaseFor, studioHopSearch, visibleStages, type PhaseKey } from "@/lib/phases";
import { catalogRoomType, effectiveRoomType } from "@/lib/roomType";
import { stageAfterPlacing } from "@/lib/stageView";
import { forgetStudioPhase, rememberStudioPhase, useResumedStage } from "@/lib/studioResume";
import { useRoomStore } from "@/store/roomStore";

/**
 * The renovation stage the design panel is at and the one the 3D draws: where they open, what a
 * reload keeps, and how they move. Split out of ThreeDPage.tsx — see that file's header comment
 * for the full picture.
 */
export function useStudioStage({ room, roomReady, search, isMebelTab, isChiroqTab, navigate }: {
  room: Room;
  roomReady: boolean;
  /** The address's query. */
  search: string;
  isMebelTab: boolean;
  isChiroqTab: boolean;
  navigate: NavigateFunction;
}) {
  // Optional starting phase from the URL (?phase=…). The mobile wall-condition
  // step sets it so the studio opens on the first renovation stage that still
  // needs doing (an already-plastered wall skips Suvoq, a puttied wall skips
  // Suvoq + Shpaklovka). Earlier stages then render as done via the existing
  // positional check-mark logic. The wizard's post-creation hand-off passes
  // its first stage (lib/phases newRoomStudioPath: Quvurlar in a bathroom or kitchen, else Suvoq)
  // so a brand-new room opens at the START of the phase flow
  // (its walls are still bare plaster — nothing has been done to them yet).
  // With no link it opens at the last stage, Mebel, on the finished room (spec 2026-11-18; it was
  // Bo'yoq) — REOPENING a room (projects list, tab switches, direct links).
  const phaseParam = new URLSearchParams(search).get('phase')
  const openArgs = {
    phaseParam,
    roomKind: catalogRoomType(effectiveRoomType(room.room_type, room.name)),
    tab: isMebelTab ? 'mebel' as const : isChiroqTab ? 'chiroq' as const : undefined,
  }
  const initialPhase: PhaseKey = initialPhaseFor(openArgs)
  const [activePhase, setActivePhase] = useState<PhaseKey>(initialPhase)
  // Drop ?phase= once read, as ?ai_pin= below: it is a one-time hand-off, and a page back from the
  // smeta then reopens the finished room, not the wizard's first stage (phone QA 2026-12-06 b, #9b).
  // A reload keeps the stage through lib/studioResume, not the address.
  useEffect(() => {
    if (phaseParam === null) return;
    navigate({ search: studioHopSearch(search) }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  // Kept for such a reload (lib/studioResume writes it before one).
  useEffect(() => {
    rememberStudioPhase(room.id, activePhase)
  }, [room.id, activePhase])
  useEffect(() => () => forgetStudioPhase(room.id), [room.id])
  // The stage the 3D draws (lib/stageView, spec 2026-11-18) is separate from the panel's: only the
  // stage list changes it. The 3D always opens on the finished room (owner, 2026-12-17): a ?phase=
  // link or a kept stage opens the panel at that stage, never the 3D, which had shown a room
  // without its lights and furniture and the user had to find «Tayyor xona» to get them back. Every quick path — the radial ring, placing from it,
  // the render cameras — goes back to the finished room, so a user repainting the wall beside the
  // sofa never sees the sofa vanish. Set again whenever another room opens in this page.
  const setViewStage = useRoomStore((s) => s.setViewStage);
  const viewStage = useRoomStore((s) => s.viewStage);
  /** The corner menu's rings are open: the stage banner steps aside, as they rise over it. */
  useEffect(() => {
    setViewStage('full');
    return () => setViewStage('full');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);
  // Back from a reload of the app's own (a new version, lib/safeReload): the panel stage the user was
  // on (the 3D stays on the finished room), once the room has loaded (phone QA 2026-11-24 #12 and #393 #10) — unless this room was opened
  // with a ?phase= link: the address drops it at once (above), but it is the newer intent, so it
  // wins over the kept stage and is applied again once the room and its kind have loaded (mobile
  // measure 2026-12-10 #3, lib/studioResume).
  const [arrivalLink] = useState(() => ({ roomId: room.id, phase: phaseParam }));
  const linkPhase = arrivalLink.roomId === room.id && !isMebelTab && !isChiroqTab ? arrivalLink.phase : null;
  useResumedStage(room.id, roomReady, (kept) => {
    if (kept.phase) setActivePhase(initialPhaseFor({ ...openArgs, phaseParam: kept.phase }));
    setViewStage('full');
  }, linkPhase);
  /** A stage picked in the stage list: the panel and the 3D both go to it. */
  const pickStage = useCallback((phase: PhaseKey) => {
    setActivePhase(phase);
    setViewStage(phase);
  }, [setViewStage]);
  /** A quick path to a panel: the panel goes there, and the 3D stays at its stage, or goes forward to the
   *  panel's own when that does not show its things yet (mobile QA 2026-11-19, #350: opening the Montaj
   *  panel sent the view to the finished room). */
  const openPhasePanel = useCallback((phase: PhaseKey) => {
    setActivePhase(phase);
    const s = useRoomStore.getState();
    const kind = catalogRoomType(effectiveRoomType(s.roomType, s.name));
    setViewStage(stageAfterPlacing(phase, s.viewStage, visibleStages(kind).map((st) => st.key)));
  }, [setViewStage]);

  return { activePhase, setActivePhase, viewStage, setViewStage, pickStage, openPhasePanel };
}
