/** Mebel on paper, in 3D and on a narrow phone: what a real browser does with the page, its PDF and its labels. */
import type { Page } from "@playwright/test";
import { test, expect, signIn } from "./fixtures";
import { MebelMock } from "./mebelApi";
import type { MockApi } from "./mockApi";

const PRICES = {
  sheets: { board16: 480000, board18: 12556000, back: 120000, mdfM2: 1450000 }, cutPerSheet: 40000, markupPercent: 20,
  hardware: { leg: 3000, confirmat: 300, shelfPin: 200, nail: 50, hinge: 12000, handle: 25000, hanger: 9000, slide: 90000 },
  bandingPerMeter: { "0.4": 3000, "2": 5000 },
};
const cabinet = (n: number, over: object = {}) => ({
  id: `p1-c${n}`, type: "base", label: `M${n}`, width: 600, height: 720, depth: 560, shelves: 1, position: { x: (n - 1) * 600, z: 0 }, ...over,
});
const KITCHEN = [
  cabinet(1), cabinet(2, { drawers: 4 }), cabinet(3, { width: 800 }), cabinet(4, { type: "tall", height: 2100, shelves: 5 }),
  cabinet(5, { type: "wall", depth: 300, position: { x: 0, z: 0 } }), cabinet(6, { type: "wall", depth: 300, position: { x: 600, z: 0 } }),
];

/** A project of these cabinets, opened; `window.print` notes what the page held when it was called. */
async function open(page: Page, api: MockApi, cabinets: object[], defaults: object = {}, freeParts: object[] = []) {
  await page.addInitScript(() => {
    window.print = () => {
      const image = document.querySelector<HTMLImageElement>("[data-testid=mebel-print] img");
      (window as { printed?: number[] }).printed = [...((window as { printed?: number[] }).printed ?? []), image?.complete ? image.naturalWidth : 0];
    };
  });
  const mebel = new MebelMock(api);
  mebel.priceBook = PRICES;
  const { data } = mebel.add("p1", "Oshxona");
  data.cabinets = cabinets as never;
  data.freeParts = freeParts as never;
  Object.assign(data.defaults as object, defaults);
  await signIn(page, api);
  await page.goto("/mebel/p1");
  return mebel;
}
const exportAs = async (page: Page, item: RegExp) => {
  await page.getByRole("button", { name: "Eksport" }).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const freePart = (n: number, over: object = {}) => ({
  id: `p1-f${n}`, label: `D${n}`, name: "Panel", length: 80 + ((n * 37) % 181), width: 80 + ((n * 53) % 171), qty: 1, material: "board", grain: "length",
  edges: { L1: null, L2: null, W1: null, W2: null }, ...over,
});
const printed = (page: Page) => page.evaluate(() => (window as { printed?: number[] }).printed ?? []);
const pages = async (page: Page) =>
  (await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type \/Page\b/g)!.length;
/** How much wider than the phone the page is, px: its own `innerWidth` grows with a page that is too wide. */
const sideways = (page: Page, width: number) => page.evaluate((w) => Math.max(0, document.documentElement.scrollWidth - w), width);
const noWebGL = (page: Page) => page.addInitScript(() => {
  const real = HTMLCanvasElement.prototype.getContext as (type: string, ...rest: unknown[]) => unknown;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    return /webgl/.test(type) ? null : real.call(this, type, ...rest);
  } as never;
});

test("birinchi PDFda 3D rasm bor: yangi ochilgan sahifada ham, 3D yashirilgan bo'lsa ham", async ({ page, api, isMobile }) => {
  await open(page, api, KITCHEN);
  await exportAs(page, /PDF/);
  expect(await printed(page)).toEqual([1600]);
  await page.reload();
  if (isMobile) await page.getByRole("button", { name: "Natija", exact: true }).click();
  await page.getByRole("button", { name: "3D'ni yashirish" }).click();
  await exportAs(page, /PDF/);
  expect(await printed(page)).toEqual([1600]);
});

test("yorliqdan keyin shkaf o'zgarsa ham birinchi PDFda rasm bor", async ({ page, api }) => {
  await open(page, api, [cabinet(1)]);
  await exportAs(page, /Rulon/);
  await expect.poll(() => printed(page)).toHaveLength(1);
  await page.getByLabel("Eni, mm").fill("800");
  await exportAs(page, /PDF/);
  expect((await printed(page))[1]).toBe(1600);
});

