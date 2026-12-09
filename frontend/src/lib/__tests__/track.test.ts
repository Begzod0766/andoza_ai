import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/consent", () => ({ readConsent: vi.fn(() => null) }));

import { readConsent } from "@/lib/consent";
import { _resetTrackForTests, flushTrack, track } from "@/lib/track";

const fetchMock = vi.fn();

function sent(): { session_id: string; events: { name: string; props?: Record<string, unknown> }[] }[] {
  return fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(readConsent).mockReturnValue(null);
  sessionStorage.clear();
  _resetTrackForTests({ enabled: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "doNotTrack", { value: null, configurable: true });
});

describe("track", () => {
  it("batches events and sends them once after the delay", async () => {
    track("studio_opened");
    track("item_placed", { kind: "sofa", count: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/events$/);
    expect((init as RequestInit).keepalive).toBe(true);
    expect((init as RequestInit).credentials).toBe("include");
    const [body] = sent();
    expect(body.events).toEqual([{ name: "studio_opened" }, { name: "item_placed", props: { kind: "sofa", count: 2 } }]);
    expect(body.session_id).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });

  it("keeps one session id for the tab", async () => {
    track("studio_opened");
    await flushTrack();
    track("estimate_opened");
    await flushTrack();
    const [a, b] = sent();
    expect(a.session_id).toBe(b.session_id);
  });

  it("sends at once when the batch is full", async () => {
    for (let i = 0; i < 20; i++) track("item_placed");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("drops anything that is not a number, boolean or short slug, and unknown keys", async () => {
    track("room_edit_saved", {
      count: 3,
      kind: "a b c",
      mode: "https://x.uz/?q=1",
      source: "a@b.uz",
      room_type: "+998901234567",
      items: 1.5,
      phone: "x",
    } as never);
    await flushTrack();
    expect(sent()[0].events[0]).toEqual({ name: "room_edit_saved", props: { count: 3 } });
  });

  it("sends nothing when Do Not Track is on", async () => {
    Object.defineProperty(navigator, "doNotTrack", { value: "1", configurable: true });
    _resetTrackForTests({ enabled: true });
    track("studio_opened");
    await flushTrack();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends nothing after the visitor chose essential cookies only", async () => {
    vi.mocked(readConsent).mockReturnValue("essential");
    track("studio_opened");
    await flushTrack();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends nothing in tests unless enabled", async () => {
    _resetTrackForTests({ enabled: false });
    track("studio_opened");
    await flushTrack();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is fail-open: a network error or a throwing fetch never reaches the caller", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(() => track("studio_opened")).not.toThrow();
    await expect(flushTrack()).resolves.toBeUndefined();
    fetchMock.mockImplementation(() => { throw new Error("boom"); });
    track("studio_opened");
    await expect(flushTrack()).resolves.toBeUndefined();
  });

  it("does not resend a failed batch", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    track("studio_opened");
    await flushTrack();
    await flushTrack();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throttles a name when asked", async () => {
    track("room_edit_saved", undefined, { throttleMs: 60_000 });
    track("room_edit_saved", undefined, { throttleMs: 60_000 });
    await flushTrack();
    expect(sent()[0].events).toHaveLength(1);
    vi.advanceTimersByTime(61_000);
    track("room_edit_saved", undefined, { throttleMs: 60_000 });
    await flushTrack();
    expect(sent()).toHaveLength(2);
  });

  it("flushes through sendBeacon-free keepalive fetch when the page is hidden", async () => {
    track("studio_opened");
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
});
