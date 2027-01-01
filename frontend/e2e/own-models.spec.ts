/**
 * The user's own models («Yuklanganlar» in the floor ring) on a phone: still there when a room is opened,
 * added or switched, and one added elsewhere comes when the person returns to the page, without a reload.
 */
import type { Page } from "@playwright/test";
import { test, expect, phoneOnly, signIn, studioReady, tapSurface } from "./fixtures";
import { room, userModel } from "./mockApi";

phoneOnly();

const MENU = "[data-studio-popup] section button";

/** A model only this device knows of (a part taken off a catalog piece): the server's list does not bring it back. */
const LOCAL_ONLY = {
  id: "local-1", name: "Ajratilgan tortma", emoji: "📦", blobId: "local-1", modelPath: "", scale: 1,
  sizeM: { w: 0.5, d: 0.4, h: 0.3 }, hasTextures: false, category: "boshqa", placement: "pol", priceUzs: 0,
};

/** Opens the floor's ring at «Yuklanganlar» and expects exactly `names` there, then closes it. */
async function shelfHas(page: Page, names: string[]) {
  const menu = page.getByRole("dialog", { name: "Pol", exact: true });
  await expect(async () => {
    for (const [fx, fy] of [[0.5, 0.72], [0.5, 0.66], [0.45, 0.78], [0.5, 0.6], [0.35, 0.7]]) {
      const box = (await page.locator("canvas").first().boundingBox())!;
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      if (await menu.waitFor({ timeout: 1500 }).then(() => true, () => false)) return;
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }
    throw new Error("no point opens the floor's menu");
  }).toPass({ timeout: 60_000 });
  await page.locator(MENU).getByText("Mebel", { exact: true }).click();
  await page.locator(MENU).getByText("Yuklanganlar", { exact: true }).click();
  for (const name of names) await expect(page.locator(MENU).getByText(name, { exact: true })).toBeVisible();
  // Escape goes up one level at a time.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(page.locator(MENU)).toHaveCount(0, { timeout: 700 });
  }).toPass({ timeout: 15_000 });
}

test("the user's own models stay through opening, adding and switching rooms, and a new one comes on return", async ({ page, api }) => {
  test.setTimeout(240_000);
  api.userModels = [userModel("um-1", "Bobomning sandig'i")];
  api.on("POST", "/apartments/:id/rooms", ({ params, body }) => {
    const made = { ...room("room-2", params.id, String(body.name)), ...body, id: "room-2", apartment_id: params.id };
    api.rooms.push(made);
    return api.reply(201, made);
  });
  await signIn(page, api);
  // What the last visit left on this device.
  await page.addInitScript((entry) => {
    if (localStorage.getItem("andoza-ai-room-draft")) return;
    localStorage.setItem("andoza-ai-room-draft", JSON.stringify({ state: { userFurniture: [entry] }, version: 3 }));
  }, LOCAL_ONLY);

  await page.goto("/projects");
  await page.getByRole("button", { name: "Ochish: Mening uyim" }).click();
  await expect(page).toHaveURL(/\/studio\/room-1/);
  await studioReady(page, api);
  await page.evaluate(() => { (window as unknown as { samePage: boolean }).samePage = true; });
  await shelfHas(page, [LOCAL_ONLY.name, "Bobomning sandig'i"]);

  // A room added through the wall: the app opens it.
  await tapSurface(page, "Devor");
  await page.locator(MENU).getByText("Yangi xona", { exact: true }).click();
  await page.getByRole("button", { name: "Yaratish", exact: true }).click();
  await expect(page).toHaveURL(/\/studio\/room-2/, { timeout: 30_000 });
  await expect(page.getByText(/Saqlandi/).first()).toBeVisible({ timeout: 30_000 });
  await shelfHas(page, [LOCAL_ONLY.name, "Bobomning sandig'i"]);

  // And back to the first one.
  await page.getByRole("button", { name: "Ko'proq", exact: true }).click();
  await page.getByRole("button", { name: "Mehmonxona 1", exact: true }).click();
  await expect(page).toHaveURL(/\/studio\/room-1/, { timeout: 30_000 });
  await shelfHas(page, [LOCAL_ONLY.name, "Bobomning sandig'i"]);

  // One made elsewhere meanwhile (another device, /mebel).
  api.userModels = [...api.userModels, userModel("um-2", "Yangi javon")];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await shelfHas(page, [LOCAL_ONLY.name, "Bobomning sandig'i", "Yangi javon"]);
  expect(await page.evaluate(() => (window as unknown as { samePage?: boolean }).samePage)).toBe(true);
});
