import { afterEach, expect, it, vi } from "vitest";
import { apiClient, isSentAway, startOver, tryRefresh } from "../client";

afterEach(() => vi.unstubAllGlobals());

// Chrome fires beforeunload inside `location.href = …`, before the "Unauthorized" error is thrown.
it("says the sign-in page is being opened while the browser asks to leave, and not after", async () => {
  const during: boolean[] = [];
  vi.stubGlobal("window", new Proxy(window, {
    get: (w, k) => (k === "location" ? { set href(_: string) { during.push(isSentAway()); } } : Reflect.get(w, k)),
  }));
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
  await expect(apiClient("/mebel/projects")).rejects.toThrow("Unauthorized");
  expect(during).toEqual([true]);
  expect(isSentAway()).toBe(false);
});

// Safari fires it after the page's own code has heard that its requests were given up (the recheck of PR #703).
it("says so from before the requests of a page that starts over are given up, until it is gone", async () => {
  const heard: boolean[] = [];
  vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise((_answer, no) => {
    init.signal!.addEventListener("abort", () => { heard.push(isSentAway()); no(init.signal!.reason as Error); });
  }));
  const refresh = tryRefresh();
  expect(isSentAway()).toBe(false);
  startOver(() => heard.push(isSentAway()));
  await expect(refresh).rejects.toThrow("Someone signed in or out");
  expect(heard).toEqual([true, true]);
  expect(isSentAway()).toBe(true);
});
