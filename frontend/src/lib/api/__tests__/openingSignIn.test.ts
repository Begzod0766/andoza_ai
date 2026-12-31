import { afterEach, expect, it, vi } from "vitest";
import { apiClient, openingSignIn } from "../client";

afterEach(() => vi.unstubAllGlobals());

// Chrome fires beforeunload inside `location.href = …`, before the "Unauthorized" error is thrown.
it("says the sign-in page is being opened while the browser asks to leave, and not after", async () => {
  const during: boolean[] = [];
  vi.stubGlobal("window", new Proxy(window, {
    get: (w, k) => (k === "location" ? { set href(_: string) { during.push(openingSignIn()); } } : Reflect.get(w, k)),
  }));
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
  await expect(apiClient("/mebel/projects")).rejects.toThrow("Unauthorized");
  expect(during).toEqual([true]);
  expect(openingSignIn()).toBe(false);
});
