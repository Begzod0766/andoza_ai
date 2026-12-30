/** Xona ochish va saqlash: a room opened from the projects is drawn and saved, guarded against overwrites. */
import { test, expect, phoneOnly, signIn, studioReady, tapSurface } from "./fixtures";
import { room } from "./mockApi";

test("xona loyihalardan ochiladi, saqlanadi va qayta ochilganda o'sha holat keladi", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/projects");
  await expect(page.getByText(/1 xona/).first()).toBeVisible();
  await page.getByRole("button", { name: "Ochish" }).first().click();
  await expect(page).toHaveURL(/\/studio\/room-1/);
  await studioReady(page, api);
  await expect(page.getByText(/Saqlandi/).first()).toBeVisible();

  const save = api.roomSaves[0] as { state?: { geometry?: { walls?: unknown[] } }; expected_updated_at?: string; geometry?: unknown };
  // The room's walls go back as they came, and the save says which version it changes (tahlil 01).
  expect(save.state?.geometry?.walls).toHaveLength(4);
  expect(save.expected_updated_at).toBe("2026-12-01T10:00:00.000Z");

  await page.reload();
  await studioReady(page, api);
  expect(api.calls.filter((c) => c === "GET /rooms/room-1").length).toBeGreaterThanOrEqual(2);
  await expect(page.getByText(/Saqlandi/).first()).toBeVisible();
});

test.describe("konflikt", () => {
  phoneOnly();

  test("xona boshqa qurilmada saqlangan bo'lsa, eski nusxa uning ustidan yozilmaydi", async ({ page, api }) => {
    await signIn(page, api);
    await page.goto("/studio/room-1");
    await studioReady(page, api);
    // Another device saves the room meanwhile: a new version, with its own wall colour.
    const room = api.rooms[0] as { updated_at: string; state: Record<string, unknown> };
    room.updated_at = "2026-12-20T12:00:00.000Z";
    room.state = { ...room.state, otherDevice: true };
    const saves = api.roomSaves.length;

    await tapSurface(page, "Devor");
    await page.getByRole("button", { name: "Rang", exact: true }).click();
    await page.getByRole("button", { name: "Krem", exact: true }).click();

    // The save names the version it was made from and is refused: the other device's save stands.
    await expect.poll(() => api.roomConflicts.length, { timeout: 20_000 }).toBeGreaterThan(0);
    expect(api.roomSaves.length).toBe(saves);
    expect(room.state.otherDevice).toBe(true);
  });
});

test("two-room project opens the original room, with manual choice available in the menu", async ({ page, api }) => {
  await signIn(page, api);
  api.apartments[0].first_room_id = "room-1";
  api.rooms.unshift(room("recent", "apt-1", "Yotoqxona"));
  await page.goto("/projects");
  await expect(page.getByRole("article")).toContainText("Mehmonxona");
  await page.getByRole("button", { name: "Ochish: Mening uyim" }).click();
  await expect(page).toHaveURL(/\/studio\/room-1\/ichkarida$/);
  await page.goto("/projects");
  await page.getByRole("button", { name: "Loyihani ochish" }).click();
  await expect(page).toHaveURL(/\/studio\/room-1\/ichkarida$/);
  await page.goto("/projects");
  await page.getByRole("button", { name: "Loyiha amallari" }).click();
  await page.getByRole("menuitem", { name: "Xonalar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Yotoqxona/ }).click();
  await expect(page).toHaveURL(/\/studio\/recent\/ichkarida$/);
});
