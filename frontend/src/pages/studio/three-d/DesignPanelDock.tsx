import { useTranslation } from "react-i18next";
import type { Dispatch, SetStateAction } from "react";
import { DesignPanel } from "@/components/studio/DesignPanel";
import type { Room } from "@/lib/api";
import { isPlumbingPhase, type PhaseKey } from "@/lib/phases";
import type { LightTypeId } from "@/lib/lightCatalog";

/**
 * The contextual design panel the floor, wall and ceiling rings open (`setActivePhase` +
 * `setShowPanel`): a right-half slide-in panel, so the 3D canvas stays visible while picking a
 * material — the same on every screen width (2026-12-06: the studio is the phone's layout only;
 * the desktop's docked sidebar went). Split out of ThreeDPage.tsx — see that file's header comment
 * for the full picture.
 */
export function DesignPanelDock({
  showPanel, setShowPanel,
  room, activePhase, selectedWall, setSelectedWall,
  selectedLightId, selectLight,
  armedLightType, setArmedLightType,
  planMode,
}: {
  showPanel: boolean;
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
  const panel = (
    <DesignPanel room={room} phase={activePhase} selectedWall={selectedWall} onWallChange={setSelectedWall}
      selectedLightId={selectedLightId} onLightChange={selectLight}
      armedLightType={armedLightType} onArmLight={setArmedLightType} planMode={planMode} />
  );
  return (
    <>
      {/* Backdrop — transparent, not dimmed: the panel docks to the right half
          instead of covering the screen, specifically so the 3D view stays
          fully visible on the left half while it's open (the whole point is
          watching a material apply to the wall live). Still catches a tap on
          that left half to close. Not above a plumbing stage's bottom sheet
          (mobile QA 2026-11-18, #299): there the riser, the towel rail and the
          machines are dragged in the 3D while the sheet is open, and this
          layer took every touch; that sheet closes with its own button. */}
      {showPanel && !isPlumbingPhase(activePhase) && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setShowPanel(false)}
        />
      )}

      <div
        data-testid="design-panel-mobile"
        className={
          /* The plumbing stages (Quvurlar, Jihozlar) are forms: from the bottom at full width, the 3D and
             its pipe runs in view above (mobile QA 2026-11-09 #1); every other stage takes the right
             half, so the wall being finished stays in view. */
          isPlumbingPhase(activePhase)
            ? `fixed inset-x-0 bottom-0 z-50 w-full max-h-[60vh] rounded-t-3xl shadow-2xl transition-transform duration-300 ease-in-out overflow-hidden flex flex-col bg-card ${showPanel ? 'translate-y-0' : 'translate-y-full pointer-events-none'}`
            : `fixed top-0 right-0 bottom-0 z-50 w-1/2 shadow-2xl transition-transform duration-300 ease-in-out overflow-y-auto bg-card ${showPanel ? 'translate-x-0' : 'translate-x-full pointer-events-none'}`
        }
      >
        {/* In a plumbing stage's bottom sheet this bar stays put and only the body below it scrolls, so
            the form never slides up under the rounded top (on iOS a sticky bar still let a row show
            above it: mobile QA re-check 2026-11-12, #244). */}
        <div className="shrink-0 flex justify-end p-2">
          <button
            onClick={() => setShowPanel(false)}
            aria-label={t('common.yopish')}
            className="w-9 h-9 rounded-full bg-card-soft flex items-center justify-center text-ink-muted"
          >
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M1 1l12 12M13 1L1 13"/>
            </svg>
          </button>
        </div>
        {isPlumbingPhase(activePhase) ? (
          <div data-testid="design-panel-scroll"
            className="flex-1 min-h-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
            {panel}
          </div>
        ) : panel}
      </div>
    </>
  );
}
