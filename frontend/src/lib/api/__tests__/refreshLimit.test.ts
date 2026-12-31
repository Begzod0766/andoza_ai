import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { isOfflineError } from "@/pages/studio/roomSaving";
import { stillSignedIn, useAuthStore } from "@/store/authStore";
import { apiClient, tryRefresh } from "../client";
import { checkSession, loginWithGoogle, loginWithPassword, registerUser, updateMe } from "../auth";
import { errorMessage, isGatewayError, waitForRender } from "../render";

// Every request that meets a 401 waits for one shared /auth/refresh. Left without an answer it held them
// all, and the next ones too, for as long as the browser kept it open (review 2026-12-31, saving-1).
const user = { id: "u1", name: "Ali", created_at: "" };
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let expired: boolean;
let refresh: (signal?: AbortSignal | null) => Promise<Response>;
let refreshes: number;
const next = { id: "u2", name: "Vali", created_at: "" };
let signInAnswer: () => Promise<Response>;
const job = { job_id: "j", status: "SUCCESS", result: { status: "ok", key: "k", url: "u" } };
/** As a real fetch: no answer until the request is given up. */
const never = (signal?: AbortSignal | null) =>
  new Promise<Response>((_, lost) => { signal?.addEventListener("abort", () => lost(signal.reason)); });

beforeEach(() => {
  vi.useFakeTimers();
  expired = true;
  refreshes = 0;
  refresh = never;
  signInAnswer = async () => json(200, { user: next });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (/\/auth\/(login|google|register)$/.test(String(url))) return signInAnswer();
    if (!String(url).endsWith("/auth/refresh")) return expired ? json(401) : json(200, String(url).includes("/jobs/") ? job : user);
    refreshes += 1;
    const answer = await refresh(init.signal);
    if (answer.ok) expired = false;
    return answer;
  }));
});
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(20_000); // a refresh still on its way would be the next test's too
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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
    // Not AbortError: that is the person's own "cancel", which the pages pass over in silence.
    expect(error).toBeInstanceOf(TypeError);
    expect(isGatewayError(error)).toBe(true);
    expect(isOfflineError(error)).toBe(true);
    expect(errorMessage(error)).toBe(i18n.t("errors.gateway_down")); // it was "No answer in time", in English
    expect(window.location.href).toBe(before);
  });

  it("does not hold up the next request: it asks again", async () => {
    await after(20_000, apiClient("/materials"));
    refresh = async () => json(200);
    expect(await after(10, apiClient("/materials"))).toEqual(user);
    expect(refreshes).toBe(2);
  });

  // small-4 of the recheck of PR #700: the wait ended there, and the person paid for the picture again.
  it("does not end the wait for a render that is being made", async () => {
    const waiting = waitForRender("j");
    await vi.advanceTimersByTimeAsync(20_000);
    refresh = async () => json(200);
    expect(await after(3100, waiting)).toMatchObject({ url: "u", key: "k" });
  });

  it("one that is only slow still renews the session", async () => {
    refresh = () => new Promise((r) => { setTimeout(() => r(json(200)), 15_000); });
    expect(await after(15_100, checkSession())).toEqual(user);
    expect(refreshes).toBe(1);
  });
});

