import type { CabinetSpec, Warning } from "@/features/mebel/engine";

const CABINET: Record<string, keyof CabinetSpec> = {
  width_range: "width", inner_width: "width", height_range: "height",
  depth_range: "depth", shelf_depth: "depth", shelves_range: "shelves",
  drawers_range: "drawers", drawers_type: "drawers", drawer_low: "drawers", drawer_shallow: "drawers",
  position_range: "position", doors_range: "doors",
};
const FREE: Record<string, "size" | "qty" | "name"> = { free_size: "size", free_qty: "qty", free_name: "name" };

/** The construction settings with an error at their own field, and the folded section each stands in. */
const SETTINGS: Record<string, "settings" | "facade"> = { sheet_size: "settings", trim_range: "settings", kerf_range: "settings", gap_range: "facade" };

/** The cabinet's field an error is about. */
export const cabinetField = (e: Warning): keyof CabinetSpec | undefined =>
  e.code === "whole_mm" ? (e.params?.size as keyof CabinetSpec | undefined) : CABINET[e.code];
/** The free part's. */
export const freeField = (e: Warning): "size" | "qty" | "name" | undefined => FREE[e.code];
export const settingsSection = (e: Warning): "settings" | "facade" | undefined => SETTINGS[e.code];
/** About the whole project (too many cabinets, nothing in it): no field shows it. */
export const isProjectWide = (e: Warning): boolean => !e.cabinetId && !settingsSection(e);
