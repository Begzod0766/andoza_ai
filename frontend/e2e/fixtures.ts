/**
 * The test fixture every e2e spec uses: a page whose `/api/` requests the in-memory backend answers
 * (`api`), and that fails the test when the page tries to reach any host other than the local app
 * (production, an AI provider, analytics, a CDN). The calls the mocks did not know are listed on
 * failure, to keep the mocks in step with the app.
 */
import { test as base, expect, type Page } from "@playwright/test";
import { MockApi } from "./mockApi";

/**
 * Starts the page signed in: the mocks' session cookie set and the app's remembered account (the
 * `uy-tamir-auth` store), as after a real login.
 */
export async function signIn(page: Page, api: MockApi): Promise<void> {
  api.signIn();
  const user = api.user;
  await page.addInitScript((u) => {
    localStorage.setItem("uy-tamir-auth", JSON.stringify({ state: { user: u, isAuthenticated: true }, version: 0 }));
  }, user);
}

const LOCAL = /^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/|data:|blob:|about:)/;

export const test = base.extend<{ api: MockApi }>({
  api: async ({ page }, use, testInfo) => {
    const api = new MockApi();
    // A first visit's notices are not what these tests are about: the cookie choice made (essential
    // only), the studio's tour and tap hint seen.
    await page.addInitScript(() => {
      localStorage.setItem("andoza.consent", JSON.stringify({ v: 1, choice: "essential", at: new Date().toISOString() }));
      localStorage.setItem("studio.tour.v4.done", "1");
      localStorage.setItem("studio.tapHint.seen", "1");
    });
    const external: string[] = [];
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.includes("/api/v1/")) return api.handle(route);
      if (!LOCAL.test(url)) {
        external.push(url);
        return route.abort("blockedbyclient");
      }
      return route.fallback();
    });
    await use(api);
    if (api.unhandled.length) {
      await testInfo.attach("unmocked-api-calls", { body: [...new Set(api.unhandled)].join("\n"), contentType: "text/plain" });
    }
    // Fonts and the like from a CDN are only blocked; an API host other than the local one is a failure.
    const forbidden = external.filter((u) => /andozaai\.uz|anthropic|openai|googleapis\.com\/v1|replicate|tripo|fal\.ai|posthog/.test(u));
    expect(forbidden, "requests that must never leave the test").toEqual([]);
  },
});

export { expect };

/**
 * The tests that tap the 3-D view run in the phone view only: the studio is used and checked on the
 * phone (the Flutter WebView), and CI's software WebGL draws the desktop's larger view so slowly that
 * a tap there can stall past any timeout. The desktop still opens and saves a room (room.spec.ts).
 */
export function phoneOnly(): void {
  test.skip(({ isMobile }) => !isMobile, "3-D taps: phone view only");
  test.setTimeout(120_000);
}

/** The studio is up: its 3-D view fills the screen (not the 300 x 150 canvas before sizing) and the first save has gone. */
export async function studioReady(page: Page, api: MockApi): Promise<void> {
  const width = page.viewportSize()!.width;
  await expect.poll(async () => (await page.locator("canvas").first().boundingBox())?.width ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(width / 2);
  await expect.poll(() => api.roomSaves.length, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.getByText(/Saqlandi/).first()).toBeVisible({ timeout: 30_000 });
}

/**
 * Taps the 3-D view until the surface named `label` ("Devor", "Pol") is the one picked. The camera
 * frames the room differently on a phone and a desktop, and the first frames may still be drawing
 * (software WebGL on CI), so a few points are tried in turn until one picks it.
 */
export async function tapSurface(page: Page, label: string, timeout = 45_000): Promise<void> {
  const picked = page.getByRole('dialog', { name: label, exact: true });
  // The left wall first (the window is on the right one: tapping it selects the window instead).
  const points = [[0.2, 0.45], [0.24, 0.37], [0.3, 0.5], [0.12, 0.55], [0.24, 0.25], [0.4, 0.35]];
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    for (const [fx, fy] of points) {
      const box = (await page.locator("canvas").first().boundingBox())!;
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      if (await picked.first().isVisible({ timeout: 1000 }).catch(() => false)) return;
      // Whatever the tap picked instead is let go; the next tap comes after the double-tap window, so
      // two taps are never read as a double tap (which zooms the camera in).
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }
  }
  throw new Error(`no point of the 3-D view picks "${label}"`);
}
