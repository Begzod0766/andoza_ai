/**
 * What an independent check found lost on 2027-01-02, in the steps it took: a part taken off a model deletes another
 * device's model of the same name; of two tabs on one room, the one saved removes the other's unsaved edit; and an edit
 * made with no connection is dropped once another device saves the room.
 */
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect, phoneOnly, signIn, studioReady } from "./fixtures";
import { userModel, type MockApi } from "./mockApi";

phoneOnly();

const offer = (page: Page) => page.getByTestId("room-draft-offer");
const ceilingOnServer = (api: MockApi) => Number(api.rooms[0].ceiling_h);
const more = (page: Page) => page.getByRole("button", { name: "Ko'proq", exact: true });

test("losing the 3D route waits for a deliberate retry even after reconnecting", async ({ page, context, api }) => {
  await signIn(page, api);
  const documents: string[] = [];
  page.on("request", (req) => { if (req.isNavigationRequest()) documents.push(req.url()); });
  const scene = /\/(?:assets\/ThreeDPage-[\w-]+\.js|src\/pages\/studio\/ThreeDPage\.tsx)(?:\?.*)?$/;
  await page.route(scene, async (route) => {
    await context.setOffline(true);
    await route.abort("internetdisconnected");
  }, { times: 1 });
  const failed = page.waitForEvent("requestfailed", (req) => scene.test(req.url()));
  await page.goto("/studio/room-1");
  await failed;
  const retry = page.locator("[data-update-banner]").getByRole("button", { name: "Qayta urinish" });
  await expect(retry).toBeDisabled();
  expect(documents).toHaveLength(1);
  await context.setOffline(false);
  await expect(retry).toBeEnabled();
  expect(documents).toHaveLength(1);
  await retry.click();
  await studioReady(page, api);
  await expect(page.getByTestId("scene-load")).toHaveCount(0, { timeout: 30_000 });
  expect(documents).toHaveLength(2);
});

/** One more tab of the same browser: its requests answered as the first one's are. */
async function openTab(context: BrowserContext, api: MockApi): Promise<Page> {
  const page = await context.newPage();
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.includes("/api/v1/")) return api.handle(route);
    return /^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/|data:|blob:|about:)/.test(url) ? route.fallback() : route.abort("blockedbyclient");
  });
  await page.addInitScript((user) => {
    localStorage.setItem("andoza.consent", JSON.stringify({ v: 1, choice: "essential", at: new Date().toISOString() }));
    localStorage.setItem("studio.tour.v4.done", "1");
    localStorage.setItem("studio.tapHint.seen", "1");
    localStorage.setItem("uy-tamir-auth", JSON.stringify({ state: { user, isAuthenticated: true }, version: 0 }));
  }, api.user);
  return page;
}

/** No save of the room gets out of this tab. */
const cutOff = (page: Page) =>
  page.route("**/api/v1/rooms/*", (route) => (route.request().method() === "PATCH" ? route.abort("internetdisconnected") : route.fallback()));

async function setCeiling(page: Page, mm: number) {
  await more(page).click();
  await page.getByRole("button", { name: "O'lcham, eshik va derazalar" }).click();
  await typeCeiling(page, mm);
}

/** In the sheet of the room's sizes, open already. */
async function typeCeiling(page: Page, mm: number) {
  await page.getByRole("button", { name: /^Shift balandligini tahrirlash/ }).click();
  const field = page.getByRole("textbox", { name: "Shift balandligi" });
  await field.fill(String(mm));
  await field.press("Enter");
  await expect(page.getByRole("button", { name: `Shift balandligini tahrirlash, ${mm} mm` })).toBeVisible();
}

/** The ceilings, in mm, of the unsaved copies of rooms this browser keeps. */
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage)
  .filter((k) => k.startsWith("andoza-ai-room-draft:"))
  .map((k) => Number(/"ceilingHeight":(\d+)/.exec(localStorage.getItem(k)!)?.[1])).sort());

