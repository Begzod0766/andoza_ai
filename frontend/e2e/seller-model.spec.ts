import { expect, signIn, test } from "./fixtures";

test("a signed-in seller uploads a ready GLB, edits dimensions and keeps moderation", async ({ page, api }) => {
  await signIn(page, api);
  api.on("GET", "/seller/store", () => ({ id: "shop", status: "approved", name: "Mebel", is_active: true }));
  for (const section of ["orders", "wallpapers", "materials"]) api.on("GET", "/seller/" + section, () => []);
  const models: Record<string, unknown>[] = [];
  api.on("GET", "/seller/furniture", () => ({ items: models, total: models.length, page: 1, per_page: 100 }));
  api.on("POST", "/seller/furniture", async ({ route }) => {
    const req = route.request();
    const data = await new Response(new Uint8Array(req.postDataBuffer()!), {
      headers: { "Content-Type": req.headers()["content-type"] },
    }).formData();
    models.push({
      id: "model", status: "pending", is_active: false, name_uz: data.get("name_uz"),
      category: data.get("category"), placement: data.get("placement"),
      footprint_w: Number(data.get("footprint_w")), footprint_d: Number(data.get("footprint_d")),
      height_cm: Number(data.get("height_cm")), filename: (data.get("file") as File).name,
    });
    return api.reply(201, models[0]);
  });
  api.on("PATCH", "/seller/furniture/model", ({ body }) => Object.assign(models[0], body));

  await page.goto("/profile");
  await page.getByText("Sotuvchi paneli", { exact: true }).click();
  await page.getByRole("button", { name: /Yangi model/ }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Nomi", { exact: true }).fill("Sinov stoli");
  await form.getByLabel("Turi", { exact: true }).selectOption("stol");
  await expect(form.getByText(/50 MB/)).toBeVisible();
  await form.locator('input[accept=".glb"]').setInputFiles("public/models/table_boconcept_hauge.glb");
  const width = form.getByLabel("Eni", { exact: true });
  const depth = form.getByLabel("Chuqurligi", { exact: true });
  await expect(width).toHaveValue(/^[1-9]/);
  await width.fill("149,75");
  await depth.fill("80");
  await form.getByLabel("Balandligi", { exact: true }).fill("75");
  await expect.poll(() => form.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await form.getByRole("button", { name: "Yuklash", exact: true }).click();
  await expect(page.getByText("149.75 × 80 × 75 sm")).toBeVisible();
  expect(models[0]).toMatchObject({ category: "stol", filename: "table_boconcept_hauge.glb", placement: "pol" });
  await page.getByTitle("Tahrirlash", { exact: true }).click();
  await expect(width).toHaveValue("149.75");
  await depth.fill("82.5");
  await form.getByRole("button", { name: "Saqlash", exact: true }).click();
  await expect(page.getByText("149.75 × 82.5 × 75 sm")).toBeVisible();
  expect(models[0]).toMatchObject({ status: "pending", is_active: false });
  expect(api.calls.filter(c => c.startsWith("POST ") && c !== "POST /events")).toEqual(["POST /seller/furniture"]);
});
