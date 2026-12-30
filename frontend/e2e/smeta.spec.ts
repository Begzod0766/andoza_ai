/** Smeta ko'rish: the room's estimate shows its total and lines, and is saved as it was shown. */
import { test, expect, signIn } from "./fixtures";

test("smeta jami va qatorlar bilan ko'rinadi, ko'rilgani saqlanadi", async ({ page, api, isMobile }) => {
  await signIn(page, api);
  await page.goto("/smeta/room-1");

  await expect(page.getByText(/2\s?412\s?750/).first()).toBeVisible();
  if (isMobile) {
    await expect(page.getByText("Laminat", { exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Hammasini yoyish", exact: true }).click();
  }
  for (const line of [/Devor bo.yog.i/, /^Laminat$/, /Elektr montaj/]) await expect(page.getByText(line).first()).toBeVisible();
  // The approximate part is told apart from the shop-priced lines.
  await expect(page.getByText(/taxminiy/i).first()).toBeVisible();
  await expect(page.getByText("Sinov Do'kon").first()).toBeVisible();

  await page.getByRole("button", { name: "Saqlash", exact: true }).click();
  await expect.poll(() => api.estimates.length).toBe(1);
  // Saved from the preview on screen, not recalculated (tahlil 03).
  const save = api.calls.find((c) => c.startsWith("POST /rooms/room-1/estimate") && !c.includes("preview"));
  expect(save).toBeTruthy();
  expect(api.calls.filter((c) => c === "POST /rooms/room-1/estimate/preview").length).toBeGreaterThanOrEqual(1);
});
