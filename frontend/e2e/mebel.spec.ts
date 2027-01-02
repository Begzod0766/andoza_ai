/** Mebel: a furniture project's sizes are saved, survive a lost connection, and are never overwritten by an older copy. */
import type { Locator, Page } from "@playwright/test";
import { test, expect, signIn } from "./fixtures";
import { MebelMock } from "./mebelApi";
import type { MockApi } from "./mockApi";

const width = (page: Page) => page.getByLabel("Eni, mm");
const height = (page: Page) => page.getByLabel("Balandligi, mm");
const status = (page: Page) => page.getByTestId("mebel-editor").locator("header").getByRole("status");
/** Back to the list and in again without reloading the page, as the workshop does. */
async function reopen(page: Page, name: string) {
  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(width(page)).toBeVisible();
}

async function start(page: Page, api: MockApi, path = "/mebel/p1") {
  const mebel = new MebelMock(api);
  mebel.add("p1", "Oshxona");
  mebel.add("p2", "Shkaf");
  await signIn(page, api);
  await page.goto(path);
  return mebel;
}

test("saqlangan o'lcham qayta ochilganda turadi, keyingi tahrir uni o'chirmaydi", async ({ page, api }) => {
  const mebel = await start(page, api, "/mebel");
  await page.getByRole("link", { name: /Oshxona/ }).click();
  await width(page).fill("800");
  await expect.poll(() => mebel.cabinet("p1").width).toBe(800);
  await reopen(page, "Oshxona");
  await expect(width(page)).toHaveValue("800");
  await height(page).fill("900");
  await expect.poll(() => mebel.cabinet("p1").height).toBe(900);
  expect(mebel.cabinet("p1").width).toBe(800);
});

test("g'ildirak o'lchamni o'zgartirmaydi", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "no wheel on a phone");
  const mebel = await start(page, api);
  await width(page).click();
  const box = (await width(page).boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  // One notch at a time, as a hand turns it: a burst is taken as one scroll and steps nothing.
  for (const dy of [100, 100, 100, -100, -100]) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(300);
    await expect(width(page)).toHaveValue("600");
  }
  await page.waitForTimeout(1200);
  expect(mebel.saves).toHaveLength(0);
});

test("internet uzilsa o'zgarish yo'qolmaydi: qayta urinish, chiqishda savol, keyin tiklash", async ({ page, api, context }) => {
  const mebel = await start(page, api);
  await expect(width(page)).toBeVisible();
  let down = true;
  await page.route("**/api/v1/mebel/projects/p1", (route) => (down ? route.abort("internetdisconnected") : route.fallback()));
  await width(page).fill("810");
  await expect(status(page)).toContainText(/[Ss]aqlanmadi/);
  await expect(page.getByRole("button", { name: "Qayta urinish" })).toBeVisible();

  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  const ask = page.getByRole("dialog", { name: "O'zgarishlar saqlanmagan" });
  await ask.getByRole("button", { name: "Chiqish" }).click();
  await expect(page).toHaveURL(/\/mebel$/);
  down = false;

  // Another visit altogether: the edits come from this device.
  const again = await context.newPage();
  await again.route("**/*", (route) => (route.request().url().includes("/api/v1/") ? api.handle(route) : route.fallback()));
  await page.close();
  await signIn(again, api);
  await again.goto("/mebel/p1");
  await again.getByRole("button", { name: "Tiklash" }).click();
  await expect(width(again)).toHaveValue("810");
  await expect.poll(() => mebel.cabinet("p1").width).toBe(810);
  await expect(status(again)).toHaveText("Saqlandi");
});

