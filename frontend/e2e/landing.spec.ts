/** The public landing at "/": where its buttons go, the room's colour in the estimate, the studio demo. */
import { test, expect } from "./fixtures";
import uz from "../src/i18n/locales/uz.json" with { type: "json" };

const page_ = uz.landing.page;
const studio = uz.landing.studio;

test.beforeEach(async ({ page, api }) => {
  void api;
  // The brand intro plays once per session; it is not what these tests are about.
  await page.addInitScript(() => sessionStorage.setItem("andoza:landing-intro-seen", "1"));
  await page.goto("/");
  await expect(page.locator(".sum")).toHaveText("4 255 000 so'm");
});

test("tugmalar: Kirish, Bepul boshlash, Do'kon va Ustalar o'z sahifasiga olib boradi", async ({ page }) => {
  await expect(page.locator("header").getByRole("link", { name: page_.login })).toHaveAttribute("href", "/login");
  for (const link of await page.getByRole("link", { name: page_.start }).all()) await expect(link).toHaveAttribute("href", "/scan/draw");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: page_.shop })).toHaveAttribute("href", "/dokon");
  await expect(footer.getByRole("link", { name: page_.workers })).toHaveAttribute("href", "/ustalar");
  await expect(page.locator('a[href^="https://andozaai.uz"]')).toHaveCount(0);

  await page.locator("#price").getByRole("link", { name: page_.start }).click();
  await expect(page).toHaveURL(/\/scan\/draw$/);
});

test("rang almashtirish smetani o'zgartiradi", async ({ page }) => {
  await page.getByRole("button", { name: page_.clay, exact: true }).click();
  await expect(page.locator(".sum")).toHaveText("4 732 000 so'm");
  await expect(page.getByRole("button", { name: page_.clay, exact: true })).toHaveAttribute("aria-pressed", "true");

  // the sheet: the same room, with typed dimensions
  await page.getByRole("button", { name: page_.create }).click();
  const sheet = page.locator("#sheet");
  await expect(sheet.locator("#totals")).toContainText("4 732 000 so'm");
  await sheet.locator("#width").fill("5");
  await sheet.getByRole("button", { name: page_.walnut }).click();
  await expect(sheet.locator("#totals")).toContainText("7 364 000 so'm");
});

test("demo 04 bosqichni ochadi, tanlangan oboy smetaga o'tadi", async ({ page }) => {
  await page.getByRole("button", { name: page_.demo }).click();
  const nav = page.locator(".studio-nav");
  await expect(nav.locator("[aria-current=step]")).toContainText(studio.steps[3].name);
  await expect(page.locator(".studio-copy h2")).toHaveText(studio.steps[3].title);

  await page.locator(".studio-tools [data-finish='3']").click();
  await expect(page.locator("#studioReadout")).toContainText("2 412 000 so'm");

  await nav.locator("[data-jump='6']").click();
  await expect(nav.locator("[aria-current=step]")).toContainText(studio.steps[6].name);
  await expect(page.locator(".studio-tools .studio-line.total")).toContainText("6 269 000 so'm");
});

test("sahifa yon tomonga siljimaydi", async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
