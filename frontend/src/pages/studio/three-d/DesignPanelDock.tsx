import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Dispatch, SetStateAction } from "react";
import { DesignPanel } from "@/components/studio/DesignPanel";
import type { Room } from "@/lib/api";
import type { PhaseKey } from "@/lib/phases";
import type { LightTypeId } from "@/lib/lightCatalog";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";

/** The stages that put a finish on a surface: their sheet stops lower so the wall or floor being finished
 *  stays in view above it while a paint, plaster or floor applies (design 2026-12-07, call 2). */
const FINISH_STAGES: ReadonlySet<PhaseKey> = new Set<PhaseKey>(["boyoq", "pol", "suvoq", "shpaklovka"]);

/** The sheet's height cap for `phase`: it is sized to its content up to this. */
export function sheetCap(phase: PhaseKey): string {
  return FINISH_STAGES.has(phase) ? "max-h-[50vh]" : "max-h-[60vh]";
}

/** How far down a drag on the header has to go to close the sheet. */
const SWIPE_CLOSE_PX = 60;

/**
 * The contextual design panel the floor, wall and ceiling rings open (`setActivePhase` + `setShowPanel`):
 * one bottom sheet for every stage (2026-12-07). The right half the other stages used to take was ~187 px on
 * a phone, and the plumbing stages' sheet (mobile QA 2026-11-09 #1) already read well — full width, rounded
 * top, sized to its content, the 3D in view above. Split out of ThreeDPage.tsx — see that file's header
 * comment for the full picture.
 *
 * Dismiss on an outside tap unless the panel needs the canvas for placement,
 * plumbing manipulation (#299) or plan editing.
 */
