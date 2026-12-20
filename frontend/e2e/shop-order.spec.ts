/** Savat va buyurtma: a shop product goes into the cart and is ordered; the server prices it. */
import { test, expect, signIn } from "./fixtures";

test("materialni savatga qo'shib buyurtma beriladi", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/dokon");
  await page.getByRole("tab", { name: "Materiallar" }).click();
  await page.getByRole("button", { name: /Oq emulsiya/ }).click();
  await page.getByRole("button", { name: "Savatga qo'shish" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Savat/ }).first().click();

  await expect(page.getByText("Oq emulsiya bo'yoq").first()).toBeVisible();
  await expect(page.getByText(/45\s?000/).first()).toBeVisible();
  await page.getByRole("button", { name: "Buyurtma berish" }).click();

  await page.getByPlaceholder("Shahar, ko'cha, uy").fill("Toshkent, Chilonzor 5, 12-uy");
  await page.locator('input[type="tel"]').fill("+998 90 123 45 67");
  await page.getByRole("button", { name: /Buyurtmani tasdiqlash|Yangi narx bilan tasdiqlash/ }).click();

  await expect.poll(() => api.orders.length).toBe(1);
  const order = api.orders[0] as { dealer_name: string; delivery_address: string; total_uzs: number; lines: Array<{ material_id: string; quantity: number }> };
  expect(order.dealer_name).toBe("Sinov Do'kon");
  expect(order.delivery_address).toContain("Chilonzor");
  expect(order.lines).toEqual([expect.objectContaining({ material_id: "m-paint-1", quantity: 1 })]);
  expect(order.total_uzs).toBe(45_000);
  // Placed once, whatever the screen does next.
  await page.waitForTimeout(500);
  expect(api.calls.filter((c) => c === "POST /orders")).toHaveLength(1);
});
