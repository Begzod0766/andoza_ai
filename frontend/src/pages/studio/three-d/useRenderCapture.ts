import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { viewStillFilename, type ViewStill } from "@/components/studio/ViewStillSheet";
import { listRenders, type Room } from "@/lib/api";
import { renderGroups } from "@/lib/renderGroups";
import type { RenderAspect } from "@/lib/roomCameras";
import { useViewLockStore } from "@/store/viewLockStore";

/**
 * Pictures of the room: the render sheet, the saved renders, exploring one, and the stills and the
 * panorama a camera takes. Split out of ThreeDPage.tsx — see that file's header comment for the full picture.
 */
export function useRenderCapture({ room, cameraStation, setPanorama, setCameraStation, setCameraListOpen }: {
  room: Room;
  cameraStation: number | null;
  setPanorama: (on: boolean) => void;
  setCameraStation: (station: number | null) => void;
  setCameraListOpen: (open: boolean) => void;
}) {
  const [explore, setExplore] = useState<"top" | "walk" | null>(null);
  // Exploring is read-only. Never persist this temporary lock as a user preference.
  useEffect(() => {
    if (!explore || useViewLockStore.getState().locked) return;
    useViewLockStore.setState({ locked: true });
    return () => useViewLockStore.setState({ locked: false });
  }, [explore]);
  const [still, setStill] = useState<Blob | null>(null);
  const walk = (detail: number) => window.dispatchEvent(new CustomEvent("andoza:walk", { detail }));
  const [showRender, setShowRender] = useState(false);
  // "gallery" opens the saved pictures without rendering again; see RenderSheet.
  const [renderMode, setRenderMode] = useState<'render' | 'gallery'>('render');
  // The camera list's «✨ Render»: stand at the 360 camera (the only one a render is made from) and
  // open the render sheet. Nothing is sent here — the sheet's own button spends the credit (#365).
  const renderFromList = useCallback(() => {
    setPanorama(true);
    setCameraStation(null);
    setCameraListOpen(false);
    setRenderMode('render');
    setShowRender(true);
  }, []);
  const { data: savedRenders = [] } = useQuery({
    queryKey: ['renders', room.id],
    queryFn: () => listRenders(room.id),
    enabled: !!room.id,
    staleTime: 60_000,
  });
  const savedCount = useMemo(() => renderGroups(savedRenders).length, [savedRenders]);

  /**
   * Hands the finished panorama to the user as a file.
   *
   * Equirectangular and 2:1, which is what a 360 viewer reads: give it to one
   * and it wraps the room back around the viewer it was taken from.
   */
  const savePanorama = useCallback((canvas: HTMLCanvasElement) => {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${room.name || 'xona'}-360.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }, [room.name]);

  /** The still a fixed camera's Render just took, on screen until closed. */
  const [viewStill, setViewStill] = useState<ViewStill | null>(null);
  /** Puts a finished still on screen (ViewStillSheet), to be saved from there,
   *  named by the camera and the shape so a set of four does not overwrite
   *  itself in the downloads folder. It used to go straight to a download link,
   *  which the phone app's WebView ignores: "Render" did nothing (QA re-check R2). */
  const saveView = useCallback((canvas: HTMLCanvasElement, aspect: RenderAspect, free?: boolean) => {
    if (explore && free) {
      canvas.toBlob(blob => {
        if (!blob) return;
        setStill(blob);
        setRenderMode("render");
        setShowRender(true);
      }, "image/jpeg", .92);
      return;
    }
    // A still of the view on screen (6b) is from no numbered camera.
    const station = free ? null : cameraStation ?? 1;
    canvas.toBlob((blob) => {
      if (!blob) return;
      setViewStill({
        blob, url: URL.createObjectURL(blob), station,
        filename: viewStillFilename(room.name, station, aspect.label),
      });
    }, 'image/png');
  }, [room.name, cameraStation, explore]);
  const closeViewStill = useCallback(() => {
    setViewStill((still) => { if (still) URL.revokeObjectURL(still.url); return null; });
  }, []);

  return {
    explore, setExplore, still, setStill, walk, showRender, setShowRender, renderMode, setRenderMode,
    renderFromList, savedRenders, savedCount, savePanorama, viewStill, saveView, closeViewStill,
  };
}
