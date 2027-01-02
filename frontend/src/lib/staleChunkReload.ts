import { appUpdate, hasOpenWork, inStudio } from './appUpdate'
import { reloadSafely } from './safeReload'

const KEY = "staleChunkReload.at";
/** A failure this soon after our own reload is a real outage, not an old build: show it. */
const QUIET_MS = 30_000;

/**
 * After a deploy, a tab still running the old build asks for page chunks
 * (`StudioPage-<oldhash>.js`) the server no longer has, and the router shows
 * "Failed to fetch dynamically imported module". Vite raises `vite:preloadError`
 * for that; reloading picks up the new build. Once per QUIET_MS, so a chunk that
 * is truly missing shows its error instead of reloading forever.
 *
 * In Studio the user decides when to retry, even if the browser still reports
 * a connection. Elsewhere an open editor must save before reloading. The
 * prevented import resolves to nothing, so untilReload keeps Suspense mounted.
 */
export function installStaleChunkReload({
  reload = () => window.location.reload(),
  now = () => Date.now(),
  openWork = () => hasOpenWork(),
  reloadKeeping = () => reloadSafely({ reload }),
  offer = () => appUpdate.offer(reload),
}: {
  reload?: () => void;
  now?: () => number;
  openWork?: () => boolean;
  reloadKeeping?: () => Promise<boolean>;
  offer?: () => void;
} = {}): () => void {
  const onError = (e: Event) => {
    // Vite reports failed network requests just like removed deploy chunks.
    // A second import can hit the same cached failure even after reconnecting.
    if (navigator.onLine === false || inStudio()) {
      e.preventDefault();
      appUpdate.offer(reload, 'interrupted');
      return;
    }
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY)) || 0; } catch { /* no storage: reload anyway */ }
    if (now() - last < QUIET_MS) return;
    try { sessionStorage.setItem(KEY, String(now())); } catch { /* as above */ }
    e.preventDefault();
    if (!openWork()) { reload(); return; }
    void reloadKeeping().then((ok) => { if (!ok) offer(); });
  };
  window.addEventListener("vite:preloadError", onError);
  return () => window.removeEventListener("vite:preloadError", onError);
}
