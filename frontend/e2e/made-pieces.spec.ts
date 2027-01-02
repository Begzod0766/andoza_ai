/**
 * The pieces made on /mebel («Yasaganlarim») in the Studio, on a phone: placed from the rings they are drawn as big as
 * they were made, and what is changed, emptied or filled there is so in every room here, without a reload.
 */
import type { Page, TestInfo } from "@playwright/test";
import { test, expect, phoneOnly, signIn, studioReady, tapSurface } from "./fixtures";
import { boxGlb, madePiece, room, type MockApi } from "./mockApi";

phoneOnly();

const MENU = "[data-studio-popup] section button";
const FLOOR = "Oshxona · pastki qator", WALL = "Oshxona · tepa qator";
const floorRow = (over = {}, mm: [number, number, number] = [1800, 720, 560]) => madePiece("made-f", FLOOR, "floor", mm, over);
const wallRow = (over = {}) => madePiece("made-w", WALL, "wall", [1800, 700, 320], over);

interface Box { w: number; h: number; d: number; x: number; z: number; bottom: number }
/** The scene, as react-three-fiber tells the React devtools of it: `boxes()` is each placed piece as it is drawn, mm. */
async function watchScene(page: Page) {
  await page.addInitScript(() => {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const roots = new Set<any>(), win = window as any;
    win.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true, renderers: new Map(), checkDCE() {}, inject: () => 1, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
      onCommitFiberRoot(_: number, root: any) { if (root.containerInfo?.getState) roots.add(root.containerInfo); },
    };
    win.boxes = () => {
      const out: Record<string, any> = {};
      for (const store of roots) store.getState().scene?.traverse((group: any) => {
        const id = group.userData?.renderItemId;
        if (!id) return;
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        group.updateWorldMatrix(true, true);
        group.traverse((mesh: any) => {
          if (!mesh.isMesh || mesh.material?.name !== "fasad") return;
          const at = mesh.geometry.attributes.position, m = mesh.matrixWorld.elements;
          for (let i = 0; i < at.count; i++) {
            const p = [at.getX(i), at.getY(i), at.getZ(i)];
            for (let k = 0; k < 3; k++) {
              const v = (m[k] * p[0] + m[k + 4] * p[1] + m[k + 8] * p[2] + m[k + 12]) * 1000;
              lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v);
            }
          }
        });
        if (hi[0] > lo[0]) out[id] = { lo, hi };
      });
      return out;
    };
    /* eslint-enable @typescript-eslint/no-explicit-any */
  });
}

type Placed = { id: string; furniture_id: string };
const saved = (api: MockApi, id = "room-1") => ((api.rooms.find((r) => r.id === id)!.state as { furniture?: Placed[] }).furniture ?? []);

/** The one copy of `modelId` in the open room as it is drawn, or null when it is not. Width along its wall, whichever that is. */
async function drawn(page: Page, api: MockApi, modelId: string, roomId = "room-1"): Promise<Box | null> {
  const id = saved(api, roomId).find((f) => f.furniture_id === modelId)?.id;
  const box = id && (await page.evaluate(() => (window as unknown as { boxes(): Record<string, { lo: number[]; hi: number[] }> }).boxes()))[id];
  if (!box) return null;
  const [x, h, z] = box.hi.map((v, k) => v - box.lo[k]);
  return { w: Math.max(x, z), d: Math.min(x, z), h, x: (box.hi[0] + box.lo[0]) / 2, z: (box.hi[2] + box.lo[2]) / 2, bottom: box.lo[1] };
}
async function expectDrawn(page: Page, api: MockApi, modelId: string, want: Partial<Box> | null, roomId?: string) {
  await expect(async () => {
    const box = await drawn(page, api, modelId, roomId);
    if (!want) return expect(box).toBeNull();
    expect(box).not.toBeNull();
    for (const [k, v] of Object.entries(want)) expect(Math.abs(box![k as keyof Box] - v), `${k}: ${box![k as keyof Box]}, not ${v}`).toBeLessThanOrEqual(1);
  }).toPass({ timeout: 30_000 });
}

