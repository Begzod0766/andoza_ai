import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/client", () => ({ apiClient: vi.fn() }));

import { apiClient } from "@/lib/api/client";
import { listStudioWallpapers } from "@/lib/api/wallpapers";

describe("listStudioWallpapers", () => {
  afterEach(() => vi.clearAllMocks());

  it("offers only the shops' wallpapers, not the admin library", async () => {
    vi.mocked(apiClient).mockResolvedValueOnce([
      { id: "a", store_id: "s1" },
      { id: "b", store_id: null },
      { id: "c", store_id: "s2" },
    ] as never);
    const list = await listStudioWallpapers();
    expect(list.map((w) => w.id)).toEqual(["a", "c"]);
    expect(vi.mocked(apiClient).mock.calls[0][0]).toContain("kind=oboy");
  });
});
