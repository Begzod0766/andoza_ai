/**
 * On a phone no Studio control may lie over another (app check 2026-12-27). Five places did, each
 * because two rows laid out apart met on a narrow screen; jsdom has no layout, so they are pinned
 * here, at 360 px, the narrowest phone the app is used on.
 */
import type { Page } from "@playwright/test";
import { test, expect, phoneOnly, signIn, studioReady } from "./fixtures";

phoneOnly();
test.use({ viewport: { width: 360, height: 740 } });

/** The app's own round back button, drawn over the WebView (StudioBackButton: 44 px at left 4, top 8). */
const APP_BACK = { left: 4, top: 8, right: 48, bottom: 52 };

/** Which of the visible elements matching `selectors` lie over each other, or over the app's back button. */
function overlaps(page: Page, selectors: string, appBack = false): Promise<string[]> {
  return page.evaluate(({ selectors, back }) => {
    const all = [...document.querySelectorAll<HTMLElement>(selectors)]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return { left, top, right, bottom, name: el.getAttribute("aria-label") ?? el.textContent ?? "" };
      });
    if (back) all.push({ ...back, name: "app back" });
    return all.flatMap((a, i) => all.slice(i + 1)
      .filter((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5)
      .map((b) => `${a.name} / ${b.name}`));
  }, { selectors, back: appBack ? APP_BACK : null });
}

const HEADER = "header button, header a";
const MENU = "[data-studio-popup] section button";
/** Its own round buttons and its first option: the list under them scrolls, so the rest may be cut off below. */
const MENU_HEAD = "[data-studio-popup] section > :first-child button, [data-studio-popup] section [role=group] button:first-child";
const CAMERA_ROW = "[data-testid=camera-bar] button, [data-testid=camera-bar] p";

/** Taps the 3-D view at `points` in turn until the menu named `label` is open. */
async function openMenu(page: Page, label: string, points: number[][]) {
  const menu = page.getByRole("dialog", { name: label, exact: true });
  await expect(async () => {
    for (const [fx, fy] of points) {
      const box = (await page.locator("canvas").first().boundingBox())!;
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      if (await menu.waitFor({ timeout: 1500 }).then(() => true, () => false)) return;
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }
    throw new Error(`no point opens "${label}"`);
  }).toPass({ timeout: 60_000 });
}

test("the camera rows stay clear of the app's back button and of a surface's menu", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/studio/room-1?app=1");
  await studioReady(page, api);
  const cameras = page.locator('[data-tour="camera"]');
  const list = page.getByTestId("camera-list");

  await cameras.click();
  await list.getByRole("button", { name: /Atrofga qarash/ }).click();
  await expect(page.getByRole("button", { name: "360° dan chiqish" })).toBeVisible();
  expect(await overlaps(page, `${HEADER}, ${CAMERA_ROW}`, true)).toEqual([]);
  // Its header has two rows: ? and ⋮ are where a surface's menu opens under a header of one.
  await openMenu(page, "Devor", [[0.3, 0.5], [0.7, 0.5], [0.3, 0.6]]);
  expect(await overlaps(page, `${MENU_HEAD}, ${HEADER}, ${CAMERA_ROW}`, true)).toEqual([]);
  await page.locator(MENU).first().click();
  await expect(page.locator(MENU)).toHaveCount(0);

  await cameras.click();
  await list.getByRole("button", { name: /^2-kamera/ }).click();
  await expect(page.getByRole("button", { name: "Rasmga olish" })).toBeVisible();
  await openMenu(page, "Shift", [[0.5, 0.36], [0.5, 0.4], [0.4, 0.4], [0.55, 0.42]]);
  expect(await overlaps(page, `${MENU}, ${CAMERA_ROW}`, true)).toEqual([]);
});

test("the guide's furniture step keeps its card off the floor's menu", async ({ page, api }) => {
  const items = ["Shkaf", "Stul"].map((name_uz, i) => ({
    id: `m-${i}`, name_uz, category: name_uz.toLowerCase(), room_type: "mehmonxona", store_id: "s",
    placement: "pol", glb_url: "/fixture.glb", footprint_w: 60, footprint_d: 50, price_uzs: 120_000,
  }));
  api.on("GET", "/furniture", () => ({ items, total: items.length, page: 1, per_page: 50 }));
  await signIn(page, api);
  await page.goto("/studio/room-1");
  await studioReady(page, api);
  await page.locator('[data-tour="help"]').click();
  await expect(page.getByText("1/7")).toBeVisible({ timeout: 30_000 });
  const box = (await page.locator("canvas").first().boundingBox())!;
  await expect(async () => {
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.52);
    await expect(page.getByText("2/7")).toBeVisible({ timeout: 4000 });
  }).toPass({ timeout: 60_000 });

  await openMenu(page, "Pol", [[0.5, 0.72], [0.5, 0.66], [0.45, 0.78], [0.5, 0.6]]);
  const card = "[data-tour-backdrop] ~ [role=dialog]";
  expect(await overlaps(page, `${MENU}, ${card}`)).toEqual([]);
  await page.locator(MENU).getByText("Mebel", { exact: true }).click();
  await expect(page.locator(MENU).getByText("Stul", { exact: true })).toBeVisible();
  expect(await overlaps(page, `${MENU}, ${card}`)).toEqual([]);
  await page.locator(MENU).getByText("Stul", { exact: true }).click();
  await expect(page.getByText("3/7")).toBeVisible({ timeout: 20_000 });
});

for (const app of [false, true]) {
  test(`the header over a 2D plan holds all its buttons (${app ? "app" : "browser"})`, async ({ page, api }) => {
    await signIn(page, api);
    await page.goto(`/studio/room-1/mebel${app ? "?app=1" : ""}`);
    await studioReady(page, api);
    await page.getByRole("switch", { name: /2D/ }).click();
    await expect(page.locator("header").getByRole("button", { name: "Bekor qilish" })).toBeVisible();
    expect(await overlaps(page, HEADER, app)).toEqual([]);
  });
}