/** Opens the floor's ring: what stands on the floor is in the way of some of the points. */
async function openFloor(page: Page) {
  const menu = page.getByRole("dialog", { name: "Pol", exact: true });
  await expect(async () => {
    for (const [fx, fy] of [[0.5, 0.72], [0.5, 0.66], [0.45, 0.78], [0.5, 0.6], [0.35, 0.7], [0.62, 0.74]]) {
      const box = (await page.locator("canvas").first().boundingBox())!;
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      if (await menu.waitFor({ timeout: 1500 }).then(() => true, () => false)) return;
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }
    throw new Error("no point opens the floor's menu");
  }).toPass({ timeout: 60_000 });
}
const inMenu = (page: Page, text: string) => page.locator(MENU).getByText(text, { exact: true });
async function closeMenu(page: Page) {
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(page.locator(MENU)).toHaveCount(0, { timeout: 700 });
  }).toPass({ timeout: 15_000 });
}
const openRing = async (page: Page, surface: "Pol" | "Devor") => {
  await (surface === "Pol" ? openFloor(page) : tapSurface(page, surface));
  await inMenu(page, "Mebel").click();
};
/** The list is asked for again, as when the person comes back to the page from /mebel. */
const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
/** The Mebel stage, its panel open. */
async function openMebelStage(page: Page) {
  await page.getByRole("button", { name: "Ko'proq", exact: true }).tap();
  await page.getByRole("button", { name: /^Bosqich:/ }).tap();
  await page.getByTestId("menu-stage-list").getByRole("button", { name: "Mebel", exact: true }).tap();
}
const shot = (page: Page, info: TestInfo, name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), scale: "css" });

/** Each version's file, by its address. */
async function serveFiles(page: Page, api: MockApi) {
  await page.route("**/media/user-models/*.glb", (route) => {
    const row = api.userModels.find((m) => route.request().url().endsWith(String(m.url)));
    return row ? route.fulfill({ contentType: "model/gltf-binary", body: boxGlb(Number(row.size_w_m), Number(row.size_h_m), Number(row.size_d_m)) }) : route.fulfill({ status: 404, body: "" });
  });
}

test("made pieces are placed as they were made, and follow their project in every room without a reload", async ({ page, api }, info) => {
  test.setTimeout(300_000);
  api.userModels = [floorRow(), wallRow()];
  // In the other room stands a copy from before, with a size saved on it that is not for a room to have.
  api.rooms.push({ ...room("room-2", "apt-1", "Oshxona"), state: { furniture: [{ id: "old-copy", furniture_id: "made-f", name: FLOOR, x: 0, y: -1400, rotation: 0, scaleOverride: 1.4 }] } });
  await signIn(page, api);
  await watchScene(page);
  await serveFiles(page, api);
  await page.goto("/studio/room-1");
  await studioReady(page, api);
  await page.evaluate(() => { (window as unknown as { samePage: boolean }).samePage = true; });

  await openRing(page, "Pol");
  const madeLabel = inMenu(page, "Yasaganlarim");
  await expect(madeLabel).toBeVisible();
  expect(await madeLabel.evaluate(el => el.getClientRects().length)).toBe(1);
  await madeLabel.click();
  await expect(inMenu(page, FLOOR)).toBeVisible();
  await expect(inMenu(page, WALL)).toHaveCount(0);
  await shot(page, info, "1-floor-ring");
  await inMenu(page, FLOOR).click();
  await expectDrawn(page, api, "made-f", { w: 1800, h: 720, d: 560, bottom: 0 });

  await openRing(page, "Devor");
  await inMenu(page, "Yasaganlarim").click();
  await shot(page, info, "2-wall-ring");
  await inMenu(page, WALL).click();
  await expectDrawn(page, api, "made-w", { w: 1800, h: 700, d: 320, bottom: 1400 });
  await shot(page, info, "3-placed");
  const ids = saved(api).map((f) => f.id), hung = (await drawn(page, api, "made-w"))!;

  // Changed on /mebel: wider.
  api.userModels = [floorRow({ version: 2 }, [2100, 720, 560]), wallRow()];
  await comeBack(page);
  await expectDrawn(page, api, "made-f", { w: 2100, h: 720, d: 560, bottom: 0 });
  await expect(page.getByText("Mebel o'lchami o'zgardi, joyini tekshiring", { exact: true })).toBeVisible();
  await shot(page, info, "4-wider");
  expect(saved(api).map((f) => f.id)).toEqual(ids);

  // Emptied there: in no ring, no list, no view; and back in its place once it is filled again.
  api.userModels = [api.userModels[0], wallRow({ version: 2, is_empty: true, url: "" })];
  await comeBack(page);
  await expectDrawn(page, api, "made-w", null);
  await tapSurface(page, "Devor");
  await expect(inMenu(page, "Yangi xona")).toBeVisible();
  await expect(inMenu(page, "Mebel")).toHaveCount(0); // nothing else here hangs on a wall
  await closeMenu(page);
  const list = page.getByRole("button", { name: "Xonadagi buyumlar", exact: true });
  await expect(list).toHaveText("1");
  await shot(page, info, "5-emptied");
  api.userModels = [api.userModels[0], wallRow({ version: 3 })];
  await comeBack(page);
  await expectDrawn(page, api, "made-w", { ...hung });
  await expect(list).toHaveText("2");

  // The other room's copy is of the new size too, and its own saved one is not asked.
  await page.getByRole("button", { name: "Ko'proq", exact: true }).click();
  await page.getByRole("button", { name: "Oshxona", exact: true }).click();
  await expect(page).toHaveURL(/\/studio\/room-2/, { timeout: 30_000 });
  await expectDrawn(page, api, "made-f", { w: 2100, h: 720, d: 560, bottom: 0 }, "room-2");
  expect(saved(api, "room-2").map((f) => f.id)).toEqual(["old-copy"]);
  expect(await page.evaluate(() => (window as unknown as { samePage?: boolean }).samePage)).toBe(true);
});

