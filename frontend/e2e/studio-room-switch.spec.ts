/**
 * A tap on a neighbouring room in the whole-flat view opens that room without the view moving, and opens
 * the menu of what was tapped (src/lib/roomSwitch.ts). The room opened gets a new 3D page, so its camera
 * went back to the room's first view and the menu did not open (2026-12-28).
 */
import type { Page } from "@playwright/test";
import { test, expect, phoneOnly, signIn, studioReady } from "./fixtures";
import { room } from "./mockApi";

phoneOnly();

/** The middle of a room's mark, which stands over the room in the 3-D view. */
async function markAt(page: Page, name: string): Promise<{ x: number; y: number }> {
  const box = (await page.locator("[data-room-chip]").filter({ hasText: name }).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
/** Orbit damping can still change subpixel coordinates after the view looks stationary. */
async function still(page: Page): Promise<void> {
  let last: { x: number; y: number }[] = [];
  await expect(async () => {
    const previous = last;
    last = [await markAt(page, "Oshxona"), await markAt(page, "Mehmonxona")];
    expect(previous).toHaveLength(last.length);
    last.forEach(({ x, y }, i) => {
      expect(Math.hypot(x - previous[i].x, y - previous[i].y)).toBeLessThan(0.25);
    });
  }).toPass({ intervals: [600], timeout: 45_000 });
}

test("a tapped neighbour opens where it is seen, with its menu", async ({ page, api }) => {
  test.setTimeout(180_000);
  api.rooms.push(room("room-2", "apt-1", "Oshxona"));
  await signIn(page, api);
  await page.goto("/studio/room-1/ichkarida?focus=0");
  await studioReady(page, api);
  await still(page);

  // Turned by a finger, away from the view the room opens with.
  const opening = await markAt(page, "Oshxona");
  await page.mouse.move(300, 640);
  await page.mouse.down();
  await page.mouse.move(200, 640, { steps: 10 });
  await page.mouse.up();
  await still(page);
  const before = { oshxona: await markAt(page, "Oshxona"), mehmonxona: await markAt(page, "Mehmonxona") };
  expect(Math.hypot(before.oshxona.x - opening.x, before.oshxona.y - opening.y)).toBeGreaterThan(15);

  // The neighbour's floor and walls are under its mark; which of them is hit does not matter here.
  for (const dy of [45, 70, 95]) {
    await page.mouse.click(before.oshxona.x, before.oshxona.y + dy);
    if (await page.waitForURL(/room-2/, { timeout: 5000 }).then(() => true, () => false)) break;
  }
  await expect(page).toHaveURL(/room-2/);

  await expect(page.getByRole("dialog", { name: /^(Devor|Pol)$/ })).toBeVisible({ timeout: 30_000 });
  await still(page);
  for (const [name, was] of [["Oshxona", before.oshxona], ["Mehmonxona", before.mehmonxona]] as const) {
    const now = await markAt(page, name);
    expect(Math.hypot(now.x - was.x, now.y - was.y), `${name} moved on the screen`).toBeLessThan(6);
  }
});
