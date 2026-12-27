import { createPortal } from "react-dom";
import { CameraBar, type CameraBarProps } from "./CameraBar";
import { PhoneTopTools, type PhoneTopToolsProps } from "./PhoneTopTools";

/**
 * The tools over the top of the 3D: the header row's buttons and the camera row under them, which
 * share the camera list and the picked camera. Split out of ThreeDPage.tsx — see
 * that file's header comment for the full picture.
 */
export function SceneTopTools({
  tabSlot, viewLocked, onToggleLock, onOpenAi, lockTourVariant, onResetView, resetInMenu,
  cameraSlot, aspect, onAspect, onRender360, onRenderStill, savedCount, onOpenGallery, flatShown,
  ...shared
}: PhoneTopToolsProps & CameraBarProps & {
  /** The header's slot for the buttons; without one they stand over the view. */
  tabSlot?: HTMLDivElement | null;
}) {
  const tools = (
    <PhoneTopTools
      {...shared}
      viewLocked={viewLocked}
      onToggleLock={onToggleLock}
      onOpenAi={onOpenAi}
      lockTourVariant={lockTourVariant}
      onResetView={onResetView}
      resetInMenu={resetInMenu}
    />
  );
  return (
    <>
      {/* The camera, AI designer and lock stand in the header row (spec 2026-12-01),
          beside ? and ⋮; without a header slot to go into, at the top right of the view. */}
      {tabSlot ? createPortal(tools, tabSlot) : <div className="absolute right-3 top-3 z-30">{tools}</div>}
      {/* Bottom-left: the cameras, the lock, "My renders" and the chosen
          camera's Render — see CameraBar. */}
      <CameraBar
        {...shared}
        cameraSlot={cameraSlot}
        aspect={aspect}
        onAspect={onAspect}
        onRender360={onRender360}
        onRenderStill={onRenderStill}
        savedCount={savedCount}
        onOpenGallery={onOpenGallery}
        flatShown={flatShown}
      />
    </>
  );
}
