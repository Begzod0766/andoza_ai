/** Part D (2026-12-06): the stretch ceiling and its film are written to designState.ceiling, which the estimate prices. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRoomStore } from "@/store/roomStore";
import { CeilingTargetPanel } from "./CeilingTargetPanel";

vi.mock("@/lib/api/materials", () => ({ getMaterials: vi.fn().mockResolvedValue([]) }));

function renderPanel(syncToApi = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <CeilingTargetPanel syncToApi={syncToApi} />
    </QueryClientProvider>,
  );
  return syncToApi;
}

describe("CeilingTargetPanel: stretch ceiling", () => {
  beforeEach(() => useRoomStore.getState().resetDesignState());

  it("picks the stretch ceiling, then a glossy film", () => {
    const sync = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Natyajnoy shift/ }));
    expect(useRoomStore.getState().designState.ceiling?.design).toBe("stretch");
    expect(screen.getByRole("radio", { name: "Mat" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Yaltiroq" }));
    expect(useRoomStore.getState().designState.ceiling).toEqual({ design: "stretch", settings: { finish: "glossy" } });
    expect(sync).toHaveBeenLastCalledWith(expect.objectContaining({ ceiling: { design: "stretch", settings: { finish: "glossy" } } }));
  });

  it("offers no drywall products for a stretch ceiling", () => {
    useRoomStore.getState().setDesignState({ ceiling: { design: "stretch" } });
    renderPanel();
    expect(screen.queryByText("Do'kondan tanlang")).toBeNull();
  });
});
