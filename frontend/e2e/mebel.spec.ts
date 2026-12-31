/** Mebel: a furniture project's sizes are saved, survive a lost connection, and are never overwritten by an older copy. */
import type { Page } from "@playwright/test";
import { test, expect, signIn } from "./fixtures";
import { MebelMock } from "./mebelApi";
import type { MockApi } from "./mockApi";

const width = (page: Page) => page.getByLabel("Eni, mm");
const height = (page: Page) => page.getByLabel("Balandligi, mm");
const status = (page: Page) => page.getByTestId("mebel-editor").locator("header").getByRole("status");
/** Back to the list and in again without reloading the page, as the workshop does. */
async function reopen(page: Page, name: string) {
  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(width(page)).toBeVisible();
}

async function start(page: Page, api: MockApi, path = "/mebel/p1") {
  const mebel = new MebelMock(api);
  mebel.add("p1", "Oshxona");
  mebel.add("p2", "Shkaf");
  await signIn(page, api);
  await page.goto(path);
  return mebel;
}

test("saqlangan o'lcham qayta ochilganda turadi, keyingi tahrir uni o'chirmaydi", async ({ page, api }) => {
  const mebel = await start(page, api, "/mebel");
  await page.getByRole("link", { name: /Oshxona/ }).click();
  await width(page).fill("800");
  await expect.poll(() => mebel.cabinet("p1").width).toBe(800);
  await reopen(page, "Oshxona");
  await expect(width(page)).toHaveValue("800");
  await height(page).fill("900");
  await expect.poll(() => mebel.cabinet("p1").height).toBe(900);
  expect(mebel.cabinet("p1").width).toBe(800);
});

test("g'ildirak o'lchamni o'zgartirmaydi", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "no wheel on a phone");
  const mebel = await start(page, api);
  await width(page).click();
  const box = (await width(page).boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  // One notch at a time, as a hand turns it: a burst is taken as one scroll and steps nothing.
  for (const dy of [100, 100, 100, -100, -100]) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(300);
    await expect(width(page)).toHaveValue("600");
  }
  await page.waitForTimeout(1200);
  expect(mebel.saves).toHaveLength(0);
});

test("internet uzilsa o'zgarish yo'qolmaydi: qayta urinish, chiqishda savol, keyin tiklash", async ({ page, api, context }) => {
  const mebel = await start(page, api);
  await expect(width(page)).toBeVisible();
  let down = true;
  await page.route("**/api/v1/mebel/projects/p1", (route) => (down ? route.abort("internetdisconnected") : route.fallback()));
  await width(page).fill("810");
  await expect(status(page)).toContainText(/[Ss]aqlanmadi/);
  await expect(page.getByRole("button", { name: "Qayta urinish" })).toBeVisible();

  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  const ask = page.getByRole("dialog", { name: "O'zgarishlar saqlanmagan" });
  await ask.getByRole("button", { name: "Chiqish" }).click();
  await expect(page).toHaveURL(/\/mebel$/);
  down = false;

  // Another visit altogether: the edits come from this device.
  const again = await context.newPage();
  await again.route("**/*", (route) => (route.request().url().includes("/api/v1/") ? api.handle(route) : route.fallback()));
  await page.close();
  await signIn(again, api);
  await again.goto("/mebel/p1");
  await again.getByRole("button", { name: "Tiklash" }).click();
  await expect(width(again)).toHaveValue("810");
  await expect.poll(() => mebel.cabinet("p1").width).toBe(810);
  await expect(status(again)).toHaveText("Saqlandi");
});

test("ikki qurilma: eski nusxa yangisining ustidan yozilmaydi, egasi tanlaydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await expect(width(page)).toBeVisible();
  mebel.editElsewhere("p1", { height: 900 });
  await width(page).fill("820");
  const ask = page.getByRole("dialog", { name: "Bu loyiha boshqa joyda o'zgartirildi" });
  await expect(ask).toBeVisible();
  expect(mebel.cabinet("p1")).toMatchObject({ width: 600, height: 900 });
  await ask.getByRole("button", { name: "Boshqa nusxani ochish" }).click();
  await expect(height(page)).toHaveValue("900");
  await expect(width(page)).toHaveValue("600");

  mebel.editElsewhere("p1", { height: 950 });
  await width(page).fill("830");
  await ask.getByRole("button", { name: /Mening nusxamni/ }).click();
  await expect.poll(() => mebel.cabinet("p1")).toMatchObject({ width: 830, height: 900 });
  await expect(status(page)).toHaveText("Saqlandi");
});

test("orqaga qaytganda bir loyiha boshqasining manzilida ko'rinmaydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await expect(page.getByRole("heading", { name: "Oshxona" })).toBeVisible();
  await page.evaluate(() => { history.pushState({ idx: 1 }, "", "/mebel/p2"); dispatchEvent(new PopStateEvent("popstate", { state: { idx: 1 } })); });
  await expect(page.getByRole("heading", { name: "Shkaf", exact: true })).toBeVisible();
  await width(page).fill("840");
  await expect.poll(() => mebel.cabinet("p2").width).toBe(840);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Oshxona" })).toBeVisible();
  await expect(width(page)).toHaveValue("600");
  expect(mebel.cabinet("p1").width).toBe(600);
});

test("narx daftari 650.000 ni olti yuz ellik ming deb o'qiydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await page.getByRole("button", { name: "Narx daftari" }).click();
  await page.getByLabel(/LDSP.*18/).pressSequentially("650.000");
  await page.getByRole("button", { name: "Saqlash", exact: true }).click();
  await expect.poll(() => (mebel.priceBook.sheets as { board18?: number } | undefined)?.board18).toBe(650000);
});
