import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../client";
import { checkSession, updateMe } from "../auth";

// Every request that meets a 401 waits for one shared /auth/refresh. Left without an answer it held them
// all, and the next ones too, for as long as the browser kept it open (review 2026-12-31, saving-1).
const user = { id: "u1", name: "Ali", created_at: "" };
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let expired: boolean;
let refresh: (signal?: AbortSignal | null) => Promise<Response>;
let refreshes: number;
/** As a real fetch: no answer until the request is given up. */
const never = (signal?: AbortSignal | null) =>
  new Promise<Response>((_, lost) => { signal?.addEventListener("abort", () => lost(signal.reason)); });

beforeEach(() => {
  vi.useFakeTimers();
  expired = true;
  refreshes = 0;
  refresh = never;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (!String(url).endsWith("/auth/refresh")) return expired ? json(401) : json(200, user);
    refreshes += 1;
    const answer = await refresh(init.signal);
    if (answer.ok) expired = false;
    return answer;
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** How a request ended by `ms`: its answer, its error, or "waiting". */
async function after(ms: number, request: Promise<unknown>) {
  const ended = request.catch((e: Error) => e);
  await vi.advanceTimersByTimeAsync(ms);
  return Promise.race([ended, Promise.resolve("waiting")]);
}

describe("a session refresh that is never answered", () => {
  it.each([
    ["a request", () => apiClient("/materials")],
    ["the session check", () => checkSession()], // null would sign the person out
    ["the language change", () => updateMe({ language: "uz" })],
  ])("fails %s as a lost connection does: nobody is signed out or sent to /login", async (_, request) => {
    const before = window.location.href;
    const error = await after(20_000, request());
    expect(error).toBeInstanceOf(DOMException);
    // Not AbortError: that is the person's own "cancel", which the pages pass over in silence.
    expect((error as DOMException).name).toBe("TimeoutError");
    expect(window.location.href).toBe(before);
  });

  it("does not hold up the next request: it asks again", async () => {
    await after(20_000, apiClient("/materials"));
    refresh = async () => json(200);
    expect(await after(10, apiClient("/materials"))).toEqual(user);
    expect(refreshes).toBe(2);
  });

  it("one that is only slow still renews the session", async () => {
    refresh = () => new Promise((r) => { setTimeout(() => r(json(200)), 15_000); });
    expect(await after(15_100, checkSession())).toEqual(user);
    expect(refreshes).toBe(1);
  });
});
