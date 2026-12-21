/** Wording that must stay consistent with docs/i18n-glossary.md. */
import { describe, expect, it } from "vitest";
import uz from "../locales/uz.json";
import ru from "../locales/ru.json";
import en from "../locales/en.json";
import i18n from "@/i18n";

const all = (o: unknown): string[] =>
  typeof o === "string" ? [o] : o && typeof o === "object" ? Object.values(o).flatMap(all) : [];

describe("glossary terms", () => {
  it("en signs in and out, never logs", () => {
    const bad = all(en).filter((s) => /\blog (in|out)\b/i.test(s));
    expect(bad).toEqual([]);
    expect(i18n.t("auth.kirish", { lng: "en" })).toBe("Sign in");
    expect(i18n.t("auth.chiqish", { lng: "en" })).toBe("Sign out");
  });

  it("ru calls a cornice a ceiling plinth, not a baguette", () => {
    expect(all(ru).filter((s) => /багет/i.test(s))).toEqual([]);
  });

  it("ru and en call the wire a cable throughout", () => {
    expect(all(ru).filter((s) => /\bпровод(а|ов|ам)?\b/i.test(s))).toEqual([]);
    expect(all(en).filter((s) => /\bwires?\b/i.test(s))).toEqual([]);
  });

  it("ru names the image button like its neighbours", () => {
    expect(i18n.t("studio.mebel.image_btn", { lng: "ru" })).toBe("Изображение");
  });

  it("ru names the downlight light type", () => {
    expect(i18n.t("studio.lib.light.downlight.name", { lng: "ru" })).toBe("Встраиваемый светильник");
  });

  it("the lights section label is plural in ru and en", () => {
    expect(i18n.t("studio.shared.chiroq", { lng: "ru" })).toBe("Светильники");
    expect(i18n.t("studio.shared.chiroq", { lng: "en" })).toBe("Light fixtures");
  });
});

describe("uz landing", () => {
  // The prototype wrote Uzbek with Turkish letters («Gulqoğoz», «boşlaş», «köring»); the locale uses
  // the Uzbek Latin script: sh, ch, o', g'.
  it("is written in the Uzbek Latin script, not with Turkish letters", () => {
    expect(all(uz.landing).filter((s) => /[çşöğüıÇŞÖĞÜİ]/.test(s))).toEqual([]);
  });

  it("writes the apostrophe like the rest of the locale file", () => {
    expect(all(uz.landing).filter((s) => /[\u2018\u2019\u02bb\u02bc]/.test(s))).toEqual([]);
  });
});

/**
 * K3 (phone QA #440, 2026-12-02): with the lock on, a drag across a piece of furniture still turned
 * the camera — as the lock is meant to (viewLockStore: it stops the scene answering taps, holds and
 * drags; orbiting and zooming keep working, so the room can be looked round without a menu popping
 * up). The tour step called it "lock the camera", which it never was: it names the button as the
 * button names itself, an edit lock.
 */
describe("the lock's tour step", () => {
  it("says it locks editing, as the button does, not the camera", () => {
    for (const lng of ["uz", "ru", "en"]) {
      const body = i18n.t("studio.tour.lock.body", { lng });
      expect(body).not.toMatch(/kamera|камер|camera/i);
    }
    expect(i18n.t("studio.tour.lock.body", { lng: "uz" })).toMatch(/tahrir/i);
    expect(i18n.t("studio.tour.lock.body", { lng: "ru" })).toMatch(/редактир/i);
    expect(i18n.t("studio.tour.lock.body", { lng: "en" })).toMatch(/edit/i);
  });
});
