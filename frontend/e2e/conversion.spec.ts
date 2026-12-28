import { test, expect, signIn } from "./fixtures";
import uz from "../src/i18n/locales/uz.json" with { type: "json" };

const c = uz.conversion;
const endpoint = "/admin/user-events/landing";
const web = { visitors: 40, draw_open: 22, draw_start: 12, store: 10, ios: 6, android: 7 };
const period = { days: 7, since: "2026-12-22", until: "2026-12-28" };

test("landing events start at consent and count a wall only after the first line", async ({ page, api }) => {
  const events: string[] = [];
  api.on("POST", "/events/landing", ({ body }) => {
    expect(body.test).toBe(true);
    events.push(String(body.event));
    return { accepted: 1 };
  });
  await page.goto("/landing");
  await expect(page.locator(".hero .cta")).toBeVisible();
  expect(events).toEqual([]);
  await page.getByRole("button", { name: uz.consent.settings }).click();
  await page.getByRole("button", { name: uz.consent.accept, exact: true }).click();
  await expect.poll(() => events.slice()).toEqual(["visit"]);
  await page.locator('.hero a[href="/scan/draw"]').click();
  const canvas = page.getByTestId("draw-canvas");
  await expect(canvas).toBeVisible();
  await expect.poll(() => events.slice()).toEqual(["visit", "draw_open"]);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 80, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("wall-label-0")).toBeVisible();
  await expect.poll(() => events.slice()).toEqual(["visit", "draw_open", "draw_start"]);
});

test("admin sees distinct visitors and a separate preview before importing campaign totals", async ({ page, api }) => {
  Object.assign(api.user, { is_admin: true });
  await signIn(page, api);
  let rows: unknown[] = [];
  api.on("GET", "/admin/moderation/pending", () => ({ stores: [], furniture: [], ustalar: [] }));
  api.on("GET", "/admin/orders", () => []);
  api.on("GET", endpoint, ({ query }) => ({
    ...period, ...web, enabled: true, visitors: query.get("days") === "1" ? 15 : 40,
    daily: [{ date: period.until, ...web }],
  }));
  api.on("GET", endpoint + "/downloads", () => ({ ...period, rows }));
  api.on("PUT", endpoint + "/downloads", ({ body }) => {
    rows = body.rows as unknown[];
    return { saved: rows.length };
  });
  await page.goto("/admin?tab=conversion");
  const metrics = page.locator("#admin-content dl");
  await expect(metrics).toContainText("30%");
  await expect(metrics).toContainText("25%");
  await expect(metrics).toContainText(c.missing);
  await page.getByText(c.import, { exact: true }).click();
  const csv = "Date,Package name,Traffic source,Search term,UTM source,UTM campaign,Store listing acquisitions,Store listing visitors,Store listing conversion rate\n"
    + "2026-12-26,andozaai.com,Third-party referrals,,andozaai.uz,andoza_landing,5,10,0.5\n"
    + "2026-12-26,andozaai.com,Third-party referrals,,andozaai.uz,social,99,100,0.99";
  await page.getByLabel(c.file).setInputFiles({ name: "traffic_source.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText(c.replace)).toBeVisible();
  expect(rows).toEqual([]);
  await page.getByRole("button", { name: uz.common.saqlash, exact: true }).click();
  await expect(metrics).toContainText(c.partial);
  expect(rows).toEqual([{ date: "2026-12-26", platform: "android", downloads: 5 }]);
  await page.getByRole("button", { name: c.today }).click();
  await expect(metrics).toContainText("15");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/admin?tab=conversion&test=1");
  await expect(page.getByText(c.test, { exact: true })).toBeVisible();
  await expect(page.getByText(c.import)).toHaveCount(0);
  await expect(metrics).not.toContainText(c.downloads);
});