test("ikki qurilma: eski nusxa yangisining ustidan yozilmaydi, egasi tanlaydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await expect(width(page)).toBeVisible();
  mebel.editElsewhere("p1", { height: 900 });
  await width(page).fill("820");
  const ask = page.getByRole("dialog", { name: "Bu loyiha boshqa joyda o'zgartirildi" });
  await expect(ask).toBeVisible();
  expect(mebel.cabinet("p1")).toMatchObject({ width: 600, height: 900 });
  await ask.getByRole("button", { name: "Boshqa nusxani ochish" }).click();
  await expect(height(page)).toHaveValue("900");
  await expect(width(page)).toHaveValue("600");

  mebel.editElsewhere("p1", { height: 950 });
  await width(page).fill("830");
  await ask.getByRole("button", { name: /Mening nusxamni/ }).click();
  await expect.poll(() => mebel.cabinet("p1")).toMatchObject({ width: 830, height: 900 });
  await expect(status(page)).toHaveText("Saqlandi");
});

test("eski sahifadagi Kesildi boshqa qurilmaning yangi loyihasini kesilgan qilmaydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await expect(width(page)).toBeVisible();
  mebel.editElsewhere("p1", { height: 900 });
  const cut = async () => {
    await page.getByRole("button", { name: "Kesildi", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Kesildi", exact: true }).click();
  };
  await cut();
  const ask = page.getByRole("dialog", { name: "Bu loyiha boshqa joyda o'zgartirildi" });
  await expect(ask).toContainText("undan oldingi nusxa ochiq");
  expect(mebel.rows[0].cut_at).toBeNull();
  await ask.getByRole("button", { name: "Boshqa nusxani ochish" }).click();
  await expect(height(page)).toHaveValue("900");
  await cut();
  await expect.poll(() => mebel.rows[0].cut_at).not.toBeNull();
});

test("saqlash yo'lda ekan qayta ochilsa ham oxirgi o'lcham ko'rinadi", async ({ page, api }) => {
  const mebel = await start(page, api, "/mebel");
  await page.route("**/api/v1/mebel/projects/p1", async (route) => {
    if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 1500));
    return route.fallback();
  });
  await page.getByRole("link", { name: /Oshxona/ }).click();
  await width(page).fill("700");
  await page.waitForTimeout(1100);
  await width(page).fill("710");
  await reopen(page, "Oshxona");
  await expect(width(page)).toHaveValue("710");
  await expect.poll(() => mebel.cabinet("p1").width, { timeout: 15_000 }).toBe(710);
  await expect(status(page)).toHaveText("Saqlandi");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(width(page)).toHaveValue("710");
});

test("eski o'lchamga qaytarilgan loyiha sekin saqlash paytida qayta ochilsa ham o'sha o'lchamda qoladi", async ({ page, api }) => {
  const mebel = await start(page, api);
  let land = () => {};
  const slow = new Promise<void>((r) => { land = r; });
  let puts = 0;
  await page.route("**/api/v1/mebel/projects/p1", async (route) => {
    if (route.request().method() === "PUT" && (puts += 1) === 1) await slow;
    return route.fallback();
  });
  await width(page).fill("701");
  await expect.poll(() => puts).toBe(1);
  await width(page).fill("600");
  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  await page.getByRole("link", { name: /Oshxona/ }).click();
  await expect(width(page)).toHaveValue("600", { timeout: 10_000 }); // it waits five seconds for that save
  land();
  await expect.poll(() => puts).toBeGreaterThan(1);
  await expect(status(page)).toContainText("Saqlandi");
  await expect(width(page)).toHaveValue("600");
  await expect.poll(() => mebel.cabinet("p1")).toMatchObject({ width: 600 });
});

