import type { Dispatch, SetStateAction } from "react";
import { PlanViewToggle } from "@/components/studio/PlanViewToggle";
import { ChiroqPlanView } from "@/features/studio/ChiroqPlanView";
import { MebelPlanView } from "@/features/studio/MebelPlanView";
import type { LightTypeId } from "@/lib/lightCatalog";

/**
 * The furniture and light tabs' 2D plans, and the switch between a plan and the 3D. Split out of ThreeDPage.tsx — see
 * that file's header comment for the full picture.
 */
export function PlanViews({
  viewLocked, tourHidesFloating, isMebelTab, isChiroqTab, mebelView, setMebelView, chiroqView, setChiroqView,
  armedLightType, setArmedLightType, selectedLightId, selectLight,
}: {
  viewLocked: boolean;
  tourHidesFloating: boolean;
  isMebelTab: boolean;
  isChiroqTab: boolean;
  mebelView: '2d' | '3d';
  setMebelView: Dispatch<SetStateAction<'2d' | '3d'>>;
  chiroqView: '2d' | '3d';
  setChiroqView: Dispatch<SetStateAction<'2d' | '3d'>>;
  armedLightType: LightTypeId | null;
  setArmedLightType: (type: LightTypeId | null) => void;
  selectedLightId: string | null;
  selectLight: (id: string | null) => void;
}) {
  return (
    <>
      {/* Mebelirovka: one viewport at a time. The 2D/3D pill switch swaps
          the full-width top-view plan editor ('2d') for the live 3D
          viewport ('3d', the default). z-20 matches the other corner
          controls: above the canvas and z-10 clusters, below the drop
          overlay (z-40). */}
      {!viewLocked && (isMebelTab || isChiroqTab) && !tourHidesFloating && (
        <div className="absolute top-16 right-3 z-20 flex items-center gap-2">
          <PlanViewToggle
            glass
            view={isMebelTab ? mebelView : chiroqView}
            onToggle={() =>
              isMebelTab
                ? setMebelView((v) => (v === '3d' ? '2d' : '3d'))
                : setChiroqView((v) => (v === '3d' ? '2d' : '3d'))
            }
          />
        </div>
      )}
      {/* Mebelirovka 2D mode: the top-view plan editor takes the whole slot */}
      {isMebelTab && mebelView === '2d' && (
        <div className="flex-1 min-w-0 min-h-0 bg-[#F6F4EF]">
          <MebelPlanView />
        </div>
      )}
      {/* Chiroqlar 2D mode: the reflected ceiling plan takes the whole slot
          (was a permanent side-by-side split; now toggled like Mebelirovka) */}
      {isChiroqTab && chiroqView === '2d' && (
        <div className="flex-1 min-w-0 min-h-0 bg-[#F6F4EF]">
          <ChiroqPlanView
            armedType={armedLightType}
            onPlaced={() => setArmedLightType(null)}
            selectedId={selectedLightId}
            onSelect={selectLight}
          />
        </div>
      )}
    </>
  );
}
