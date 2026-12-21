/** Kirish: a wrong password is refused with a message, the right one opens the projects. */
import { test, expect } from "./fixtures";

test("kirish: noto'g'ri parol rad etiladi, to'g'risi loyihalarni ochadi", async ({ page, api }) => {
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/login/);

  await page.getByPlaceholder("username").fill("sinov");
  await page.locator('input[type="password"]').first().fill("xato-parol");
  await page.getByRole("button", { name: "Kirish", exact: true }).click();
  await expect(page.getByText("Foydalanuvchi nomi yoki parol noto'g'ri.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  await page.locator('input[type="password"]').first().fill("sinov-parol");
  await page.getByRole("button", { name: "Kirish", exact: true }).click();
  await expect(page).toHaveURL(/\/projects/);
  await expect(page.getByRole("heading", { name: "Mening loyihalarim" })).toBeVisible();
  await expect(page.getByText(/1 xona/).first()).toBeVisible();
  expect(api.calls).toContain("POST /auth/login");
});
