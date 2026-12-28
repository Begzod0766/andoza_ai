/** The public landing at "/": where its buttons go, the room's colour in the estimate, the studio demo. */
import { test, expect } from "./fixtures";
import uz from "../src/i18n/locales/uz.json" with { type: "json" };

const page_ = uz.landing.page;
const studio = uz.landing.studio;

test.beforeEach(async ({ page, api }) => {
  void api;
  await page.goto("/");
  await expect(page.locator(".sum")).toHaveText("4 255 000 so'm");
  await expect(page.getByTestId("landing-intro")).toHaveCount(0);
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

test("birinchi ekrandan hisobga kirmasdan xona chizish mumkin", async ({ page, isMobile }) => {
  const start = page.locator(".hero .cta").getByRole("link", { name: page_.draw });
  await expect(start).toBeInViewport();
  if (isMobile) {
    // A guest who never turns the preview should not download the other 40 angles.
    expect(await page.evaluate(() => performance.getEntriesByType("resource").some(
      entry => /\/landing\/r\d+\.webp/.test(entry.name),
    ))).toBe(false);
  }
  await start.click();
  await expect(page.getByRole("heading", { name: uz.scan.draw.title })).toBeVisible();
});

test("ilova bo'limi birinchi ekrandan ochiladi, ikkala do'kon mavjud", async ({ page, isMobile }) => {
  await page.locator(".hero").getByRole("link", { name: page_.appLink }).click();
  const section = page.getByRole("region", { name: page_.appTitle });
  await expect(section.getByRole("link", { name: /App Store/ })).toBeInViewport();
  await expect(section.getByRole("link", { name: /Google Play/ })).toBeInViewport();
  await expect(section.locator(".app-qr")).toBeVisible({ visible: !isMobile });
  if (isMobile) {
    await page.getByRole("button", { name: page_.menu }).click();
    await expect(page.locator("#navlinks").getByRole("link", { name: page_.start })).toBeVisible();
  }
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
  await expect(page.locator("#goStage")).toBeHidden();
  await page.locator(".studio-foot").getByRole("link", { name: page_.draw }).click();
  await expect(page).toHaveURL(/\/scan\/draw$/);
});

test("sahifa yon tomonga siljimaydi", async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("tez scroll demo bosqichlarini tashlab ketmaydi", async ({ page }) => {
  await page.getByRole("button", { name: page_.demo }).click();
  const current = page.locator(".studio-nav [aria-current=step]");
  await page.locator('.studio-nav [data-jump="4"]').click();
  await expect(current).toHaveAttribute("data-jump", "4");
  await page.mouse.move(100, 250);
  for (const delta of [3200, 1500, 750, 300]) await page.mouse.wheel(0, delta);
  await expect(current).toHaveAttribute("data-jump", "5");
  await expect(page.locator(".studio-copy h2")).toBeInViewport();
  await page.mouse.wheel(0, -4200);
  await expect(current).toHaveAttribute("data-jump", "4");
  await page.locator("#backStage").click();
  await expect(current).toHaveAttribute("data-jump", "3");
  await page.locator('.studio-foot a[href="#features"]').click();
  await expect(page.locator("#features")).toBeInViewport();
});

test("telefonda tez surish faqat bitta bosqichga o'tadi", async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== "chromium");
  await page.getByRole("button", { name: page_.demo }).tap();
  const current = page.locator(".studio-nav [aria-current=step]");
  await page.locator('.studio-nav [data-jump="4"]').tap();
  const session = await page.context().newCDPSession(page);
  const ended = page.evaluate(() => new Promise<void>(resolve => {
    document.addEventListener("scrollend", () => resolve(), { once: true });
  }));
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 12, y: 735 }] });
  for (const y of [580, 390, 210, 85]) {
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 12, y }] });
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await ended;
  await expect(current).toHaveAttribute("data-jump", "5");
  await expect(page.locator(".studio-copy h2")).toBeInViewport();
  await page.locator('.studio-foot a[href="#features"]').tap();
  await expect(page.locator("#features")).toBeInViewport();
});
