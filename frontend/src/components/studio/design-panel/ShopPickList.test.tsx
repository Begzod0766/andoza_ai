import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRoomStore } from "@/store/roomStore";
import { ShopPickList } from "./ShopPickList";

const getMaterials = vi.fn();

vi.mock("@/lib/api/materials", () => ({
  getMaterials: (...args: unknown[]) => getMaterials(...args),
}));

const BOARD = {
  id: "mat-board", store_id: "s1", category: "gips", name_uz: "Knauf gipsokarton", unit: "dona",
  price_uzs: 96_000, color_hex: null, texture_key: null, pbr_roughness: 0.5, store_name: "Leroy Merlin",
};

function renderList() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShopPickList smetaKey="gipsokarton" title="Gipsokarton" />
    </QueryClientProvider>,
  );
}

describe("ShopPickList", () => {
  beforeEach(() => {
    getMaterials.mockReset();
    useRoomStore.setState({ surfaces: {} });
  });

  it("lists the products for its estimate line and links the pick under smeta:<key>", async () => {
    getMaterials.mockResolvedValue([BOARD]);
    renderList();
    const option = await screen.findByRole("option", { name: /Knauf gipsokarton/ });
    expect(getMaterials).toHaveBeenCalledWith(expect.objectContaining({ smeta_key: "gipsokarton" }));
    fireEvent.click(option);
    expect(useRoomStore.getState().surfaces["smeta:gipsokarton"]).toBe("mat-board");
    expect(option.getAttribute("aria-selected")).toBe("true");
  });

  it("picking the active product again clears the pick", async () => {
    getMaterials.mockResolvedValue([BOARD]);
    useRoomStore.setState({ surfaces: { "smeta:gipsokarton": "mat-board" } });
    renderList();
    fireEvent.click(await screen.findByRole("option", { name: /Knauf gipsokarton/ }));
    expect(useRoomStore.getState().surfaces["smeta:gipsokarton"]).toBe("");
  });

  it("renders nothing when no shop sells one", async () => {
    getMaterials.mockResolvedValue([]);
    const { container } = renderList();
    await waitFor(() => expect(getMaterials).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});

describe("ShopPickList: what each product is (seller ceiling materials, 2026-12-14)", () => {
  beforeEach(() => {
    getMaterials.mockReset();
    useRoomStore.setState({ surfaces: {} });
  });

  function renderKey(smetaKey: "profil" | "gipsokarton" | "galtel" | "natyajnoy", onPick?: (m: unknown) => void) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={queryClient}>
        <ShopPickList smetaKey={smetaKey} title="T" onPick={onPick} />
      </QueryClientProvider>,
    );
  }

  it("shows a piece's length and a sheet's size next to the price and the shop", async () => {
    getMaterials.mockResolvedValue([{ ...BOARD, id: "p", name_uz: "CD profil", pack_qty: 3, pack_unit: "m" }]);
    renderKey("profil");
    const option = await screen.findByRole("option", { name: /CD profil/ });
    expect(option.textContent).toContain("3 m");
    expect(option.textContent).toContain("Leroy Merlin");
  });

  it("shows a board's sheet size", async () => {
    getMaterials.mockResolvedValue([{ ...BOARD, width_mm: 1200, height_mm: 2500, pack_qty: 3, pack_unit: "m2" }]);
    renderKey("gipsokarton");
    const option = await screen.findByRole("option", { name: /Knauf/ });
    expect(option.textContent).toContain("1200×2500 mm");
  });

  it("shows a water heater's tank and a towel rail's size (2026-12-14)", async () => {
    getMaterials.mockResolvedValue([{ ...BOARD, id: "b", name_uz: "Ariston", unit: "dona", volume_l: 80 }]);
    renderKey("boyler");
    expect((await screen.findByRole("option", { name: /Ariston/ })).textContent).toContain("80 L");
  });

  it("shows a towel rail's size", async () => {
    getMaterials.mockResolvedValue([{ ...BOARD, id: "r", name_uz: "Terminus", unit: "dona", width_mm: 500, height_mm: 800 }]);
    renderKey("sochiq_quritgich");
    expect((await screen.findByRole("option", { name: /Terminus/ })).textContent).toContain("500×800 mm");
  });

  it("draws a swatch for a product with a colour", async () => {
    getMaterials.mockResolvedValue([{ ...BOARD, id: "g", name_uz: "Galtel", color_hex: "#F5F5F0", pack_qty: 2, pack_unit: "m" }]);
    const { container } = renderKey("galtel");
    await screen.findByRole("option", { name: /Galtel/ });
    expect(container.querySelector('[data-swatch="#F5F5F0"]')).not.toBeNull();
  });

  it("tells the caller what was picked, and null when the pick is cleared", async () => {
    const film = { ...BOARD, id: "f", name_uz: "Plyonka", category: "natyajnoy", unit: "m2", color_hex: "#FFFFFF", finish: "glossy" };
    getMaterials.mockResolvedValue([film]);
    const onPick = vi.fn();
    renderKey("natyajnoy", onPick);
    const option = await screen.findByRole("option", { name: /Plyonka/ });
    fireEvent.click(option);
    expect(onPick).toHaveBeenLastCalledWith(film);
    expect(useRoomStore.getState().surfaces["smeta:natyajnoy"]).toBe("f");
    fireEvent.click(option);
    expect(onPick).toHaveBeenLastCalledWith(null);
  });
});