test("hisobdan chiqish saqlanmagan loyihani so'ramasdan o'chirmaydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await expect(width(page)).toBeVisible();
  await page.route("**/api/v1/mebel/projects/p1", (route) => route.abort("internetdisconnected"));
  await width(page).fill("815");
  await expect(status(page)).toContainText(/[Ss]aqlanmadi/);
  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  await page.getByRole("dialog", { name: "O'zgarishlar saqlanmagan" }).getByRole("button", { name: "Chiqish" }).click();
  await expect(page).toHaveURL(/\/mebel$/);
  await page.evaluate(() => { history.pushState({ idx: 9 }, "", "/profile"); dispatchEvent(new PopStateEvent("popstate", { state: { idx: 9 } })); });
  const drafts = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("andoza-mebel-draft:")).length);
  const out = page.getByRole("main").getByRole("button", { name: "Chiqish" });
  await out.click();
  const ask = page.getByRole("dialog", { name: "Saqlanmagan mebel loyihasi bor" });
  await expect(ask).toContainText("Oshxona");
  await ask.getByRole("button", { name: "Bekor" }).click();
  expect(await drafts()).toBe(1);
  await out.click();
  await ask.getByRole("button", { name: "Chiqish" }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await drafts()).toBe(0);
  expect(mebel.cabinet("p1").width).toBe(600);
});

test("Chiqish kutayotganda band turadi, Bekor uni to'xtatadi", async ({ page, api }) => {
  await start(page, api);
  await expect(width(page)).toBeVisible();
  await page.route("**/api/v1/mebel/projects/p1", (route) => (route.request().method() === "PUT" ? undefined : route.fallback())); // no answer
  await width(page).fill("815");
  await expect(status(page)).toContainText("Saqlanmoqda");
  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  await expect(page).toHaveURL(/\/mebel$/);
  await page.evaluate(() => { history.pushState({ idx: 9 }, "", "/profile"); dispatchEvent(new PopStateEvent("popstate", { state: { idx: 9 } })); });
  const out = page.getByRole("main").getByRole("button", { name: "Chiqish" });
  await out.click();
  await expect(out).toBeDisabled();
  await expect(out).toHaveAttribute("aria-busy", "true");
  await page.getByRole("dialog", { name: "Saqlanmagan mebel loyihasi bor" }).getByRole("button", { name: "Bekor" }).click();
  await expect(out).toBeEnabled();
  expect(api.calls).not.toContain("POST /auth/logout");
});

/** How much of a table a phone hides on the right until it is moved sideways. The app's own font (Inter)
 *  comes from a CDN, which is closed to these tests, and what stands in for it differs by machine: so
 *  Arial, or Liberation Sans of the same widths, spaced out to be as wide as Inter. */
async function hidden(table: Locator): Promise<number> {
  await table.page().addStyleTag({ content: '* { font-family: Arial, "Liberation Sans", sans-serif !important; letter-spacing: 0.05em !important; }' });
  return table.evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth);
}

const TABLES = {
  uz: { result: "Natija", parts: "Detallar", drilling: "Teshiklar", holes: "Teshiklar" },
  ru: { result: "Результат", parts: "Детали", drilling: "Присадка", holes: "Отверстия" },
  en: { result: "Result", parts: "Parts", drilling: "Drilling", holes: "Holes" },
};
for (const [language, name] of Object.entries(TABLES)) {
  test(`tor telefonda teshik chuqurligi va kromka surilmasdan to'liq ko'rinadi (${language})`, async ({ page, api, isMobile }) => {
    test.skip(!isMobile, "a phone's width");
    api.user.language = language;
    const mebel = new MebelMock(api);
    // a tall side holds every kind of hole and the longest numbers
    Object.assign(mebel.add("p1", "Penal").data.cabinets[0], { type: "tall", height: 2100, shelves: 5, drawers: 0 });
    await signIn(page, api);
    for (const width of [360, 375]) {
      await page.setViewportSize({ width, height: 780 });
      await page.goto("/mebel/p1");
      await page.getByRole("button", { name: name.result, exact: true }).click();
      const list = page.getByRole("table", { name: name.parts });
      await expect(list).toBeVisible();
      expect(await hidden(list), `${width} px, cut list`).toBeLessThanOrEqual(0);
      await page.getByRole("tab", { name: name.drilling }).click();
      await page.locator("#mebel-drill-part").selectOption("M1-01");
      const holes = page.getByRole("table", { name: name.holes });
      expect(await hidden(holes), `${width} px, holes`).toBeLessThanOrEqual(0);
      await page.goto("/d/sinov-havola?p=M1-01");
      await expect(holes).toBeVisible();
      expect(await hidden(holes), `${width} px, a label's page`).toBeLessThanOrEqual(0);
    }
  });
}