export function DesignPanelDock({
  showPanel, setShowPanel, menuOpen = false,
  room, activePhase, selectedWall, setSelectedWall,
  selectedLightId, selectLight,
  armedLightType, setArmedLightType,
  planMode,
}: {
  showPanel: boolean;
  menuOpen?: boolean;
  setShowPanel: Dispatch<SetStateAction<boolean>>;
  room: Room;
  activePhase: PhaseKey;
  selectedWall: string | null;
  setSelectedWall: Dispatch<SetStateAction<string | null>>;
  selectedLightId: string | null;
  selectLight: (id: string | null) => void;
  armedLightType: LightTypeId | null;
  setArmedLightType: Dispatch<SetStateAction<LightTypeId | null>>;
  planMode: boolean;
}) {
  const { t } = useTranslation();
  const plumbing = activePhase === "quvurlar" || activePhase === "jihozlar";
  const [expanded, setExpanded] = useState(false);
  // The ⋮ menu contains the stage picker. Dismiss the old sheet when it opens,
  // so selecting a different stage or the finished room cannot leave it behind.
  useLayoutEffect(() => {
    if (menuOpen) setShowPanel(false);
  }, [menuOpen, setShowPanel]);
  const touchY = useRef<number | null>(null);
  // Each stage's panel opens at its top: the body kept the last panel's offset, so Suvoq opened with its title
  // cut off and Shpaklovka scrolled down (phone QA 2026-12-07 #1). A layout effect, so it runs before the
  // radiator's «Isitish» scroll, which waits a frame (RadiatorSection).
  const bodyRef = useRef<HTMLDivElement>(null);
  // The panel mounts the first time the sheet opens and stays mounted after, so it still slides away with its
  // content. Closed, it rendered anyway: the furniture stage's catalog then fetched every thumbnail (~1 MB on
  // prod, all off screen) while the 3D was still loading its sky and textures (QA #9, 2026-12-08: ~20 s).
  const [panelMounted, setPanelMounted] = useState(showPanel);
  if (showPanel && !panelMounted) setPanelMounted(true);
  useLayoutEffect(() => {
    setExpanded(false);
    if (showPanel && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activePhase, showPanel]);
  // The phone keyboard covered the sheet's lower half in the app's iOS WebView — the bathroom's
  // «Balandligi, sm» sat right under it (review #23). While it is up, the sheet stands on top of it,
  // no taller than what is left above, and the focused field is scrolled to its middle.
  const keyboard = useKeyboardInset(bodyRef, showPanel);
  const lifted = keyboard.inset > 0
    ? { bottom: keyboard.inset, maxHeight: Math.max(160, keyboard.visibleHeight - 96) }
    : undefined;
  const cap = plumbing
    ? expanded ? "max-h-[76dvh]" : "max-h-[46dvh]"
    : sheetCap(activePhase);
  return (
    <>
    {showPanel && !menuOpen && !armedLightType && !plumbing && !planMode && <div aria-hidden="true" className="fixed inset-0 z-[29] touch-none bg-black/15"
      onPointerDown={e => e.stopPropagation()} onClick={() => setShowPanel(false)} />}
    <div
      data-testid="design-panel-mobile"
      ref={node => { if (node) node.inert = !showPanel || menuOpen }}
      aria-hidden={!showPanel || menuOpen}
      data-light-controls={activePhase === "chiroq" || undefined}
      // The wall ring's full-screen layer stops at this sheet's top, so a swipe in the sheet scrolls it
      // instead of turning the ring (phone QA 2026-12-07 #2; SurfaceRadialMenu).
      data-radial-exempt=""
      style={lifted}
      className={`studio-panel studio-dock fixed inset-x-0 bottom-0 z-50 w-full ${cap} ${menuOpen ? "invisible" : ""} rounded-t-3xl shadow-2xl transition-transform duration-300 ease-in-out overflow-hidden flex flex-col bg-card ${showPanel ? 'translate-y-0' : 'translate-y-full pointer-events-none'}`}
    >
      {/* The header stays put and only the body below it scrolls, so the form never slides up under the
          rounded top (on iOS a sticky bar still let a row show above it: mobile QA re-check 2026-11-12, #244). */}
      <div
        data-testid="design-panel-handle"
        className={`shrink-0 relative flex items-center px-2 touch-none ${plumbing ? "h-14 justify-between border-b border-line" : "h-12 justify-end pt-1"}`}
        onTouchStart={(e) => { touchY.current = e.touches[0]?.clientY ?? null; }}
        onTouchEnd={(e) => {
          const start = touchY.current;
          touchY.current = null;
          const end = e.changedTouches[0]?.clientY;
          if (start == null || end == null || Math.abs(end - start) < SWIPE_CLOSE_PX) return;
          if (plumbing && end < start) setExpanded(true);
          else if (plumbing && expanded) setExpanded(false);
          else if (end > start) setShowPanel(false);
        }}
      >
        {plumbing ? (
          <button type="button" aria-expanded={expanded}
            aria-label={t(activePhase === "quvurlar" ? "studio.lib.stage.quvurlar" : "studio.lib.stage.jihozlar")}
            onClick={() => setExpanded(v => !v)}
            className="absolute left-1/2 -translate-x-1/2 studio-surface-button studio-surface-icon w-16 h-11 rounded-full flex flex-col items-center justify-center gap-1">
            <span aria-hidden="true" className="w-10 h-1 rounded-full bg-line" />
            <svg aria-hidden="true" width="16" height="10" viewBox="0 0 16 10" fill="none"
              stroke="currentColor" strokeWidth="2" className={expanded ? "rotate-180" : ""}>
              <path d="M2 8l6-6 6 6" />
            </svg>
          </button>
        ) : <span aria-hidden="true" className="absolute left-1/2 top-2 -translate-x-1/2 w-10 h-1 rounded-full bg-line" />}
        <button
          onClick={() => setShowPanel(false)}
          aria-label={t('common.yopish')}
          className="studio-surface-button studio-surface-icon w-11 h-11 rounded-full flex items-center justify-center"
        >
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M1 1l12 12M13 1L1 13"/>
          </svg>
        </button>
        {plumbing && (
          <button type="button" onClick={() => setShowPanel(false)}
            className="studio-surface-button min-h-11 rounded-full px-4 text-sm font-semibold">
            {t("studio.three_d.siljitish_tayyor")}
          </button>
        )}
      </div>
      <div ref={bodyRef} data-testid="design-panel-scroll"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
        {panelMounted && (
          <DesignPanel room={room} phase={activePhase} selectedWall={selectedWall} onWallChange={setSelectedWall}
            selectedLightId={selectedLightId} onLightChange={selectLight}
            armedLightType={armedLightType} onArmLight={setArmedLightType} planMode={planMode} />
        )}
      </div>
    </div>
    </>
  );
}