// small-2 and small-5 of the recheck of PR #700: an answer about the person before brought them back.
describe("someone signs in or out while the former session is still being asked about", () => {
  const signIns = [
    ["a sign-in", () => loginWithPassword({ username: "vali", password: "x" })],
    ["a sign-in with Google", () => loginWithGoogle("t")],
    ["a registration", () => registerUser({ username: "vali", password: "x" })],
  ] as const;
  const lost = (asked: Promise<unknown>) => after(0, asked);

  it.each([["a sign-out", async () => useAuthStore.getState().logout()], ...signIns])("%s gives the refresh up", async (_, change) => {
    let signal: AbortSignal | null | undefined;
    refresh = (s) => { signal = s; return never(s); };
    const here = window.location.href;
    const asked = apiClient("/materials").catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(100);
    await change();
    // The browser drops the late answer with its cookies.
    expect(signal?.aborted).toBe(true);
    // To those who waited, a lost connection: nobody is signed out for it.
    expect(isGatewayError(await lost(asked))).toBe(true);
    expect(window.location.href).toBe(here);
  });

  it.each([["a sign-out", async () => useAuthStore.getState().logout()], ...signIns])("%s gives the session check up", async (_, change) => {
    expired = false;
    const answers: (() => void)[] = [];
    const answer = fetch;
    vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit = {}) => (String(url).endsWith("/auth/me")
      ? new Promise<Response>((ok, no) => {
        answers.push(() => ok(json(200, user)));
        init.signal?.addEventListener("abort", () => no(new TypeError("aborted")));
      })
      : answer(url, init))));
    const asked = checkSession();
    asked.catch(() => {});
    await vi.advanceTimersByTimeAsync(100);
    await change();
    answers.forEach((send) => send());
    expect(await lost(asked)).toBeInstanceOf(Error);
  });

  it("a refresh begun while the sign-in was on its way is given up too: it went with the former cookies", async () => {
    let done = () => {};
    signInAnswer = () => new Promise((r) => { done = () => r(json(200, { user: next })); });
    const signingIn = loginWithPassword({ username: "vali", password: "x" });
    let signal: AbortSignal | null | undefined;
    refresh = (s) => { signal = s; return never(s); };
    const asked = apiClient("/materials").catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(100);
    expect(signal?.aborted).toBe(false);
    done();
    await signingIn;
    expect(signal?.aborted).toBe(true);
    expect(isGatewayError(await lost(asked))).toBe(true);
  });

  it("the next person's requests share a refresh of their own", async () => {
    apiClient("/materials").catch(() => {});
    await vi.advanceTimersByTimeAsync(100);
    await loginWithPassword({ username: "vali", password: "x" });
    refresh = () => new Promise((r) => { setTimeout(() => r(json(200)), 1000); });
    const both = Promise.all([apiClient("/materials"), apiClient("/stores")]);
    expect(await after(1100, both)).toEqual([user, user]);
    expect(refreshes).toBe(2); // the former's, and one for the two
  });

  it("also one begun at that very moment: it neither joins the former refresh nor is forgotten with it", async () => {
    tryRefresh().catch(() => {});
    useAuthStore.getState().logout();
    refresh = () => new Promise((r) => { setTimeout(() => r(json(200)), 1000); });
    const first = tryRefresh();
    await vi.advanceTimersByTimeAsync(100);
    expect(await after(1000, Promise.all([first, tryRefresh()]))).toEqual([true, true]);
    expect(refreshes).toBe(2);
  });

  it("refused for a wrong password: whoever was signed in still is, and is renewed when next asked", async () => {
    signInAnswer = async () => json(401, { detail: "no" });
    apiClient("/materials").catch(() => {});
    await vi.advanceTimersByTimeAsync(100);
    await expect(loginWithPassword({ username: "vali", password: "x" })).rejects.toThrow();
    refresh = async () => json(200);
    expect(await after(100, checkSession())).toEqual(user);
  });
});

describe("stillSignedIn", () => {
  beforeEach(() => useAuthStore.setState({ user, isAuthenticated: true }));
  const back = () => useAuthStore.setState({ user, isAuthenticated: true });

  it("yes while they are, and after a session that ran out once they are back", () => {
    const still = stillSignedIn();
    expect(still()).toBe(true);
    useAuthStore.getState().logout({ keepDrafts: true });
    expect(still()).toBe(false);
    back();
    expect(still()).toBe(true);
  });
  it("no after a sign-out, also when they come back, nor for someone else", () => {
    const still = stillSignedIn();
    useAuthStore.setState({ user: next });
    expect(still()).toBe(false);
    back();
    useAuthStore.getState().logout();
    back();
    expect(still()).toBe(false);
  });
});