/** The sign-in form, filled in with the mocks' own test account. */
async function fillSignIn(page: Page) {
  await page.getByPlaceholder("username").fill("sinov");
  await page.locator('input[type="password"]').first().fill("sinov-parol");
  await page.getByRole("button", { name: "Kirish", exact: true }).click();
}

test("boshqa tabda chiqib qayta kirilsa, ochiq loyiha o'z sahifasiga qaytadi", async ({ page, api, context }) => {
  new MebelMock(api).add("p1", "Oshxona");
  await page.goto("/mebel/p1");
  await fillSignIn(page);
  await expect(width(page)).toBeVisible();

  const other = await context.newPage();
  await other.route("**/*", (route) => (route.request().url().includes("/api/v1/") ? api.handle(route) : route.fallback()));
  await other.goto("/profile");
  await other.getByRole("main").getByRole("button", { name: "Chiqish" }).click();
  await expect(other).toHaveURL(/\/login/);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByPlaceholder("username")).toBeVisible();

  await fillSignIn(other);
  await expect(other).not.toHaveURL(/\/login/);
  await expect(page).toHaveURL(/\/mebel\/p1$/);
  await expect(width(page)).toHaveValue("600");
});

/** The browser remembers `api.user` as signed in. Not to be called on the sign-in form: it goes on by itself then. */
async function rememberUser(page: Page, api: MockApi) {
  await page.evaluate((user) => {
    localStorage.setItem("uy-tamir-auth", JSON.stringify({ state: { user, isAuthenticated: true }, version: 0 }));
  }, api.user);
}

// The browser puts a tab away, or its form is still loading, just when the person signs in in the other one.
for (const [when, away] of [["chetga olingan", true], ["formasi hali yuklanmagan", false]] as const) {
  test(`boshqa tabda qayta kirilganda ${when} tab ham o'z sahifasiga qaytadi`, async ({ page, api, context }) => {
    new MebelMock(api).add("p1", "Oshxona");
    api.signIn();
    await page.goto("/favicon.svg");
    await rememberUser(page, api);
    let load = () => {};
    const held = new Promise<void>((r) => { load = r; });
    await page.goto("/mebel/p1");
    await expect(width(page)).toBeVisible();
    if (!away) await page.route("**/assets/LoginPage-*.js", async (route) => { await held; await route.fallback(); });

    const other = await context.newPage();
    await other.route("**/*", (route) => (route.request().url().includes("/api/v1/") ? api.handle(route) : route.fallback()));
    await other.goto("/profile");
    await other.getByRole("main").getByRole("button", { name: "Chiqish" }).click();
    await expect(page).toHaveURL(/\/login/);
    if (away) {
      await expect(page.getByPlaceholder("username")).toBeVisible();
      await page.goto("about:blank");
    }
    await fillSignIn(other);
    await expect(other).not.toHaveURL(/\/login/);
    if (away) await page.goBack(); else load();
    await expect(page).toHaveURL(/\/mebel\/p1$/);
    await expect(width(page)).toHaveValue("600");
  });
}

test("sessiya tugaganda kirish sahifasi joyida turadi, u yoq-bu yoqqa sakramaydi", async ({ page, api }) => {
  await start(page, api);
  await expect(width(page)).toBeVisible();
  api.signedIn = false;
  const opened: string[] = [];
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) opened.push(new URL(f.url()).pathname); });
  api.on("GET", "/mebel/projects/:id", () => api.reply(401, { detail: "Not authenticated" }));
  await page.goto("/mebel/p1");
  await expect(page.getByPlaceholder("username")).toBeVisible();
  await page.getByPlaceholder("username").fill("sinov");
  await page.waitForTimeout(2000);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByPlaceholder("username")).toHaveValue("sinov");
  expect(opened.filter((p) => p === "/mebel/p1")).toHaveLength(1);
});

