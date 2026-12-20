/** Studio'da material qo'yish: a wall painted from the surface's rings is saved and comes back on reload. */
import { test, expect, phoneOnly, signIn, studioReady, tapSurface } from "./fixtures";

phoneOnly();

type Saved = { state?: { designState?: { wallCoverings?: Record<string, { kind?: string; color?: string }> } } };
const painted = (body: unknown) =>
  Object.values((body as Saved).state?.designState?.wallCoverings ?? {}).filter((c) => c.kind === "paint" && c.color);

test("devorga rang qo'yiladi, saqlanadi va qayta ochilganda turadi", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/studio/room-1");
  await studioReady(page, api);
  expect(painted(api.roomSaves.at(-1))).toEqual([]);

  await tapSurface(page, "Devor");
  await page.getByRole("button", { name: "Rang", exact: true }).click();
  await page.getByRole("button", { name: "Krem", exact: true }).click();

  await expect.poll(() => painted(api.roomSaves.at(-1)).length, { timeout: 20_000 }).toBe(1);
  const colour = painted(api.roomSaves.at(-1))[0].color;
  expect(colour).toMatch(/^#[0-9a-f]{6}$/i);

  await page.reload();
  await studioReady(page, api);
  expect(painted(api.rooms[0]).map((c) => c.color)).toEqual([colour]);
  expect(painted(api.roomSaves.at(-1)).map((c) => c.color)).toEqual([colour]);
});
