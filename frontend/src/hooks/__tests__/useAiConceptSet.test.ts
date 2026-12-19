import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { AiConceptSet } from "@/lib/api";

const getAiConceptSet = vi.fn();
vi.mock("@/lib/api", () => ({ getAiConceptSet: (id: string) => getAiConceptSet(id) }));

import { CONCEPT_POLL_LIMIT_MS, CONCEPT_POLL_MS, useAiConceptSet } from "@/hooks/useAiConceptSet";

const set = (status: AiConceptSet["status"], n = 0): AiConceptSet => ({
  id: "s1", status, prompt: "p", fallback_plan: null, created_at: null,
  variants: Array.from({ length: n }, (_, i) => ({
    kind: (["safe", "bold", "unexpected"] as const)[i], status: "ready", name: "n", idea: "i", palette: [],
    image_url: null, plan: null, price_uzs: null, error: null,
  })),
});

async function step(ms = CONCEPT_POLL_MS) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

describe("useAiConceptSet", () => {
  beforeEach(() => { vi.useFakeTimers(); getAiConceptSet.mockReset(); });
  afterEach(() => { vi.useRealTimers(); });

  it("asks again while running and stops when done", async () => {
    getAiConceptSet.mockResolvedValueOnce(set("running", 1)).mockResolvedValueOnce(set("done", 3));
    const { result } = renderHook(() => useAiConceptSet(set("running")));
    await step();
    expect(result.current.set?.variants).toHaveLength(1);
    await step();
    expect(result.current.set?.status).toBe("done");
    await step(CONCEPT_POLL_MS * 3);
    expect(getAiConceptSet).toHaveBeenCalledTimes(2);
  });

  it("keeps the last state when a poll fails, and asks again", async () => {
    getAiConceptSet.mockRejectedValueOnce(new Error("net")).mockResolvedValueOnce(set("done", 3));
    const { result } = renderHook(() => useAiConceptSet(set("running", 1)));
    await step();
    expect(result.current.set?.variants).toHaveLength(1);
    await step();
    expect(result.current.set?.status).toBe("done");
  });

  it("stops asking when the component goes", async () => {
    getAiConceptSet.mockResolvedValue(set("running"));
    const { unmount } = renderHook(() => useAiConceptSet(set("running")));
    await step();
    unmount();
    await step(CONCEPT_POLL_MS * 5);
    expect(getAiConceptSet).toHaveBeenCalledTimes(1);
  });

  it("gives up after the limit", async () => {
    getAiConceptSet.mockResolvedValue(set("running"));
    renderHook(() => useAiConceptSet(set("running")));
    await step(CONCEPT_POLL_LIMIT_MS + CONCEPT_POLL_MS * 5);
    const calls = getAiConceptSet.mock.calls.length;
    await step(CONCEPT_POLL_MS * 5);
    expect(getAiConceptSet.mock.calls.length).toBe(calls);
  });

  it("does not ask for a finished set; replace starts it again", async () => {
    getAiConceptSet.mockResolvedValue(set("done", 3));
    const { result } = renderHook(() => useAiConceptSet(set("done", 3)));
    await step(CONCEPT_POLL_MS * 3);
    expect(getAiConceptSet).not.toHaveBeenCalled();
    act(() => result.current.replace(set("running", 2)));
    await step();
    expect(getAiConceptSet).toHaveBeenCalledTimes(1);
  });
});