test("PDFda har bir list va har bir yig'ish chizmasi bitta betda, qog'oz oq", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "the same print from a phone");
  await page.addInitScript(() => localStorage.setItem("andoza-theme", JSON.stringify({ state: { theme: "night", auto: false }, version: 0 })));
  await open(page, api, KITCHEN);
  await exportAs(page, /PDF/);
  await expect(page.locator("body")).not.toHaveCSS("background-color", "rgb(255, 255, 255)"); // night it is
  const all = await pages(page);
  for (const id of ["print-sheet", "print-assembly"]) {
    const count = await page.getByTestId(id).count();
    expect(count).toBeGreaterThan(0);
    const style = await page.addStyleTag({ content: `[data-testid=${id}] { display: none !important }` });
    expect(all - (await pages(page)), id).toBe(count);
    await style.evaluate((s: Element) => s.remove());
  }
  await page.emulateMedia({ media: "print" });
  for (const of of ["html", "body"]) await expect(page.locator(of)).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("listdagi yozuvlar qog'ozda mayda emas, bir betga sig'magan kesish tartibi sarlavhasi bilan davom etadi", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "the same print from a phone");
  const small = Array.from({ length: 90 }, (_, i) => freePart(i + 1));
  await open(page, api, [...KITCHEN, cabinet(7, { drawers: 3, position: { x: 3200, z: 0 } })], { kerf: 4 }, small);
  await exportAs(page, /PDF/);
  const all = await pages(page);
  const [sheets, more] = [await page.getByTestId("print-sheet").count(), await page.getByTestId("print-sheet-more").count()];
  const style = await page.addStyleTag({ content: "[data-testid=print-sheet] { display: none !important }" });
  expect(all - (await pages(page))).toBe(sheets + more); // none of them runs on to a page of its own
  await style.evaluate((s: Element) => s.remove());

  // as wide as the paper between its margins: every size on the page is the paper's
  await page.setViewportSize({ width: Math.round((277 / 25.4) * 96), height: 800 });
  await page.emulateMedia({ media: "print" });
  const found = await page.evaluate(() => {
    const points = (e: SVGGraphicsElement) => (Math.hypot(e.getScreenCTM()!.a, e.getScreenCTM()!.b) * parseFloat(getComputedStyle(e).fontSize) * 72) / 96;
    const of = (query: string) => [...document.querySelectorAll<SVGGraphicsElement>(`[data-testid=print-sheet] ${query}`)].map(points);
    return {
      ids: of("[data-part-id] text[font-weight]"), sizes: of("[data-part-id] :is(tspan, text:not([font-weight]))"), cuts: of("[data-cut] text"),
      cutPages: [...document.querySelectorAll("[data-testid=print-sheet-more]:has(li)")].map((e) => [e.querySelector("h2")!.textContent, e.querySelector("li")!.textContent, e.querySelector("p")?.textContent]),
    };
  });
  expect(found.ids.length).toBeGreaterThan(150);
  expect(Math.min(...found.ids)).toBeGreaterThan(6.8);
  expect(Math.min(...found.sizes)).toBeGreaterThan(5.8);
  expect(Math.min(...found.cuts)).toBeGreaterThan(6.4);
  expect(found.cutPages.some(([, first]) => !first!.startsWith("1."))).toBe(true);
  for (const [title, , heading] of found.cutPages) {
    expect(title).toMatch(/List \d+ \/ \d+/);
    expect(heading).toBe("Kesish tartibi");
  }
});

test("rulonda yorliq qancha bo'lsa bet ham shuncha: oxirida bo'sh yorliq yo'q", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "the same print from a phone");
  await open(page, api, [cabinet(1)]);
  await exportAs(page, /Rulon/);
  await expect.poll(() => printed(page)).toHaveLength(1);
  expect(await pages(page)).toBe(await page.getByTestId("label").count());
});

test("WebGL'siz qurilmada loyiha va ishchi sahifasi ochiladi, PDF rasmsiz chiqadi", async ({ page, api, isMobile }) => {
  await noWebGL(page);
  await open(page, api, [cabinet(1)]);
  await expect(page.getByLabel("Eni, mm")).toBeVisible();
  await exportAs(page, /PDF/);
  expect(await printed(page)).toEqual([0]);
  await expect(page.getByTestId("mebel-print").getByRole("img", { includeHidden: true }).first()).toBeAttached();
  if (isMobile) await page.getByRole("button", { name: "Natija", exact: true }).click();
  await expect(page.getByText("Bu qurilmada 3D ko'rinish ishlamaydi.")).toBeVisible();
  await expect(page.getByRole("table", { name: "Detallar" })).toBeVisible();

  await page.goto("/d/sinov-havola?p=M1-01");
  await page.getByRole("button", { name: /3D/ }).click();
  await expect(page.getByText("Bu qurilmada 3D ko'rinish ishlamaydi.")).toBeVisible();
  await expect(page.getByTestId("workshop-part")).toBeVisible();
});