test("a part taken off a model is removed, and the model of the same name from another device stays", async ({ page, api }) => {
  api.on("DELETE", "/user-models/:id", ({ params }) => { api.userModels = api.userModels.filter((m) => m.id !== params.id); });
  await signIn(page, api);
  // as the app before this kept a part: nothing but its picture tells it from a model
  await page.addInitScript(() => {
    if (localStorage.getItem("andoza-ai-room-draft")) return;
    localStorage.setItem("andoza-ai-room-draft", JSON.stringify({ version: 3, state: { userFurniture: [{
      id: "part-1", name: "Stul", emoji: "🧩", blobId: "part-1", modelPath: "", scale: 1, sizeM: { w: 0.12, d: 0.1, h: 0.4 },
      hasTextures: false, category: "boshqa", placement: "pol", priceUzs: 0,
    }] } }));
  });
  await page.goto("/studio/room-1");
  await studioReady(page, api);

  const lists = () => api.calls.filter((c) => c === "GET /user-models").length;
  const before = lists();
  api.userModels = [userModel("um-1", "Stul", { size_w_m: 1.2, size_d_m: 0.5, size_h_m: 0.9 })];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(lists).toBeGreaterThan(before);

  await more(page).click();
  await page.getByRole("button", { name: /^Bosqich:/ }).click();
  await page.getByTestId("menu-stage-list").getByRole("button", { name: "Mebel", exact: true }).click();
  const remove = page.getByTestId("design-panel-scroll").getByRole("button", { name: "Modelni o'chirish" });
  const card = (size: RegExp) => remove.locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]").filter({ hasText: size });
  await expect(card(/0[.,]12/)).toHaveCount(1);
  await card(/0[.,]12/).getByRole("button", { name: "Modelni o'chirish" }).click();
  await expect(card(/0[.,]12/)).toHaveCount(0);
  await page.waitForTimeout(1000); // time for a delete to go out
  expect(api.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  await expect(card(/1[.,]2/)).toHaveCount(1);
  expect(api.userModels).toHaveLength(1);
});

test("two tabs on one room: a save of one leaves what the other has not saved, and it is offered once that one is closed", async ({ page, api, context }) => {
  test.setTimeout(240_000);
  await signIn(page, api);
  await page.goto("/studio/room-1");
  await studioReady(page, api);
  const other = await openTab(context, api);
  await other.goto("/studio/room-1");
  await studioReady(other, api);

  await cutOff(page);
  await setCeiling(page, 3170);
  await expect.poll(() => kept(page)).toEqual([3170]);
  await setCeiling(other, 2860);
  await expect.poll(() => ceilingOnServer(api), { timeout: 30_000 }).toBe(2.86);
  await expect(other.getByText(/Saqlandi/).first()).toBeVisible();
  expect(await kept(other)).toEqual([3170]);

  // the first tab is still open: what it has not saved is its own
  await other.reload();
  await expect(other.getByText(/Saqlandi/).first()).toBeVisible({ timeout: 30_000 });
  await expect(offer(other)).toHaveCount(0);
  // and it is offered that itself, loaded again
  await page.reload();
  await expect(offer(page)).toBeVisible({ timeout: 30_000 });

  await page.close();
  await other.reload();
  await expect(offer(other)).toBeVisible({ timeout: 30_000 });
  expect(ceilingOnServer(api)).toBe(2.86);
  await other.getByRole("button", { name: "Tiklash", exact: true }).click();
  await expect.poll(() => ceilingOnServer(api), { timeout: 30_000 }).toBe(3.17);
  await expect.poll(() => kept(other)).toEqual([]);
});

