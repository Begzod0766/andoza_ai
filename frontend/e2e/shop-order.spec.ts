/**
 * Savat va buyurtma: a shop product goes into the cart and is ordered; the server prices it, a retry
 * makes no second order, and a price that changed under the buyer is shown before they confirm again
 * (tashqi tahlil 05, 06, 07, 10; PR #612).
 */
import type { Page } from "@playwright/test";
import { test, expect, signIn } from "./fixtures";
import type { MockApi } from "./mockApi";

type OrderBody = {
  dealer_name: string; payment_method: string | null; idempotency_key?: string; delivery_address: string;
  lines: Array<{ material_id: string; quantity: number; expected_unit_price_uzs?: number }>;
};

/** The white paint in the cart, the cart open. */
async function paintInCart(page: Page): Promise<void> {
  await page.goto("/dokon");
  await page.getByRole("tab", { name: "Materiallar" }).click();
  await page.getByRole("button", { name: /Oq emulsiya/ }).click();
  await page.getByRole("button", { name: "Savatga qo'shish" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Savat/ }).first().click();
  await expect(page.getByText("Oq emulsiya bo'yoq").first()).toBeVisible();
}

/** From the cart to the checkout, address and phone filled in. */
async function toCheckout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Buyurtma berish" }).click();
  await page.getByPlaceholder("Shahar, ko'cha, uy").fill("Toshkent, Chilonzor 5, 12-uy");
  await page.locator('input[type="tel"]').fill("+998 90 123 45 67");
}

const setPrice = (api: MockApi, id: string, price: number) => {
  (api.materials.find((m) => m.id === id) as { price_uzs: number }).price_uzs = price;
};

test("materialni savatga qo'shib buyurtma beriladi: to'lov yetkazganda, bitta buyurtma", async ({ page, api }) => {
  await signIn(page, api);
  await paintInCart(page);
  await expect(page.getByText(/45\s?000/).first()).toBeVisible();
  await toCheckout(page);

  // No online payment: both ways are paid to the courier on delivery, and the page says so (tahlil 10).
  await expect(page.getByText(/Onlayn to'lov yo'q/)).toBeVisible();
  await expect(page.getByRole("radio", { name: "Naqd (yetkazganda)" })).toBeChecked();
  await page.getByRole("radio", { name: "Karta (yetkazganda kuryerga)" }).click();
  await expect(page.getByRole("radio", { name: "Karta (yetkazganda kuryerga)" })).toBeChecked();

  // A double tap on confirm still makes one order (tahlil 06).
  await page.getByRole("button", { name: "Buyurtmani tasdiqlash" }).dblclick();

  await expect.poll(() => api.orders.length).toBe(1);
  await page.waitForTimeout(500);
  expect(api.orders).toHaveLength(1);
  const sent = api.orderRequests as OrderBody[];
  expect(new Set(sent.map((b) => b.idempotency_key)).size).toBe(1);
  expect(sent[0].idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
  expect(sent[0].payment_method).toBe("card");
  expect(sent[0].lines).toEqual([expect.objectContaining({ material_id: "m-paint-1", quantity: 1, expected_unit_price_uzs: 45_000 })]);

  const order = api.orders[0] as { dealer_name: string; delivery_address: string; total_uzs: number };
  expect(order.dealer_name).toBe("Sinov Do'kon");
  expect(order.delivery_address).toContain("Chilonzor");
  expect(order.total_uzs).toBe(45_000);
});

test("savat sahifa yangilanganda yo'qolmaydi", async ({ page, api }) => {
  await signIn(page, api);
  await paintInCart(page);
  await page.reload();
  await page.getByRole("button", { name: /^Savat/ }).first().click();
  await expect(page.getByText("Oq emulsiya bo'yoq").first()).toBeVisible();
  await expect(page.getByText(/45\s?000/).first()).toBeVisible();
});

test("narx o'zgarsa yangi narx ko'rsatiladi va qayta tasdiqlangandan keyin buyurtma beriladi", async ({ page, api }) => {
  await signIn(page, api);
  await paintInCart(page);
  await toCheckout(page);

  // The shop changes the price while the buyer is on the checkout (tahlil 05).
  setPrice(api, "m-paint-1", 50_000);
  await page.getByRole("button", { name: "Buyurtmani tasdiqlash" }).click();

  await expect(page.getByText(/Narxlar o'zgardi/)).toBeVisible();
  await expect(page.getByText(/50\s?000/).first()).toBeVisible();
  expect(api.orders).toHaveLength(0);

  await page.getByRole("button", { name: "Yangi narx bilan tasdiqlash" }).click();
  await expect.poll(() => api.orders.length).toBe(1);
  const last = api.orderRequests.at(-1) as OrderBody;
  expect(last.lines[0].expected_unit_price_uzs).toBe(50_000);
  expect((api.orders[0] as { total_uzs: number }).total_uzs).toBe(50_000);
});
