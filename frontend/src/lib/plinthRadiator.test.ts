/** Seller plinths and radiators (2026-12-14): how a picked product shapes the 3D trim and radiators. */
import { describe, it, expect } from "vitest";
import { resolveTrim, trimFromProduct } from "@/lib/trimProfiles";
import { radiatorColorOf, radiatorPanelOf, radiatorsForProduct, sanePanel } from "@/lib/radiator";
import { unitSize } from "@/components/studio/design-panel/ShopPickList";
import type { Material } from "@/lib/api/materials";

describe("trimFromProduct", () => {
  it("takes the product's size within the sliders' ranges, and its colour", () => {
    expect(trimFromProduct({ id: "s1" }, "skirting", { height_mm: 250, width_mm: 5, color_hex: "#FFFFFF" }))
      .toEqual({ id: "s1", heightMm: 200, widthMm: 10, color: "#FFFFFF" });
  });
  it("no product drops the colour and keeps the rest", () => {
    expect(trimFromProduct({ id: "s1", heightMm: 80, color: "#000000" }, "skirting", null)).toEqual({ id: "s1", heightMm: 80 });
  });
  it("resolveTrim carries a good colour only", () => {
    expect(resolveTrim({ id: "s1", color: "#5A3E2B" }, "skirting").color).toBe("#5A3E2B");
    expect(resolveTrim({ id: "s1", color: "red" }, "skirting").color).toBeUndefined();
  });
});

describe("radiatorsForProduct", () => {
  const rads = [{ id: "a", wallId: "A", positionMm: 1000, sections: 7 }];
  it("a steel panel sets the sections that make its width", () => {
    expect(radiatorsForProduct(rads, { width_mm: 1200, height_mm: 500 })[0].sections).toBe(15);
    expect(radiatorsForProduct(rads, { width_mm: 5000, height_mm: 500 })[0].sections).toBe(40);
  });
  it("a sectional radiator or none leaves them", () => {
    expect(radiatorsForProduct(rads, { sections: 10 })).toBe(rads);
    expect(radiatorsForProduct(rads, null)).toBe(rads);
  });
  it("the colour, when it is one", () => {
    expect(radiatorColorOf({ color_hex: "#FFFFFF" })).toBe("#FFFFFF");
    expect(radiatorColorOf({ color_hex: null })).toBeNull();
    expect(radiatorColorOf(null)).toBeNull();
  });
});

describe("radiatorPanelOf (2026-12-15): a steel panel is drawn as a panel of its own size", () => {
  it("a steel panel keeps the seller's width × height", () => {
    expect(radiatorPanelOf({ body_material: "steel", width_mm: 1000, height_mm: 300 })).toEqual({ widthMm: 1000, heightMm: 300 });
    expect(radiatorPanelOf({ body_material: "steel", width_mm: 800, height_mm: 900 })).toEqual({ widthMm: 800, heightMm: 900 });
  });
  it("a panel without a height takes 500 mm; sizes stay in the seller form's ranges", () => {
    expect(radiatorPanelOf({ body_material: "steel", width_mm: 1200 })).toEqual({ widthMm: 1200, heightMm: 500 });
    expect(radiatorPanelOf({ width_mm: 5000, height_mm: 50 })).toEqual({ widthMm: 3000, heightMm: 200 });
  });
  it("a sectional radiator, a product without a width or none is not a panel", () => {
    expect(radiatorPanelOf({ body_material: "bimetal", sections: 10 })).toBeNull();
    expect(radiatorPanelOf({ body_material: "steel" })).toBeNull();
    expect(radiatorPanelOf(null)).toBeNull();
  });
  it("sanePanel drops a broken stored value", () => {
    expect(sanePanel({ widthMm: 1000, heightMm: 300 })).toEqual({ widthMm: 1000, heightMm: 300 });
    expect(sanePanel({ widthMm: "x" })).toBeNull();
    expect(sanePanel(undefined)).toBeNull();
  });
});

describe("unitSize of a plinth", () => {
  it("says the piece's length and its height × thickness", () => {
    expect(unitSize({ pack_qty: 2.5, pack_unit: "m", height_mm: 85, width_mm: 22 } as Material)).toBe("2.5 m · 85×22 mm");
  });
});
