/** Seller ceiling materials (2026-12-14): a shop's stretch film, picked under the stretch ceiling,
 *  colours the 3D ceiling and prices the film; a hand change of finish or colour drops the pick. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRoomStore } from "@/store/roomStore";
import { CeilingTargetPanel } from "./CeilingTargetPanel";

const FILM = {
  id: "film-1", store_id: "s1", category: "natyajnoy", name_uz: "MSD Premium krem", unit: "m2", price_uzs: 42_000,
  color_hex: "#F0E6D2", finish: "glossy", texture_key: null, pbr_roughness: 0.12, store_name: "Shift Market",
  smeta_key: "natyajnoy",
};

vi.mock("@/lib/api/materials", () => ({
  getMaterials: vi.fn((params: { smeta_key?: string }) => Promise.resolve(params.smeta_key === "natyajnoy" ? [FILM] : [])),
}));

function renderPanel(syncToApi = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <CeilingTargetPanel syncToApi={syncToApi} />
    </QueryClientProvider>,
  );
  return syncToApi;
}

describe("CeilingTargetPanel: a shop's stretch film", () => {
  beforeEach(() => {
    useRoomStore.getState().resetDesignState();
    useRoomStore.setState({ surfaces: {} });
    useRoomStore.getState().setDesignState({ ceiling: { design: "stretch" } });
  });

  it("picking a film sets the ceiling's finish and colour from it", async () => {
    const sync = renderPanel();
    fireEvent.click(await screen.findByRole("option", { name: /MSD Premium krem/ }));
    expect(useRoomStore.getState().surfaces["smeta:natyajnoy"]).toBe("film-1");
    const ceiling = useRoomStore.getState().designState.ceiling;
    expect(ceiling).toEqual({ design: "stretch", settings: { finish: "glossy", color: "#F0E6D2" } });
    expect(sync).toHaveBeenLastCalledWith(expect.objectContaining({ ceiling }));
    // The film's own colour is not a preset: it shows as a swatch of its own, selected.
    expect(screen.getByRole("option", { name: "#F0E6D2" }).getAttribute("aria-selected")).toBe("true");
  });

  it("a hand change of the finish drops the film pick", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("option", { name: /MSD Premium krem/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Mat" }));
    expect(useRoomStore.getState().surfaces["smeta:natyajnoy"]).toBe("");
  });

  it("a hand change of the colour drops the film pick", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("option", { name: /MSD Premium krem/ }));
    fireEvent.click(screen.getAllByRole("option").find((o) => o.getAttribute("style")?.includes("rgb(255, 255, 255)"))!);
    expect(useRoomStore.getState().surfaces["smeta:natyajnoy"]).toBe("");
  });

  it("clearing the film pick keeps the ceiling as it is", async () => {
    renderPanel();
    const film = await screen.findByRole("option", { name: /MSD Premium krem/ });
    fireEvent.click(film);
    fireEvent.click(film);
    expect(useRoomStore.getState().surfaces["smeta:natyajnoy"]).toBe("");
    expect(useRoomStore.getState().designState.ceiling?.settings?.color).toBe("#F0E6D2");
  });
});