test("3D'ni aylantirish detal tanlamaydi, bosish tanlaydi", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "a finger: CabinetView.test.tsx");
  await open(page, api, [cabinet(1)]);
  const canvas = page.locator("canvas");
  // not the 300 × 150 canvas before sizing
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeGreaterThan(500);
  const chosen = page.getByRole("table", { name: "Detallar" }).locator("tr[aria-selected=true]");
  const box = (await canvas.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.waitForTimeout(500); // the first frames
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 6 });
  await page.mouse.move(x + 6, y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(chosen).toHaveCount(0);
  // a wheel turned while the button is held zooms it
  await page.mouse.down();
  await page.mouse.wheel(0, 200);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(chosen).toHaveCount(0);
  await page.mouse.click(x, y);
  await expect(chosen).toHaveCount(1);
});

for (const width of [360, 375]) {
  test(`${width} px telefonda menyu ekranda, teshik chizmasi joyida, tugmalar barmoqqa mos`, async ({ page, api, isMobile }) => {
    test.skip(!isMobile, "a phone's width");
    await page.setViewportSize({ width, height: 780 });
    await open(page, api, KITCHEN);
    await page.getByRole("button", { name: "Eksport" }).click();
    const menu = (await page.getByRole("menu").boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");

    // "Nusxa" and "Olib tashlash" under a finger; a new cabinet comes into view
    for (const name of ["Nusxa", "Olib tashlash"]) expect((await page.getByRole("button", { name }).first().boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await page.getByRole("button", { name: "+ Pastki" }).click();
    await expect(page.getByTestId("cabinet-M7")).toBeInViewport();

    await page.getByRole("button", { name: "Natija", exact: true }).click();
    await page.getByRole("tab", { name: "Teshiklar" }).click();
    await page.getByLabel("Detal", { exact: true }).selectOption("M4-01");
    const drawing = page.getByRole("img", { name: /^M4-01 / });
    await expect(drawing).toBeInViewport();
    expect(await sideways(page, width)).toBe(0);
  });

  test(`${width} px telefonda sahifa yonga surilmaydi, har bir summa bitta qatorda`, async ({ page, api, isMobile }) => {
    test.skip(!isMobile, "a phone's width");
    await page.setViewportSize({ width, height: 780 });
    const mebel = await open(page, api, Array.from({ length: 30 }, (_, i) => cabinet(i + 1, { type: "tall", width: 800, height: 2400 })),
      { facade: { kind: "mdf", materialId: null, thickness: 19, gap: 2 } }, [freePart(1, { name: "Stoleshnitsa dub sonoma 38 mm" }), freePart(2, { name: "Stoleshnitsa_dub_sonoma_38mm" })]);
    await expect(page.getByTestId("mebel-params").getByText("Stoleshnitsa dub sonoma 38 mm")).toBeVisible();
    expect.soft(await sideways(page, width), "settings").toBe(0);

    const prices = async (what: string) => {
      await page.getByRole("button", { name: "Natija", exact: true }).click();
      await page.getByRole("tab", { name: "Materiallar va narx" }).click();
      await expect(page.getByTestId("mebel-result").getByRole("table").first()).toBeVisible();
      expect.soft(await sideways(page, width), what).toBe(0);
      for (const table of await page.getByTestId("mebel-result").getByRole("table").all()) {
        expect.soft(await table.evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth), what).toBeLessThanOrEqual(0);
      }
    };
    await page.getByRole("button", { name: "Natija", exact: true }).click();
    await page.getByRole("tab", { name: "Detallar" }).click();
    await expect(page.getByTestId("mebel-result").getByText("Stoleshnitsa_dub_sonoma_38mm")).toBeVisible();
    expect.soft(await sideways(page, width), "cut list").toBe(0);
    await prices("prices");
    // every sum, in the table and in the bar over it: the word is written with the letter ʻ
    const sums = await page.evaluate(() => {
      const found: { text: string; lines: number }[] = [];
      const walk = document.createTreeWalker(document.querySelector("[data-testid=mebel-editor]")!, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(n);
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        if (/\d\s?so.m/.test(n.textContent!) && lines > 0) found.push({ text: n.textContent!, lines });
      }
      return found;
    });
    expect(sums.length).toBeGreaterThan(20);
    expect.soft(sums.filter((s) => s.lines > 1)).toEqual([]);

    // a price of nine digits in a font wider than the app's own, as a phone without it may have
    mebel.priceBook = { ...PRICES, sheets: { ...PRICES.sheets, board18: 123456789 } };
    await page.reload();
    await page.addStyleTag({ content: "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important }" });
    await prices("nine digits");
  });
}
