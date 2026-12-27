import { StageBanner } from "@/components/studio/StageBanner";
import { UndoRedoButtons } from "@/components/studio/UndoRedoButtons";
import { FurnitureActions } from "@/features/studio/FurnitureActions";
import { RoomItemPicker } from "@/features/studio/RoomItemPicker";

/**
 * The foot of the 3D: undo/redo, and over it the selected piece's actions or the stage banner.
 *
 * Spec 2026-12-01 (laid out again 2026-12-02, «ha, topshir»): the bottom row is
 * undo/redo alone, in the middle, 44 pt: the stage pill and the room-type chip that stood
 * there are rows of the ⋮ menu now (PhoneMenuRows, passed to ToolsDrawerPanel by the page). The
 * stage banner stays over it. No corner menu: the owner had it taken off the phone
 * (2026-12-02, «Butunlay olib tashla»); what it held is on the floor, wall and ceiling rings.
 *
 * Split out of ThreeDPage.tsx — see
 * that file's header comment for the full picture.
 */
export function PhoneBottomBar({
  selectedFurId, showPanel, viewLocked, showAiSheet, panorama, cameraStation, studioTourActive, moveRoomsOn,
  clearAllSelections, pickFurniture,
}: {
  selectedFurId: string | null;
  showPanel: boolean;
  viewLocked: boolean;
  showAiSheet: boolean;
  panorama: boolean;
  cameraStation: number | null;
  studioTourActive: boolean;
  moveRoomsOn: boolean;
  clearAllSelections: () => void;
  pickFurniture: (id: string | null) => void;
}) {
  return (
    <div
      data-testid="phone-bottom-bar"
      className="pointer-events-none absolute bottom-3 left-3 right-3 z-30 flex flex-col items-start gap-2"
    >
      {selectedFurId && !showPanel && !viewLocked && !showAiSheet && !panorama && cameraStation == null
        ? <FurnitureActions key={selectedFurId} id={selectedFurId} close={clearAllSelections} />
        : <StageBanner compact />}
      {!selectedFurId && !showPanel && !viewLocked && !showAiSheet && !panorama && cameraStation == null && !studioTourActive && !moveRoomsOn &&
        <RoomItemPicker pick={pickFurniture} />}
      <div data-testid="phone-bottom-row" className="flex w-full items-center justify-center">
        <div data-tour="undo" className="pointer-events-auto flex-shrink-0">
          <UndoRedoButtons floating disabled={viewLocked} />
        </div>
      </div>
    </div>
  );
}
