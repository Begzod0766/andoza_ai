import type { Dispatch, SetStateAction } from "react";
import { AddObjectSheet } from "@/components/studio/AddObjectSheet";
import RoomSettingsSheet from "@/components/studio/RoomSettingsSheet";
import NewWindowSheet, { type NewWindowValues } from "@/components/studio/NewWindowSheet";
import { useRoomStore } from "@/store/roomStore";
import { AiBuilderSheet } from "@/components/studio/AiBuilderSheet";
import SurfaceRadialMenu, { type RadialItem } from "@/components/studio/SurfaceRadialMenu";
import { StudioSurfaceMenu } from "@/components/studio/StudioSurfaceMenu";
import type { WallElement } from "@/store/roomStore";
import type { ScanSwapRequest } from "./RoomScanOverlay";
import type { RadialState } from "./useSurfaceRadialMenu";
import type { WallFrame } from "./openingGeometry";

/**
 * An owned piece's «Almashtiriladi»: the catalog picker scoped to the piece's category (null shows
 * every model). Picking a model puts it where the owned one stood, hides the owned one, and hands
 * the new id back.
 */
export function OwnedReplacePicker({ ownedId, onClose, onReplaced }: {
  ownedId: string;
  onClose: () => void;
  onReplaced?: (newId: string) => void;
}) {
  const category = useRoomStore((s) => {
    const fid = s.furniture.find((f) => f.id === ownedId)?.furniture_id;
    return s.catalogFurniture.find((c) => c.id === fid)?.category ?? null;
  });
  return (
    <AddObjectSheet
      onClose={onClose}
      initialSection="furniture"
      initialCategory={category}
      onPick={(furnitureId) => {
        const newId = useRoomStore.getState().replaceOwnedFurniture(ownedId, furnitureId);
        if (newId) onReplaced?.(newId);
      }}
    />
  );
}

/**
 * Floating sheets and overlays anchored to the 3D studio page (not the
 * canvas itself): the "add object" / catalog-swap sheets, the door/window
 * settings sheet, the new-window confirmation sheet, the AI builder sheet,
 * and the surface long-press radial ("aylana") menu. Split out of
 * ThreeDPage.tsx — see that file's header comment for the full picture.
 */