test("an emptied piece is not in the 2D plan and the panel either, until it is filled again", async ({ page, api }, info) => {
  test.setTimeout(180_000);
  api.userModels = [floorRow(), wallRow()];
  api.rooms[0].state = { furniture: [
    { id: "f", furniture_id: "made-f", name: FLOOR, x: 1680, y: 0, rotation: -Math.PI / 2 },
    { id: "w", furniture_id: "made-w", name: WALL, x: 1800, y: 0, rotation: -Math.PI / 2, wallId: "B", elevationMm: 1400 },
  ] };
  await signIn(page, api);
  await watchScene(page);
  await serveFiles(page, api);
  await page.goto("/studio/room-1");
  await studioReady(page, api);
  await expectDrawn(page, api, "made-w", { w: 1800, h: 700, d: 320, bottom: 1400 });
  await openMebelStage(page);
  const panel = page.getByTestId("design-panel-scroll");
  // Its card, and its line among what stands in the room.
  await expect(panel.getByText(FLOOR, { exact: true })).toHaveCount(2);
  await expect(panel.getByText(WALL, { exact: true })).toHaveCount(2);
  api.userModels = [floorRow(), wallRow({ version: 2, is_empty: true, url: "" })];
  await comeBack(page);
  await expect(panel.getByText(WALL, { exact: true })).toHaveCount(0);
  await expect(panel.getByText(FLOOR, { exact: true })).toHaveCount(2);

  await page.getByTestId("design-panel-mobile").getByRole("button", { name: "Yopish", exact: true }).tap();
  await page.getByRole("switch", { name: "2D reja / 3D ko'rinish" }).tap({ timeout: 15_000 });
  const inPlan = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });
  await expect(inPlan(FLOOR).first()).toBeVisible();
  await expect(inPlan(WALL)).toHaveCount(0);
  await shot(page, info, "8-plan-emptied");
  api.userModels = [floorRow(), wallRow({ version: 3 })];
  await comeBack(page);
  await expect(inPlan(WALL).first()).toBeVisible();
  await shot(page, info, "9-plan-filled");
});

test("one too big for the room is said to be, and another account on the device has none of them", async ({ page, api }, info) => {
  test.setTimeout(240_000);
  api.userModels = [floorRow()];
  // At one of the two far walls: a tall one at a near wall is let out of the picture.
  api.rooms[0].state = { furniture: [{ id: "f", furniture_id: "made-f", name: FLOOR, x: 1680, y: 0, rotation: -Math.PI / 2 }] };
  await signIn(page, api);
  await watchScene(page);
  await serveFiles(page, api);
  await page.goto("/studio/room-1");
  await studioReady(page, api);
  await expectDrawn(page, api, "made-f", { w: 1800 });

  api.userModels = [floorRow({ version: 2 }, [4400, 2800, 560])];
  await comeBack(page);
  await expectDrawn(page, api, "made-f", { w: 4400, h: 2800 }); // not made smaller for the room
  await openMebelStage(page);
  const panel = page.getByTestId("design-panel-scroll");
  await expect(panel.getByText(`${FLOOR} xonaga sig'maydi: devordan chiqib turibdi. Suring, buring yoki o'lchamini mebel sahifasida o'zgartiring.`)).toBeVisible();
  await expect(panel.getByText(`${FLOOR}: balandligi shiftdan katta. O'lchamini mebel sahifasida o'zgartiring.`)).toBeVisible();
  await shot(page, info, "6-warnings");

  api.user = { ...api.user, id: "u-2", username: "boshqa" };
  api.userModels = [];
  api.rooms[0].state = {};
  await signIn(page, api); // after the first one's, so this is who the page finds signed in
  await page.goto("/studio/room-1");
  await expect.poll(async () => (await page.locator("canvas").first().boundingBox())?.width ?? 0, { timeout: 30_000 }).toBeGreaterThan(200);
  await openFloor(page);
  await expect(page.locator(MENU).first()).toBeVisible();
  const mebel = inMenu(page, "Mebel");
  if (await mebel.count()) {
    await mebel.click();
    await expect(inMenu(page, "Yasaganlarim")).toHaveCount(0);
  }
  await shot(page, info, "7-second-account");
  expect(await page.evaluate(() => localStorage.getItem("andoza-ai-room-draft"))).not.toContain("made-f");
});
