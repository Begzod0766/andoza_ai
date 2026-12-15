import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * The estimate opened from the studio is drawn OVER it, at the studio's own address plus
 * `?smeta=1`, rather than at /smeta/:roomId: leaving the /studio/:roomId route unmounted the
 * 3D scene, and coming back loaded every model, texture and the camera again (owner's list
 * 2026-12-15). StudioPage hides its layout while the estimate is open and keeps it mounted.
 *
 * /smeta/:roomId stays a page of its own for direct links (the mobile app, the wizard).
 */
export const SMETA_PARAM = "smeta";

/** Marks a history entry this hook pushed, so closing can go back to the entry under it. */
const PUSHED = "smetaOverlay";

export function isSmetaOpen(search: string): boolean {
  return new URLSearchParams(search).get(SMETA_PARAM) === "1";
}

function withSmeta(search: string, open: boolean): string {
  const params = new URLSearchParams(search);
  if (open) params.set(SMETA_PARAM, "1");
  else params.delete(SMETA_PARAM);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

export function useSmetaOverlay() {
  const location = useLocation();
  const navigate = useNavigate();
  const open = isSmetaOpen(location.search);

  // A new history entry, so the phone's back closes the estimate and stays in the studio.
  const openSmeta = useCallback(() => {
    if (isSmetaOpen(location.search)) return;
    navigate(
      { pathname: location.pathname, search: withSmeta(location.search, true), hash: location.hash },
      { state: { [PUSHED]: true } },
    );
  }, [location, navigate]);

  // Opened from the studio: back to the entry under it (the same as the phone's back). Opened by a
  // link that already carried ?smeta=1: there is no studio entry under it, so the param is dropped
  // in place rather than going back out of the studio.
  const closeSmeta = useCallback(() => {
    if (!isSmetaOpen(location.search)) return;
    if ((location.state as Record<string, unknown> | null)?.[PUSHED]) navigate(-1);
    else navigate({ pathname: location.pathname, search: withSmeta(location.search, false), hash: location.hash }, { replace: true });
  }, [location, navigate]);

  return { open, openSmeta, closeSmeta };
}
