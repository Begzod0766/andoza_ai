/**
 * End-to-end tests (tahlil 25): the main flows in a real browser, against a mocked API.
 *
 * Nothing here reaches production or a paid AI: every `/api/` request is answered by the in-memory
 * backend in `e2e/mockApi.ts`, and a request to any other host fails the test (`e2e/fixtures.ts`).
 * The app is the production build served by `vite preview` on localhost, its API pointed at a local
 * address (never andozaai.uz). Each flow runs on a desktop window and on the phone view (375 x 812),
 * the view the Flutter app's WebView shows.
 *
 *   npm run test:e2e            # build, serve and run everything
 *   npx playwright test --project=phone
 */
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 4317);
const BASE = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "e2e-report" }]] : "list",
  use: {
    baseURL: BASE,
    // The PWA's service worker would fetch past page.route: blocked, so every request is mocked.
    serviceWorkers: "block",
    locale: "uz-UZ",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    {
      name: "phone",
      use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    },
  ],
  webServer: {
    // The API address is a local one that nothing listens on: an unmocked call can never reach a
    // real backend, let alone production (the mocks answer before the request leaves the page).
    command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: BASE,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: { VITE_API_URL: "http://127.0.0.1:9/api/v1" },
  },
});
