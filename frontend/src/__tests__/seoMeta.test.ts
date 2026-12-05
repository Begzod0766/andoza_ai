import { describe, expect, it } from "vitest";
import { verificationTags } from "../../seoMeta";

describe("verificationTags", () => {
  it("writes no tag when the values are empty or missing", () => {
    expect(verificationTags({})).toEqual([]);
    expect(verificationTags({ VITE_GOOGLE_SITE_VERIFICATION: "  ", VITE_YANDEX_VERIFICATION: "" })).toEqual([]);
  });

  it("writes a meta tag for each value given", () => {
    expect(verificationTags({ VITE_GOOGLE_SITE_VERIFICATION: "g-code", VITE_YANDEX_VERIFICATION: "y-code" })).toEqual([
      { tag: "meta", attrs: { name: "google-site-verification", content: "g-code" }, injectTo: "head" },
      { tag: "meta", attrs: { name: "yandex-verification", content: "y-code" }, injectTo: "head" },
    ]);
  });
});