test("Chiqish javobsiz qolsa ham bir necha soniyada tugaydi", async ({ page, api }) => {
  await start(page, api, "/profile");
  await page.route("**/api/v1/auth/logout", () => undefined); // no answer
  await page.getByRole("main").getByRole("button", { name: "Chiqish" }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 12_000 });
  await expect(page.getByPlaceholder("username")).toBeVisible();
});

test("serversiz tugagan chiqishdan keyin kech kelgan javob odamni qaytarib kiritmaydi", async ({ page, api }) => {
  new MebelMock(api).add("p1", "Oshxona");
  api.signIn();
  await page.goto("/favicon.svg");
  await rememberUser(page, api);
  let answer = () => {};
  const held = new Promise<void>((r) => { answer = r; });
  for (const path of ["me", "logout"]) {
    await page.route(`**/api/v1/auth/${path}`, async (route) => { await held; await route.fallback().catch(() => {}); });
  }
  await page.goto("/profile");
  await page.getByRole("main").getByRole("button", { name: "Chiqish" }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 12_000 });
  answer();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem("uy-tamir-auth")!) as { state: { user: unknown } }).state.user)).toBeNull();
  await page.goto("/mebel");
  await expect(page.getByPlaceholder("username")).toBeVisible();
});

test("«Kirish» bosilgach forma o'zi eski hisobga o'tib ketmaydi", async ({ page, api }) => {
  api.signIn();
  await page.goto("/favicon.svg");
  await rememberUser(page, api);
  let [who, signedIn] = [() => {}, () => {}];
  const asked = new Promise<void>((r) => { who = r; });
  const answered = new Promise<void>((r) => { signedIn = r; });
  await page.route("**/api/v1/auth/me", async (route) => { await asked; await route.fallback().catch(() => {}); });
  let broken = false;
  page.on("requestfailed", (r) => { broken ||= r.url().endsWith("/auth/login"); });
  await page.route("**/api/v1/auth/login", async (route) => {
    await answered;
    await route.fulfill({ json: { user: { ...api.user, id: "u-2", name: "Vali" } } }).catch(() => {});
  });
  await page.goto("/login");
  await fillSignIn(page);
  who();
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(/\/login/);
  signedIn();
  await expect(page).toHaveURL(/\/projects/);
  expect(broken).toBe(false);
});

test("chiqishdan keyin qolgan tahrir yuborilmaydi va kirish formasini qayta yuklamaydi", async ({ page, api }) => {
  await start(page, api);
  await expect(width(page)).toBeVisible();
  let answer = () => {};
  const held = new Promise<void>((r) => { answer = r; });
  let puts = 0;
  await page.route("**/api/v1/mebel/projects/p1", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    puts += 1;
    if (puts > 1) return route.fulfill({ status: 401, json: { detail: "Not authenticated" } });
    await held;
    return route.fallback();
  });
  await width(page).fill("701");
  await expect.poll(() => puts).toBe(1);
  await width(page).fill("702");
  await page.getByRole("link", { name: /Loyihalar/ }).first().click();
  await expect(page).toHaveURL(/\/mebel$/);
  await page.evaluate(() => { history.pushState({ idx: 9 }, "", "/profile"); dispatchEvent(new PopStateEvent("popstate", { state: { idx: 9 } })); });
  await page.getByRole("main").getByRole("button", { name: "Chiqish" }).click();
  await page.getByRole("dialog", { name: "Saqlanmagan mebel loyihasi bor" }).getByRole("button", { name: "Chiqish" }).click();
  await page.getByPlaceholder("username").fill("keyingi odam");
  answer();
  await page.waitForTimeout(1500);
  await expect(page.getByPlaceholder("username")).toHaveValue("keyingi odam");
  expect(puts).toBe(1);
});

