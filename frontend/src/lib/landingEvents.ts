import { BASE_URL } from "@/lib/api/client";
import { readConsent } from "@/lib/consent";
import { isEmbeddedApp } from "@/lib/embedded";
import { landingBrowser, landingVisit, type LandingAction } from "@/lib/landingStorage";
import { useAuthStore } from "@/store/authStore";

/** Check again on every action, including after a visitor has changed their choice. */
function allowed() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const dnt = [nav.doNotTrack, (window as Window & { doNotTrack?: string }).doNotTrack];
  return import.meta.env.MODE !== "test" && import.meta.env.VITE_USER_EVENTS !== "off" &&
    !nav.globalPrivacyControl && !dnt.includes("1") && !dnt.includes("yes") &&
    readConsent() === "accepted" && !isEmbeddedApp() && !useAuthStore.getState().user?.is_admin;
}

function send(event: "visit" | LandingAction, browser_id: string, visit_id: string) {
  try {
    void fetch(`${BASE_URL}/events/landing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      keepalive: true,
      // The server excludes automated browser checks from real visitor counts.
      body: JSON.stringify({ browser_id, visit_id, event, test: navigator.webdriver || undefined }),
    }).catch(() => {});
  } catch { /* Never wait, retry, or interrupt a link or a drawing. */ }
}

/** Only the landing can start a visit. Keep both IDs out of URLs and navigation history. */
export function recordLandingVisit(): number | null {
  try {
    if (!allowed()) return null;
    let browser = landingBrowser.read();
    const visit = landingVisit.read();
    if (browser && visit?.browserAt === browser.at && Array.isArray(visit.sent)) return visit.at;

    const at = Date.now();
    if (!browser) {
      browser = { id: crypto.randomUUID(), at };
      landingBrowser.save(browser);
    }
    const id = crypto.randomUUID();
    landingVisit.save({ id, at, browserAt: browser.at, sent: [] });
    send("visit", browser.id, id);
    return at;
  } catch {
    return null;
  }
}

/** A stale history entry, direct link or new tab cannot claim another visit's conversion. */
export function recordLandingAction(event: LandingAction, landingAt: unknown): void {
  try {
    if (typeof landingAt !== "number" || !allowed()) return;
    const browser = landingBrowser.read();
    const visit = landingVisit.read();
    if (!browser || !visit || visit.at !== landingAt || visit.browserAt !== browser.at ||
        !Array.isArray(visit.sent) || visit.sent.includes(event)) return;
    if (event === "draw_start" && !visit.sent.includes("draw_open")) return;

    landingVisit.save({ ...visit, sent: [...visit.sent, event] });
    send(event, browser.id, visit.id);
  } catch { /* Analytics is optional. */ }
}
