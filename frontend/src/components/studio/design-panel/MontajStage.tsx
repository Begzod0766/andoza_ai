import { useRoomStore } from "@/store/roomStore";
import { MontajSection } from "./MontajSection";
import { RadiatorSection } from "./RadiatorSection";

/**
 * The Montaj stage's panel: the electrical points and the radiators. With no points yet the radiators lead
 * and the empty note is one short line after them — «Isitish» opened the panel on a large empty block with
 * the radiators below it (phone QA 2026-12-07). With points, their list leads and «Isitish» scrolls down to
 * the radiators (lib/panelFocus).
 */
export function MontajStage() {
  const none = useRoomStore((s) => s.electricals.length === 0);
  return none
    ? <><RadiatorSection first /><MontajSection compact /></>
    : <><MontajSection /><RadiatorSection /></>;
}
