import { test, expect, phoneOnly, signIn } from "./fixtures";

phoneOnly();

test("mobile plumbing keeps technical choices optional and clear of the menu", async ({ page, api }) => {
  test.setTimeout(150_000);
  Object.assign(api.rooms[0], { name: "Hammom", room_type: "hammom" });
  const items = ["Vanna 1", "Dush 2", "Rakovina 3", "Unitaz 4"].map((name_uz, i) => ({
    id: "fixture-" + i, name_uz, category: "boshqa", room_type: "hammom", store_id: "s",
    placement: "pol", glb_url: "/fixture.glb", footprint_w: 60, footprint_d: 50, price_uzs: 120000,
  }));
  api.on("GET", "/furniture", () => ({ items, total: items.length, page: 1, per_page: 50 }));
  await signIn(page, api);
  await page.goto("/studio/room-1");
  await expect(page.getByText(/Saqlandi/).first()).toBeVisible({timeout: 60_000});
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const menu = button("Ko'proq");
  const stage = page.getByRole("button", { name: /^Bosqich:/ });
  const dock = page.getByTestId("design-panel-mobile");
  await menu.tap();
  await stage.tap();
  await button("Quvurlar").tap();
  const advanced = dock.locator("summary").filter({ hasText: "Qo'shimcha sozlamalar" });
  await expect(advanced).toBeInViewport();
  await expect(dock.getByText("Asosiy quvur joyi", { exact: true })).toBeHidden();
  await dock.getByRole("button", { name: "Quvurlar", exact: true }).tap();
  await button("Rakovina").tap();
  await expect(dock.getByText("Rakovina 3")).toBeVisible();
  await button("Rakovina").tap();
  await advanced.tap();
  await expect(dock.getByText("Asosiy quvur joyi", { exact: true })).toBeVisible();
  await dock.getByRole("tab", { name: "Alohida" }).tap();
  await expect(dock.getByRole("tab", { name: "Alohida" })).toHaveAttribute("aria-selected", "true");
  expect(await dock.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await menu.tap();
  await expect(dock).not.toBeInViewport();
  await stage.tap();
  await page.getByTestId("menu-stage-list").getByRole("button", {name:"Jihozlar",exact:true}).tap();
  await expect(dock.getByText("Suv isitgich (boyler)")).toBeHidden();
  await dock.getByRole("button", { name: "Tayyor" }).tap();
  await expect(dock).not.toBeInViewport();
});
