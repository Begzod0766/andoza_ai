import { test, expect, phoneOnly, signIn, studioReady } from "./fixtures";
import { room } from "./mockApi";

phoneOnly();

const plan = {
  title: "Moviy xona", summary: "Ochiq moviy devorlar", warnings: [],
  walls: { main: { type: "paint", color: "#abcdef" } },
  floor: null, lights: [], furniture: [],
};
const historySet = { id: "old", status: "fallback", prompt: "eski tavsif", variants: [], fallback_plan: plan };
const picture = {
  name: "sample.png", mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
};

test.beforeEach(async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/studio/room-1/ichkarida");
  await studioReady(page, api);
  const unlock = page.getByRole("button", { name: "Tahrirlashni yoqish" });
  if (await unlock.isVisible()) await unlock.tap();
});

test("eski dizayn avtomatik qo'llanmaydi, rasm bo'lmasa tavsif yuborilmaydi", async ({ page, api }) => {
  api.on("GET", "/rooms/:id/ai-concepts/latest", () => historySet);
  const loaded = page.waitForResponse(/ai-concepts\/latest/);
  await page.getByRole("button", { name: "AI dizayner" }).tap();
  await loaded;
  await expect(page.getByRole("article", { name: plan.title })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Tayyor uslub" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "O'z so'zim bilan" }).tap();
  await page.getByLabel("Dizayn tavsifi").fill("Yorug' xona");
  await page.getByRole("tab", { name: "Rasmdan" }).tap();
  const send = page.getByRole("button", { name: "Rasmdan dizayn yaratish" });
  await expect(send).toBeDisabled();
  await page.getByLabel("Ilhom rasmi").setInputFiles(picture);
  await expect(send).toBeEnabled();
  await page.getByLabel("Rasmni olib tashlash").tap();
  await expect(send).toBeDisabled();
  expect(JSON.stringify(api.roomSaves)).not.toContain("#abcdef");
});

test("rasmdan dizaynni oldindan ko'rish, bekor qilish va tasdiqlash", async ({ page, api }) => {
  api.on("GET", "/rooms/:id/ai-concepts/latest", () => undefined);
  api.on("POST", "/rooms/:id/ai-design/image", () => plan);
  await page.getByRole("button", { name: "AI dizayner" }).tap();
  await page.getByRole("tab", { name: "Rasmdan" }).tap();
  await page.getByLabel("Ilhom rasmi").setInputFiles(picture);
  const send = page.getByRole("button", { name: "Rasmdan dizayn yaratish" });
  const preview = page.getByRole("dialog", { name: plan.title });
  await send.tap();
  await expect(preview.getByText(plan.summary)).toBeVisible();
  await preview.getByRole("button", { name: /Bekor/ }).tap();
  await expect(preview).toBeHidden();
  expect(JSON.stringify(api.roomSaves)).not.toContain("#abcdef");
  await send.tap();
  await preview.getByRole("button", { name: "Qo'llash" }).tap();
  await expect.poll(() => JSON.stringify(api.roomSaves)).toContain("#abcdef");
});

test("kech kelgan matn natijasi yangi xonaga yozilmaydi", async ({ page, api }) => {
  api.rooms.push(room("room-2", "apt-1", "Yotoqxona"));
  let release!: () => void;
  const delay = new Promise<void>((resolve) => { release = resolve; });
  api.on("GET", "/rooms/:id/ai-concepts/latest", () => undefined);
  api.on("POST", "/rooms/:id/ai-concepts", async () => {
    await delay;
    return { ...historySet, id: "late" };
  });
  await page.getByRole("button", { name: "AI dizayner" }).tap();
  await page.getByRole("tab", { name: "O'z so'zim bilan" }).tap();
  await page.getByLabel("Dizayn tavsifi").fill("Moviy xona");
  const result = page.waitForResponse(/room-1\/ai-concepts$/);
  await page.getByRole("button", { name: "Dizayn yaratish", exact: true }).tap();
  await expect.poll(() => api.calls).toContain("POST /rooms/room-1/ai-concepts");
  // Simulate the WebView switching rooms in the same SPA while the request is still in flight.
  await page.evaluate(() => {
    history.pushState(null, "", "/studio/room-2/ichkarida");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect.poll(() => api.calls).toContain("GET /rooms/room-2");
  release();
  await result;
  await expect.poll(() => api.calls).toContain("PATCH /rooms/room-2");
  await expect(page.getByText(plan.title, { exact: true })).toHaveCount(0);
  expect(JSON.stringify(api.roomSaves)).not.toContain("#abcdef");
});

test("uchta dizayn kartasi yoniga suriladi, nomlari kesilmaydi", async ({ page, api }) => {
  const labels = ["Asosiy variant", "Yorqin ranglar", "Noodatiy uyg‘unlik"];
  const heading = "AI taklif qilgan 3 ta dizayn";
  api.on("GET", "/rooms/:id/ai-concepts/latest", () => ({
    ...historySet, status: "done", fallback_plan: null,
    variants: ["safe", "bold", "unexpected"].map((kind) => ({
      kind, status: "ready", name: plan.title, idea: "Och rangli yog‘och pol va yashil naqshli gulqog‘oz xonaga yorug‘lik va o‘ziga xos shinamlik bag‘ishlaydi.", plan,
      image_url: "data:image/png;base64," + picture.buffer.toString("base64"),
      palette: ["#abcdef"], price_uzs: 4850000,
    })),
  }));
  await page.getByRole("button", { name: "AI dizayner" }).tap();
  const section = page.getByRole("region", { name: heading });
  await expect(section.getByText(heading, { exact: true })).toBeVisible();
  const list = section.getByRole("list");
  expect(await list.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  for (const name of labels) {
    const card = section.getByRole("article", { name });
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeInViewport({ ratio: 0.98 });
    await expect(card.getByText(name, { exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Qo'llash" })).toBeEnabled();
    expect(await card.locator("span:not([aria-hidden]), h4, p, button").evaluateAll(nodes =>
      nodes.filter(n => n.textContent && (n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight))
        .map(n => n.textContent))).toEqual([]);
  }
  expect(await list.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
});
