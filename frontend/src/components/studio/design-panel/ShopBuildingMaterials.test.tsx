/** Seller building materials (catalogue step 7, 2026-12-14): the shops' adhesive and grout wherever tile
 *  is laid, their glass under a skinali backsplash (the pick colours the glass), and each mix shows its
 *  pack and, when the shop says, what one m² takes. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useRoomStore } from "@/store/roomStore";
import type { Backsplash, RoomGeometry } from "@/store/types";
import { getMaterials, type Material } from "@/lib/api/materials";
import { TileWorkPicks } from "./TileWorkPicks";
import { BacksplashControls } from "./BacksplashControls";
import { unitSize } from "./ShopPickList";

const GLUE = {
  id: "g-1", store_id: "s1", category: "plitka_yelimi", name_uz: "Ceresit CM11", unit: "qop", price_uzs: 85_000,
  pack_qty: 25, pack_unit: "kg", consumption_m2: 5, color_hex: null, texture_key: null, pbr_roughness: 0.8,
  store_name: "Qurilish Markaz", smeta_key: "plitka_yelimi",
};
const GROUT = { ...GLUE, id: "z-1", category: "zatirka", name_uz: "Ceresit CE40", unit: "dona", price_uzs: 65_000,
  pack_qty: 2, consumption_m2: null, color_hex: "#D9D6CF", smeta_key: "zatirka" };
const GLASS = { ...GLUE, id: "s-1", category: "skinali", name_uz: "Skinali 6 mm", unit: "m2", price_uzs: 450_000,
  pack_qty: null, pack_unit: null, consumption_m2: null, color_hex: "#1F1F1F", smeta_key: "skinali" };

vi.mock("@/lib/api/materials", () => ({
  getMaterials: vi.fn((params: { smeta_key?: string }) => Promise.resolve(
    params.smeta_key === "plitka_yelimi" ? [GLUE] : params.smeta_key === "zatirka" ? [GROUT]
      : params.smeta_key === "skinali" ? [GLASS] : [],
  )),
}));

function wrap(node: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);
}

const geometry: RoomGeometry = {
  walls: [
    { id: "A", length: 4000, elements: [] }, { id: "B", length: 3000, elements: [] },
    { id: "C", length: 4000, elements: [] }, { id: "D", length: 3000, elements: [] },
  ],
};

beforeEach(() => {
  useRoomStore.getState().resetDesignState();
  useRoomStore.setState({ surfaces: {}, geometry });
});

describe("Tile work: the shops' adhesive and grout", () => {
  it("explains the fallback for empty lines and lets the user retry a failed load", async () => {
    vi.mocked(getMaterials).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("offline"));
    wrap(<TileWorkPicks />);
    expect(screen.getAllByText("Yuklanmoqda...")).toHaveLength(2);
    expect(await screen.findByText(/me’yor bo‘yicha taxminiy/)).toBeInTheDocument();
    expect(await screen.findByText(/Mahsulotlarni yuklab/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }));
    expect(await screen.findByRole("option", { name: /Ceresit CE40/ })).toBeInTheDocument();
  });

  it("lists each with its pack, consumption, price and shop", async () => {
    wrap(<TileWorkPicks />);
    const glue = await screen.findByRole("option", { name: /Ceresit CM11/ });
    expect(glue.textContent).toContain("25 kg · 5 kg/m²");
    expect(glue.textContent).toContain("Qurilish Markaz");
    const grout = await screen.findByRole("option", { name: /Ceresit CE40/ });
    expect(grout.textContent).toContain("2 kg");
    expect(grout.textContent).not.toContain("kg/m²");
  });

  it("a pick prices the estimate's line", async () => {
    wrap(<TileWorkPicks />);
    fireEvent.click(await screen.findByRole("option", { name: /Ceresit CM11/ }));
    expect(useRoomStore.getState().surfaces["smeta:plitka_yelimi"]).toBe("g-1");
  });
});

describe("Backsplash: the shops' glass", () => {
  const skinali: Backsplash = { id: "f1", wallId: "A", material: "skinali", startMm: 200, lengthMm: 1200,
    bottomMm: 850, topMm: 1450, color: "#FFFFFF" };
  const tile: Backsplash = { ...skinali, id: "f2", material: "tile", color: "#F2EFE9" };

  it("picking a coloured glass prices it and colours every skinali, not the tile", async () => {
    const onChange = vi.fn();
    wrap(<BacksplashControls geometry={geometry} ceilingMm={2700} targetWall="A" value={[skinali, tile]} onChange={onChange} />);
    fireEvent.click(await screen.findByRole("option", { name: /Skinali 6 mm/ }));
    expect(useRoomStore.getState().surfaces["smeta:skinali"]).toBe("s-1");
    expect(onChange).toHaveBeenCalledWith([{ ...skinali, color: "#1F1F1F" }, tile]);
  });

  it("a tile backsplash offers adhesive and grout; a glass-only one does not", async () => {
    const { unmount } = wrap(<BacksplashControls geometry={geometry} ceilingMm={2700} targetWall="A" value={[tile]} onChange={vi.fn()} />);
    expect(await screen.findByRole("option", { name: /Ceresit CM11/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Skinali 6 mm/ })).toBeNull();
    unmount();
    wrap(<BacksplashControls geometry={geometry} ceilingMm={2700} targetWall="A" value={[skinali]} onChange={vi.fn()} />);
    await screen.findByRole("option", { name: /Skinali 6 mm/ });
    expect(screen.queryByRole("option", { name: /Ceresit CM11/ })).toBeNull();
  });
});

describe("unitSize", () => {
  it("says a litre can and its litres per m²", () => {
    expect(unitSize({ pack_qty: 10, pack_unit: "litr", consumption_m2: 0.1 } as Material)).toBe("10 l · 0.1 l/m²");
    expect(unitSize({ pack_qty: 30, pack_unit: "kg" } as Material)).toBe("30 kg");
  });
});
