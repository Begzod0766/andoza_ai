/** The paid 360 picture is called «Render» in all three languages (owner's decision 2026-12-05). */
import { describe, expect, it } from "vitest";
import uz from "../locales/uz.json";
import ru from "../locales/ru.json";
import en from "../locales/en.json";

const all = (o: unknown): string[] =>
  typeof o === "string" ? [o] : o && typeof o === "object" ? Object.values(o).flatMap(all) : [];

describe("Render naming", () => {
  it("names the button, the sheet and the credit in each language", () => {
    expect(uz.render.nomi).toBe("Render");
    expect(ru.render.nomi).toBe("Рендер");
    expect(en.render.nomi).toBe("Render");
    expect(uz.render.boshlash).toBe("Render yaratish · 1 kredit");
    expect(ru.render.boshlash).toBe("Создать рендер · 1 кредит");
    expect(en.render.boshlash).toBe("Create render · 1 credit");
    expect([uz.render.bir_kredit, ru.render.bir_kredit, en.render.bir_kredit]).toEqual(["1 kredit", "1 кредит", "1 credit"]);
  });

  it("no longer says «AI rasm» / «AI-фото» / «AI photo» anywhere", () => {
    expect(all(uz).filter((s) => /AI rasm/i.test(s))).toEqual([]);
    expect(all(ru).filter((s) => /AI-фото|ИИ-фото/i.test(s))).toEqual([]);
    expect(all(en).filter((s) => /AI (photo|picture|image)/i.test(s))).toEqual([]);
  });

  it("the camera list's group the row stands in exists in all three", () => {
    for (const L of [uz, ru, en]) expect(L.studio.lib.camera.guruh_rasm).toBeTruthy();
  });
});
