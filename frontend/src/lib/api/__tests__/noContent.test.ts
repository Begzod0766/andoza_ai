import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../client";

// DELETE /apartments/{id} answers 204 with an empty body but `Content-Type: application/json`
// (FastAPI's default response class). Parsing that threw "Unexpected end of JSON input": the
// project was gone on the server while the web said "Loyiha o'chirilmadi" (local QA 2026-12-03).
afterEach(() => vi.unstubAllGlobals());

describe("apiClient and an empty answer", () => {
  it("resolves a 204 labelled JSON instead of failing to parse it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(null, { status: 204, headers: { "Content-Type": "application/json" } }),
    ));
    await expect(apiClient<void>("/apartments/a1", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("still parses a JSON body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "a1" }), { status: 200, headers: { "Content-Type": "application/json" } }),
    ));
    await expect(apiClient("/apartments/a1")).resolves.toEqual({ id: "a1" });
  });
});
