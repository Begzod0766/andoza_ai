/** Seller plinths and radiators (catalogue step 6, 2026-12-14): a shop's plinth, picked under the
 *  skirting, prices it and gives the 3D board its size and colour; a shop's radiator, picked under
 *  the radiators, prices them and tints them (a steel panel also sets their width); a shop's cornice
 *  colours the 3D cornice. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useRoomStore } from "@/store/roomStore";
import type { RoomGeometry } from "@/store/types";
import { SkirtingGroup } from "./FloorControls";
import { RadiatorSection } from "./RadiatorSection";
import { CeilingTargetPanel } from "./CeilingTargetPanel";
import { trimProfilesOf } from "@/lib/trimProfiles";

const SKIRTING_ID = trimProfilesOf("skirting")[1].id;
const CORNICE_ID = trimProfilesOf("cornice")[1].id;

const PLINTH = {
  id: "pl-1", store_id: "s1", category: "plintus", name_uz: "Deconika 85", unit: "dona", price_uzs: 38_000,
  color_hex: "#5A3E2B", body_material: "pvc", height_mm: 85, width_mm: 22, pack_qty: 2.5, pack_unit: "m",
  texture_key: null, pbr_roughness: 0.5, store_name: "Plintus Markaz", smeta_key: "plintus",
};
const BIMETAL = {
  id: "rad-1", store_id: "s1", category: "radiator", name_uz: "Rifar Base 500", unit: "dona", price_uzs: 1_150_000,
  color_hex: null, body_material: "bimetal", sections: 10, heat_w: 2040, width_mm: null, height_mm: null,
  texture_key: null, pbr_roughness: 0.25, store_name: "Issiq uy", smeta_key: "radiator",
};
const PANEL = {
  ...BIMETAL, id: "rad-2", name_uz: "Kermi FKO 22", price_uzs: 1_900_000, body_material: "steel", sections: null,
  heat_w: null, width_mm: 800, height_mm: 500, color_hex: "#F2F2F0",
};
const CORNICE = {
  id: "gal-1", store_id: "s1", category: "galtel", name_uz: "Galtel oq 2 m", unit: "dona", price_uzs: 30_000,
  color_hex: "#EADBC8", pack_qty: 2, pack_unit: "m", texture_key: null, pbr_roughness: 0.6, store_name: "Shift",
  smeta_key: "galtel",
};

vi.mock("@/lib/api/materials", () => ({
  getMaterials: vi.fn((params: { smeta_key?: string }) => Promise.resolve(
    params.smeta_key === "plintus" ? [PLINTH] : params.smeta_key === "radiator" ? [BIMETAL, PANEL]
      : params.smeta_key === "galtel" ? [CORNICE] : [],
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

describe("Plintus: a shop's plinth", () => {
  it("lists the plinth with its length, size, price and shop", async () => {
    wrap(<SkirtingGroup />);
    const option = await screen.findByRole("option", { name: /Deconika 85/ });
    expect(option.textContent).toContain("2.5 m · 85×22 mm");
    expect(option.textContent).toContain("Plintus Markaz");
  });

  it("picking it prices the skirting and gives the board its size and colour", async () => {
    useRoomStore.getState().setDesignState({ skirting: { id: SKIRTING_ID, heightMm: 60, widthMm: 12 } });
    wrap(<SkirtingGroup />);
    fireEvent.click(await screen.findByRole("option", { name: /Deconika 85/ }));
    expect(useRoomStore.getState().surfaces["smeta:plintus"]).toBe("pl-1");
    expect(useRoomStore.getState().designState.skirting).toEqual({ id: SKIRTING_ID, heightMm: 85, widthMm: 22, color: "#5A3E2B" });
  });

  it("the colour stays through a slider change and goes with the pick", async () => {
    wrap(<SkirtingGroup />);
    const option = await screen.findByRole("option", { name: /Deconika 85/ });
    fireEvent.click(option);
    fireEvent.change(screen.getAllByRole("slider")[0], { target: { value: "100" } });
    expect(useRoomStore.getState().designState.skirting).toMatchObject({ heightMm: 100, color: "#5A3E2B" });
    fireEvent.click(option);
    expect(useRoomStore.getState().surfaces["smeta:plintus"]).toBe("");
    expect(useRoomStore.getState().designState.skirting?.color).toBeUndefined();
  });
});

describe("Isitish: a shop's radiator", () => {
  const two = [
    { id: "r1", wallId: "A", positionMm: 2000, sections: 8 },
    { id: "r2", wallId: "C", positionMm: 2000, sections: 6 },
  ];

  it("lists nothing until the room has a radiator", () => {
    wrap(<RadiatorSection />);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("lists the radiators with sections or size and heat", async () => {
    useRoomStore.getState().setDesignState({ radiators: two });
    wrap(<RadiatorSection />);
    expect((await screen.findByRole("option", { name: /Rifar Base 500/ })).textContent).toMatch(/10 seksiya · 2040 Vt/);
    expect(screen.getByRole("option", { name: /Kermi FKO 22/ }).textContent).toContain("800×500 mm");
  });

  it("a sectional pick keeps the sections; a panel makes them its width and tints them", async () => {
    useRoomStore.getState().setDesignState({ radiators: two });
    wrap(<RadiatorSection />);
    fireEvent.click(await screen.findByRole("option", { name: /Rifar Base 500/ }));
    expect(useRoomStore.getState().surfaces["smeta:radiator"]).toBe("rad-1");
    expect(useRoomStore.getState().designState.radiators?.map((r) => r.sections)).toEqual([8, 6]);
    expect(useRoomStore.getState().designState.radiatorColor).toBeUndefined();
    expect(useRoomStore.getState().designState.radiatorPanel).toBeUndefined();

    fireEvent.click(screen.getByRole("option", { name: /Kermi FKO 22/ }));
    expect(useRoomStore.getState().surfaces["smeta:radiator"]).toBe("rad-2");
    expect(useRoomStore.getState().designState.radiators?.map((r) => r.sections)).toEqual([10, 10]);
    expect(useRoomStore.getState().designState.radiatorColor).toBe("#F2F2F0");
    expect(useRoomStore.getState().designState.radiatorPanel).toEqual({ widthMm: 800, heightMm: 500 });

    fireEvent.click(screen.getByRole("option", { name: /Kermi FKO 22/ }));
    expect(useRoomStore.getState().surfaces["smeta:radiator"]).toBe("");
    expect(useRoomStore.getState().designState.radiatorColor).toBeUndefined();
    expect(useRoomStore.getState().designState.radiatorPanel).toBeUndefined();
  });
});

describe("Galtel: a shop's cornice", () => {
  it("picking it colours the cornice and keeps its profile and size", async () => {
    useRoomStore.getState().setDesignState({ cornice: { id: CORNICE_ID, heightMm: 80, widthMm: 60 } });
    const sync = vi.fn();
    wrap(<CeilingTargetPanel syncToApi={sync} />);
    fireEvent.click(await screen.findByRole("option", { name: /Galtel oq 2 m/ }));
    expect(useRoomStore.getState().designState.cornice).toEqual({ id: CORNICE_ID, heightMm: 80, widthMm: 60, color: "#EADBC8" });
  });
});
