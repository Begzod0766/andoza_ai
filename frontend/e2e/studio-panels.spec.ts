import { test, expect, phoneOnly, signIn } from "./fixtures";

phoneOnly();

test("phone renovation panels keep common choices accessible", async ({page, api}, info) => {
  test.setTimeout(480_000);
  Object.assign(api.rooms[0], {name: "Hammom", room_type: "hammom"});
  const items = ["hammom", "boshqa", "shkaf", "stul"].map((category, i) => ({
    category, id: "model-" + i, name_uz: ["Vanna", "Gilam", "Shkaf", "Stul"][i],
    room_type: "hammom", store_id: "s", placement: "pol", glb_url: "/fixture.glb",
    footprint_w: 60, footprint_d: 50, price_uzs: 120000,
  }));
  api.on("GET", "/furniture", () => ({ items, total: items.length, page: 1, per_page: 50 }));
  await signIn(page, api);
  await page.goto("/studio/room-1");
  await expect(page.getByText(/Saqlandi/).first()).toBeVisible({timeout: 60_000});
  const dock = page.getByTestId("design-panel-mobile");
  const body = page.getByTestId("design-panel-scroll");
  const button = (name: string) => body.getByRole("button", {name, exact: true});
  const summary = (text: string) => body.locator("summary").filter({hasText: text});
  async function open(name: string) {
    await page.getByRole("button", {name:"Ko'proq", exact:true}).tap();
    await page.getByRole("button", {name:/^Bosqich:/}).tap();
    await page.getByTestId("menu-stage-list").getByRole("button", {name, exact:true}).tap();
    await expect(dock).toBeInViewport({ratio:0.95});
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBe(0);
    expect(await body.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const largeTargets = ["Bo'yoq/Oboy", "Chiroq", "Mebel"].includes(name);
    expect(await body.evaluate((el, large) => [...el.querySelectorAll("button")].filter(
      b => b.offsetHeight && (large ? Math.min(b.offsetHeight, b.offsetWidth) < 44 : b.offsetHeight < 32)
    ).map(b => b.getAttribute("aria-label") || b.textContent), largeTargets)).toEqual([]);
    if (process.env.STUDIO_CAPTURE) {
      await body.screenshot({path: info.outputPath(name.replaceAll("/", "-") + ".png"), scale:"css"});
      console.log(name, await body.evaluate(el => ({
        screens: Math.round(el.scrollHeight / el.clientHeight * 10) / 10,
        small: [...el.querySelectorAll("button")].filter(b => b.offsetHeight && b.offsetHeight < 32).length,
      })));
    }
  }

  await open("Demontaj");
  const walls = body.getByRole("radiogroup", {name:"Devor A"});
  await expect(walls).toBeHidden();
  await summary("Devorlarni alohida tanlash").tap();
  await expect(walls).toBeVisible();

  await open("Suvoq");
  await body.getByRole("radio", {name:"20 mm"}).tap();
  await expect(body.getByText(/200%/)).toBeVisible();

  await open("Shpaklovka");
  await expect(body.getByRole("listbox").first()).toBeVisible();
  await open("Bo'yoq/Oboy");
  await body.getByRole("button", {name:/Yuzani almashtirish/}).tap();
  await button("Devor A").tap();
  await expect(body.getByRole("button", {name:/Yuzani almashtirish/})).toContainText("Devor A");

  await open("Pol");
  await expect(summary("Kafelni terish")).toHaveCount(0);
  await button("Kafel").tap();
  await summary("Kafelni terish").tap();
  await expect(body.getByText("Siljitib", {exact:true})).toBeVisible();

  await open("Montaj");
  await expect(body.getByText(/3D da devorni bosing/)).toBeVisible();
  await open("Chiroq");
  await expect(body.getByText("Tor nurli spot")).toBeVisible();
  await button("Texnik ma'lumot").tap();
  await expect(body.getByText(/2400 lm/).first()).toBeVisible();

  await open("Mebel");
  await button("Boshqa toifalar").tap();
  const search = body.getByRole("searchbox");
  await search.fill("nomavjud");
  await button("Filtrlarni tozalash").tap();
  await expect(search).toHaveValue("");
});