for (const [how, title, words] of [
  ["made with no connection", "Saqlanmagan o'zgarishlar topildi", /serverga yetib bormagan\. Serverdagi nusxa esa shu orada yangilangan/],
  ["whose save had no answer", "Bu qurilmada o'zgarishlar topildi", /yetib borgan bo'lishi ham mumkin\. Serverdagi nusxa esa shu orada yangilangan/],
] as const) {
  test(`an edit ${how} is offered after another device saves the room later`, async ({ page, api, context }) => {
    await signIn(page, api);
    const documents: string[] = [];
    page.on("request", (req) => { if (req.isNavigationRequest()) documents.push(req.url()); });
    await page.goto("/studio/room-1");
    await studioReady(page, api);
    await cutOff(page);
    await context.setOffline(how === "made with no connection");
    await setCeiling(page, 3210);
    await expect.poll(() => kept(page)).toEqual([3210]);
    await page.waitForTimeout(3000); // the autosave has tried
    expect(documents).toHaveLength(1); // no late lighting import may reload the room
    const again = await openTab(context, api);
    await page.close();
    await context.setOffline(false);

    Object.assign(api.rooms[0], { name: "Yangi nom", updated_at: new Date(Date.now() + 60_000).toISOString() });
    await again.goto("/studio/room-1");
    await expect(offer(again)).toBeVisible({ timeout: 30_000 });
    await expect(again.getByRole("heading", { name: title })).toBeVisible();
    await expect(again.getByText(words)).toBeVisible();
    await expect(offer(again).getByRole("button")).toHaveText(["Serverdagi nusxani qoldirish", "Tiklash"]);
    await again.getByRole("button", { name: "Tiklash", exact: true }).click();
    await expect.poll(() => ceilingOnServer(api), { timeout: 30_000 }).toBe(3.21);
    await expect.poll(() => kept(again)).toEqual([]);
  });
}

for (const [when, offline] of [["while the save before it is on its way", false], ["with no connection, the answer to the save before it lost", true]] as const) {
  test(`an edit made ${when}, and the tab closed: with one device it is the one advised`, async ({ page, api, context }) => {
    await signIn(page, api);
    await page.goto("/studio/room-1");
    await studioReady(page, api);
    // the server has the save at once, and its answer never comes
    await page.route("**/api/v1/rooms/room-1", async (route) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      const { expected_updated_at: _, ...rest } = route.request().postDataJSON();
      Object.assign(api.rooms[0], rest, { updated_at: new Date().toISOString() });
      if (offline) await route.abort("connectionreset");
    }, { times: 1 });
    await setCeiling(page, 2900);
    await expect.poll(() => ceilingOnServer(api), { timeout: 30_000 }).toBe(2.9);
    if (offline) { await cutOff(page); await context.setOffline(true); }
    await typeCeiling(page, 2950);
    await expect.poll(() => kept(page)).toEqual([2950]);
    if (offline) await page.waitForTimeout(3000); // the autosave has tried
    const again = await openTab(context, api);
    await page.close();
    await context.setOffline(false);
    expect(ceilingOnServer(api)).toBe(2.9);

    await again.goto("/studio/room-1");
    await expect(offer(again)).toBeVisible({ timeout: 30_000 });
    await expect(again.getByRole("heading", { name: "Saqlanmagan o'zgarishlar topildi" })).toBeVisible();
    await expect(again.getByText(/serverga yetib bormagan\. Tiklaysizmi\?/)).toBeVisible();
    await expect(offer(again).getByRole("button")).toHaveText(["Tiklash", "Serverdagi nusxani qoldirish"]);
    await offer(again).getByRole("button").first().click();
    await expect.poll(() => ceilingOnServer(api), { timeout: 30_000 }).toBe(2.95);
    await expect.poll(() => kept(again)).toEqual([]);
  });
}

test("an edit not saved as the studio is left is offered in a second tab, the first one open still", async ({ page, api, context }) => {
  await signIn(page, api);
  await page.goto("/studio/room-1");
  await studioReady(page, api);
  await cutOff(page);
  await setCeiling(page, 3210);
  await expect.poll(() => kept(page)).toEqual([3210]);
  const other = await openTab(context, api);
  await other.goto("/studio/room-1");
  await studioReady(other, api);
  await expect(offer(other)).toHaveCount(0); // the room is open in the first
  await page.evaluate(() => { history.pushState(null, "", "/projects"); window.dispatchEvent(new PopStateEvent("popstate")); });
  await expect(more(page)).toHaveCount(0);
  await other.reload();
  await expect(offer(other)).toBeVisible({ timeout: 30_000 });
  await other.getByRole("button", { name: "Tiklash", exact: true }).click();
  await expect.poll(() => ceilingOnServer(api), { timeout: 30_000 }).toBe(3.21);
});