test("ilovada mehmon hisobga kirsa, saqlanmagan o'lchamlari u bilan o'tadi", async ({ page, api }) => {
  const mebel = new MebelMock(api);
  mebel.add("p1", "Oshxona");
  // As the mobile app: it writes the account into localStorage itself, at first from a static page of
  // the site (studioBootstrapUri), then opens the page.
  const openAs = async (id: string, isGuest: boolean, path: string) => {
    api.user = { ...api.user, id, is_guest: isGuest };
    api.signIn();
    await rememberUser(page, api);
    await page.goto(path);
  };
  await page.goto("/favicon.svg");
  await openAs("g-1", true, "/mebel/p1");
  await width(page).fill("");
  await height(page).fill("930");
  await expect(status(page)).toContainText(/[Ss]aqlanmadi/);
  page.on("dialog", (ask) => void ask.accept()); // "Leave site?": the app does not ask it
  await openAs("u-9", false, "/mebel");
  await page.getByRole("link", { name: /Oshxona/ }).click();
  await page.getByRole("button", { name: "Tiklash" }).click();
  await expect(height(page)).toHaveValue("930");
  await width(page).fill("640");
  await expect.poll(() => mebel.cabinet("p1")).toMatchObject({ width: 640, height: 930 });
});

test("bildirishnomalar PDF va yorliqlarga chop etilmaydi", async ({ page, api }) => {
  await page.addInitScript(() => { localStorage.removeItem("andoza.consent"); window.print = () => {}; });
  await start(page, api);
  await expect(width(page)).toBeVisible();
  // A deploy happened: the server's page names another build.
  await page.route((url) => url.pathname === "/", (route) => route.fulfill({
    contentType: "text/html", body: '<script type="module" src="/assets/index-yangi123.js"></script>',
  }));
  // Back to the app a minute later: it asks at once (not more often than every 30 s).
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 60_000;
    dispatchEvent(new Event("focus"));
  });
  const notices = [
    page.getByText("Yangi versiya tayyor."),
    page.getByText("Yorliqlar QR kodi uchun internet kerak", { exact: false }).first(),
    page.getByRole("button", { name: "Faqat zarurlari" }),
  ];
  await page.route("**/workshop-link", (route) => route.abort("internetdisconnected"));
  await page.getByRole("button", { name: "Eksport" }).click();
  await page.getByRole("menuitem", { name: /Rulon/ }).click();
  for (const notice of notices) await expect(notice).toBeVisible();
  await page.emulateMedia({ media: "print" });
  for (const notice of notices) await expect(notice).toBeHidden();
});

test("orqaga qaytganda bir loyiha boshqasining manzilida ko'rinmaydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await expect(page.getByRole("heading", { name: "Oshxona" })).toBeVisible();
  await page.evaluate(() => { history.pushState({ idx: 1 }, "", "/mebel/p2"); dispatchEvent(new PopStateEvent("popstate", { state: { idx: 1 } })); });
  await expect(page.getByRole("heading", { name: "Shkaf", exact: true })).toBeVisible();
  await width(page).fill("840");
  await expect.poll(() => mebel.cabinet("p2").width).toBe(840);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Oshxona" })).toBeVisible();
  await expect(width(page)).toHaveValue("600");
  expect(mebel.cabinet("p1").width).toBe(600);
});

test("narx daftari 650.000 ni olti yuz ellik ming deb o'qiydi", async ({ page, api }) => {
  const mebel = await start(page, api);
  await page.getByRole("button", { name: "Narx daftari" }).click();
  await page.getByLabel(/LDSP.*18/).pressSequentially("650.000");
  await page.getByRole("button", { name: "Saqlash", exact: true }).click();
  await expect.poll(() => (mebel.priceBook.sheets as { board18?: number } | undefined)?.board18).toBe(650000);
});