export function ThreeDOverlaySheets({
  showAddSheet, setShowAddSheet, addSheetSection,
  scanSwap, setScanSwap, ownedReplace, setOwnedReplace, onOwnedReplaced, setReplacedGhosts,
  elementsSheetOpen, setElementsSheetOpen,
  pendingWindowSpot, setPendingWindowSpot,
  wallGeom, computeOpeningRect, addElement, setSelectedWall,
  showAiSheet, setShowAiSheet, onSave, roomId, aptId, roomType, aiPin,
  radial, radialItems, closeRadial, dismissRadial, radialOpenOn,
}: {
  showAddSheet: boolean;
  setShowAddSheet: Dispatch<SetStateAction<boolean>>;
  addSheetSection: 'wallpaper' | 'lyustra' | 'furniture';
  scanSwap: ScanSwapRequest | null;
  setScanSwap: Dispatch<SetStateAction<ScanSwapRequest | null>>;
  /** The owned («Sizniki») piece being replaced: its catalog picker is open while set. */
  ownedReplace: string | null;
  setOwnedReplace: Dispatch<SetStateAction<string | null>>;
  /** The new piece that took the owned one's place: the page selects it, so the swap shows. */
  onOwnedReplaced?: (newId: string) => void;
  setReplacedGhosts: Dispatch<SetStateAction<Set<number>>>;
  elementsSheetOpen: boolean;
  setElementsSheetOpen: Dispatch<SetStateAction<boolean>>;
  pendingWindowSpot: { wallId: string; point: { x: number; y: number; z: number }; initialSillHeight: number } | null;
  setPendingWindowSpot: Dispatch<SetStateAction<{
    wallId: string; point: { x: number; y: number; z: number }; initialSillHeight: number;
  } | null>>;
  wallGeom: (wallId: string) => WallFrame | null;
  computeOpeningRect: (
    g: WallFrame,
    point: { x: number; y: number; z: number },
    widthMm: number, heightMm: number, isDoor: boolean,
  ) => { position: number; sill_height: number };
  addElement: (wallId: string, element: Omit<WallElement, 'id'>) => void;
  setSelectedWall: Dispatch<SetStateAction<string | null>>;
  showAiSheet: boolean;
  setShowAiSheet: Dispatch<SetStateAction<boolean>>;
  /** Saves the room: an applied AI design is saved at once. */
  onSave?: () => Promise<void>;
  /** A pin the studio was opened with (`?ai_pin=`): the AI sheet starts from it. */
  aiPin?: string | null;
  roomId: string;
  /** The apartment the room is in (null for a local room): the AI design can be applied to its other rooms. */
  aptId: string | null;
  roomType?: string;
  radial: RadialState;
  radialItems: (r: NonNullable<RadialState>) => RadialItem[];
  closeRadial: () => void;
  /** A tap away from the ring: closes it AND drops the selection it came
   *  with, so one tap is enough ("to other place one click should work"). */
  dismissRadial: (at?: { x: number; y: number }) => void;
  /** The top-level ring item the stage opens on (Montaj: "elektr", kitchen QA 2026-11-18 K6). */
  radialOpenOn?: string;
}) {
  // The wall a new window goes on: a panorama takes its size from it (phone QA 2026-12, K8).
  const ceilingHeightMm = useRoomStore((s) => s.ceilingHeight);
  const pendingWallFrame = pendingWindowSpot ? wallGeom(pendingWindowSpot.wallId) : null;
  const pendingWallLengthMm = pendingWallFrame ? pendingWallFrame.length * 1000 : undefined;
  function handleNewWindowConfirm(values: NewWindowValues) {
    if (!pendingWindowSpot) return;
    const { wallId, point } = pendingWindowSpot;
    const g = wallGeom(wallId);
    if (g) {
      // Only the horizontal position gets recomputed here (there's no
      // stepper for it — width is the only thing that affects it) —
      // values.sill_height is used exactly as the sheet reports it,
      // whether that's the tap-based default above or the user's own
      // adjustment, never silently overridden.
      const { position } = computeOpeningRect(g, point, values.width, values.height, false);
      addElement(wallId, { type: 'deraza', ...values, position });
      setSelectedWall(wallId);
    }
    setPendingWindowSpot(null);
  }

  return (
    <>
      {showAddSheet && <AddObjectSheet onClose={() => setShowAddSheet(false)} initialSection={addSheetSection} />}
      {/* Scanned-object → catalog swap: the same catalog picker, filtered to the
          object's category and placed at the ghost's position/rotation. */}
      {scanSwap && (
        <AddObjectSheet
          onClose={() => setScanSwap(null)}
          initialSection="furniture"
          initialCategory={scanSwap.category}
          placementOverride={{ x: scanSwap.x, y: scanSwap.y, rotation: scanSwap.rotation }}
          onPlaced={() => setReplacedGhosts((prev) => new Set(prev).add(scanSwap.index))}
        />
      )}
      {/* An owned piece's «Almashtiriladi»: the same picker, scoped to its category; the store puts
          the new model where the owned one stood and hides the owned one. */}
      {ownedReplace && (
        <OwnedReplacePicker ownedId={ownedReplace} onClose={() => setOwnedReplace(null)} onReplaced={onOwnedReplaced} />
      )}
      <RoomSettingsSheet open={elementsSheetOpen} onClose={() => setElementsSheetOpen(false)} />
      <NewWindowSheet
        isOpen={pendingWindowSpot !== null}
        onClose={() => setPendingWindowSpot(null)}
        initialSillHeight={pendingWindowSpot?.initialSillHeight}
        wallHeightMm={ceilingHeightMm}
        wallLengthMm={pendingWallLengthMm}
        onConfirm={handleNewWindowConfirm}
      />
      <AiBuilderSheet open={showAiSheet} onOpenChange={setShowAiSheet} onSave={onSave} roomId={roomId} aptId={aptId} roomType={roomType} initialPinUrl={aiPin} />

      {radial && (radial.surface === 'wall' || radial.surface === 'floor' || radial.surface === 'ceiling' ? (
        <StudioSurfaceMenu
          key={`${radial.surface}:${radial.wallId ?? ''}`}
          surface={radial.surface}
          items={radialItems(radial)}
          onClose={closeRadial}
          onDismiss={dismissRadial}
          openOn={radialOpenOn}
          memoryScope={roomType}
        />
      ) : (
        <SurfaceRadialMenu
          x={radial.x}
          y={radial.y}
          surface={radial.surface}
          items={radialItems(radial)}
          onClose={closeRadial}
          onDismiss={dismissRadial}
          openOn={radialOpenOn}
          memoryScope={roomType}
        />
      ))}
    </>
  );
}