test("yo'naltiruvchi turi saqlanadi, \"Kesildi\" qoida raqamini yuboradi, QR sahifa ham shu o'lchamni ko'rsatadi", async ({ page, api, isMobile }) => {
  const mebel = await start(page, api);
  Object.assign(mebel.cabinet("p1"), { drawers: 3 });
  await page.reload();
  await expect(width(page)).toBeVisible();
  await page.getByTestId("section-settings").locator("summary").click();
  await page.getByLabel("Tortma yo'naltiruvchisi").selectOption({ label: "Rolikli, 11 mm (Hettich)" });
  await expect(page.getByLabel("Quti shkaf ichidan torroq")).toHaveValue("25");
  await expect.poll(() => (mebel.rows[0].data.defaults as { slide?: unknown }).slide).toEqual({ type: "roller11", narrower: 25 });
  await expect(status(page)).toContainText("Saqlandi");

  await page.getByRole("button", { name: "Kesildi", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Kesildi", exact: true }).click();
  await expect(page.getByTestId("cut-at")).toBeVisible();
  expect(mebel.rows[0].cut_rules).toBe(2);

  // the drawer's bottom, 600 − 36 − 25 = 539 mm wide, here and on the workshop's phone
  if (isMobile) await page.getByRole("button", { name: "Natija", exact: true }).click();
  await expect(page.getByRole("row", { name: /Tortma tagi/ }).first()).toContainText("539");
  await page.goto("/d/sinov-havola?p=M1-08");
  await page.getByTestId("workshop-row").filter({ hasText: "Tortma tagi" }).first().click();
  await expect(page.getByTestId("workshop-part")).toContainText("539 × 500 × 4");
});

test("«Kesildi»dan keyin kesim, chizma va narx o'zgarmaydi: qayta yuklaganda ham", async ({ page, api, isMobile }) => {
  const mebel = await start(page, api);
  const { data } = mebel.rows[0];
  data.cabinets = [1, 2, 3, 4].map((n) => ({ ...data.cabinets[0], id: `c${n}`, label: `M${n}`, position: { x: (n - 1) * 600, z: 0 } }));
  (data.defaults as { useOffcuts?: boolean }).useOffcuts = true;
  mebel.offcuts = [{ id: "o1", material: "board", materialId: null, thickness: 18, length: 2000, width: 1200, source_project_id: null, created_at: "2026-11-01T10:00:00Z" }];
  mebel.priceBook = { sheets: { board16: 480000, board18: 556000, back: 120000, mdfM2: null }, cutPerSheet: 40000 };
  await page.reload();
  const bar = page.getByRole("group", { name: "Loyiha xulosasi" });
  const look = async () => {
    await expect(bar).toContainText("ta narxsiz qator");
    if (isMobile) await page.getByRole("button", { name: "Natija", exact: true }).click();
    await page.getByRole("tab", { name: "Raskroy" }).click();
    const sheets = page.getByTestId("mebel-result").getByTestId("sheet-outline");
    await expect(sheets.first()).toBeVisible();
    return { bar: await bar.textContent(), sheets: await sheets.evaluateAll((all) => all.map((s) => s.closest("svg")!.outerHTML)) };
  };
  const before = await look();
  expect(before.sheets.join()).toContain('viewBox="0 0 2000 1200"');
  await page.getByRole("button", { name: "Kesildi", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Kesildi", exact: true }).click();
  await expect(page.getByTestId("cut-at")).toBeVisible();
  expect(mebel.offcuts.map((o) => o.id)).not.toContain("o1");
  expect(await look()).toEqual(before);
  await page.reload();
  expect(await look()).toEqual(before);
  expect(mebel.saves).toHaveLength(0);
});

test("PDFda har bir detal chizmasi va teshiklar jadvali bilan bitta betda", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "the same print from a phone");
  const mebel = await start(page, api);
  const defaults = mebel.rows[0].data.defaults as { back: object };
  const back = defaults.back;
  const grooved = { ...back, kind: "hdf_groove", grooveDepth: 8, grooveOffset: 16 };
  const pages = async () => {
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
    return pdf.match(/\/Type \/Page\b/g)!.length;
  };
  const cases = [
    { cabinet: { drawers: 3 }, back },
    { cabinet: { drawers: 4, depth: 450 }, back },
    { cabinet: { drawers: 4, depth: 560 }, back: grooved },
    { cabinet: { drawers: 0, type: "tall", height: 2400, depth: 650, shelves: 8 }, back: grooved },
  ];
  for (const now of cases) {
    Object.assign(mebel.cabinet("p1"), now.cabinet);
    defaults.back = now.back;
    await page.reload();
    const parts = page.getByTestId("print-part");
    await expect(parts.first()).toBeAttached();
    const all = await pages();
    const count = await parts.count();
    await page.addStyleTag({ content: "[data-testid=print-part] { display: none !important }" });
    expect(all - (await pages()), JSON.stringify(now.cabinet)).toBe(count);
  }
});

test("Studiyaga yuborish: avval saqlaydi, GLB ni faqat bosilganda yuboradi", async ({ page, api }) => {
  const uploads: string[] = [];
  await page.route("**/api/v1/mebel/projects/p1/studio-model", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    const form = route.request().postDataBuffer()!.toString("latin1");
    uploads.push(form);
    const state_key = form.match(/name="state_key"\r\n\r\n([0-9a-f]+)/)?.[1];
    await route.fulfill({ json: { pieces: [{ part: "floor", state_key, is_empty: false }] } });
  });
  const mebel = await start(page, api);
  await width(page).fill("800");
  await width(page).blur();
  expect(uploads).toHaveLength(0);
  await page.getByRole("button", { name: "Studiyaga yuborish" }).click();
  const done = page.getByRole("button", { name: /Studiyada ✓/ });
  await expect(done).toBeVisible({ timeout: 15000 });
  expect(mebel.cabinet("p1").width).toBe(800);
  expect(uploads).toHaveLength(1);
  expect(uploads[0]).toContain(mebel.rows[0].updated_at);
  expect(uploads[0]).toContain('name="floor_glb"');
  expect(uploads[0]).toContain("glTF");
  expect(uploads[0]).toContain('"size_w_m":0.8');
  await done.click();
  await expect(page.getByText(/Polni bosing.*Yasaganlarim/).first()).toBeVisible();
  await width(page).fill("860");
  await width(page).blur();
  const update = page.getByRole("button", { name: "Studiyada yangilash" });
  await expect(update).toBeVisible();
  expect(uploads).toHaveLength(1);
  await update.click();
  await expect(done).toBeVisible();
  expect(uploads).toHaveLength(2);
  expect(uploads[1]).toContain('"size_w_m":0.86');
});

test("Studiyaga yuborish: boshqa qurilmadagi tahrirni bosib ketmaydi", async ({ page, api }) => {
  let writes = 0;
  await page.route("**/api/v1/mebel/projects/p1/studio-model", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    writes++;
    await route.fulfill({ status: 409, json: { detail: "changed" } });
  });
  const mebel = await start(page, api);
  const send = page.getByRole("button", { name: "Studiyaga yuborish" });
  await expect(send).toBeEnabled();
  mebel.editElsewhere("p1", { height: 930 });
  await send.click();
  const ask = page.getByRole("dialog", { name: "Bu loyiha boshqa joyda o'zgartirildi" });
  await expect(ask).toBeVisible();
  expect(writes).toBe(0);
  await ask.getByRole("button", { name: "Boshqa nusxani ochish" }).click();
  await expect(height(page)).toHaveValue("930");
});
