/**
 * «Demontaj» (2026-12-06, part C): the old finish chosen per wall and for the floor goes to
 * designState.demolition, which the estimate prices; «Yo'q» takes the key out again.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { useRoomStore } from "@/store/roomStore";
import { DemontajSection } from "./DemontajSection";
import { withFloorStrip, withWallStrip } from "@/lib/demolition";

const pick = (group: string, option: string) =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: option }));
const demolition = () => useRoomStore.getState().designState.demolition;

describe("DemontajSection", () => {
  beforeEach(() => {
    useRoomStore.getState().resetDesignState();
  });

  it("offers every wall, all of them at once and the floor, nothing chosen at first", () => {
    render(<DemontajSection />);
    const fold = screen.getByText("Devorlarni alohida tanlash");
    expect(fold.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(fold);
    expect(fold.closest("details")).toHaveAttribute("open");
    const walls = useRoomStore.getState().geometry.walls;
    expect(walls.length).toBeGreaterThan(0);
    expect(screen.getByRole("radiogroup", { name: "Hamma devorlar" })).toBeTruthy();
    // One group per wall, all walls, and the floor.
    expect(screen.getAllByRole("radiogroup")).toHaveLength(walls.length + 2);
    for (const g of screen.getAllByRole("radiogroup")) {
      expect(within(g).getByRole("radio", { name: "Yo'q" }).getAttribute("aria-checked")).toBe("true");
    }
    expect(demolition() ?? null).toBeNull();
  });

  it("a wall's choice is written under its id", () => {
    render(<DemontajSection />);
    const wallId = useRoomStore.getState().geometry.walls[0].id;
    const group = screen.getAllByRole("radiogroup")[1];
    fireEvent.click(within(group).getByRole("radio", { name: "Plitka" }));
    expect(demolition()).toEqual({ walls: { [wallId]: "tile" } });
    expect(within(group).getByRole("radio", { name: "Plitka" }).getAttribute("aria-checked")).toBe("true");
  });

  it("«Yo'q» after a choice takes the key out, and an empty choice stores nothing (Review Focus 4)", () => {
    render(<DemontajSection />);
    pick("Hamma devorlar", "Oboy yoki bo'yoq");
    const group = screen.getAllByRole("radiogroup")[1];
    fireEvent.click(within(group).getByRole("radio", { name: "Plitka" }));
    // With «Hamma devorlar» chosen, a wall's first chip says it follows that choice.
    fireEvent.click(within(group).getByRole("radio", { name: "Umumiydek" }));
    expect(demolition()).toEqual({ walls: { ALL: "paint_wallpaper" } });
    pick("Hamma devorlar", "Yo'q");
    expect(demolition()).toBeNull();
  });

  it("the floor's choice goes to floor", () => {
    render(<DemontajSection />);
    pick("Pol", "Laminat yoki linoleum");
    expect(demolition()).toEqual({ floor: "board" });
    pick("Pol", "Plitka");
    expect(demolition()).toEqual({ floor: "tile" });
    pick("Pol", "Yo'q");
    expect(demolition()).toBeNull();
  });
});

describe("DemontajSection «AI taklifi» rows", () => {
  const wallId = () => useRoomStore.getState().geometry.walls[0].id;
  beforeEach(() => {
    useRoomStore.getState().resetDesignState();
    const id = wallId();
    useRoomStore.getState().setDesignState({
      // floorConfigured keeps the floor suggestion alive when the store re-derives them after a tick.
      floorConfigured: true,
      existingFinish: { walls: { [id]: { kind: "tile", color: "#EEE", tileHeightMm: 1800 } }, floor: { type: "laminate", color: "#CCC" } },
    });
    useRoomStore.getState().setDesignState({ demolitionSuggestions: { walls: { [id]: "tile" }, floor: "board" } });
  });

  it("shows an unticked AI taklifi row per suggestion", () => {
    render(<DemontajSection />);
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    for (const b of boxes) expect((b as HTMLInputElement).checked).toBe(false);
    expect(screen.getAllByText("AI taklifi")).toHaveLength(2);
    expect(demolition() ?? null).toBeNull();
  });

  it("a compact one-line card: no wrap, «Kerak emas» beside the row, 44 px tall", () => {
    render(<DemontajSection />);
    const box = screen.getAllByRole("checkbox")[0];
    const card = box.closest("label")!.parentElement!;
    expect(card.className).not.toContain("flex-wrap");
    const dismiss = within(card).getByRole("button", { name: "Kerak emas" });
    expect(dismiss.parentElement).toBe(card);
    expect(dismiss.className).toContain("min-h-[44px]");
    expect(within(card).getByText("AI taklifi").closest("label")).toBe(box.closest("label"));
  });

  it("ticking copies into demolition", () => {
    render(<DemontajSection />);
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    expect(demolition()).toEqual({ walls: { [wallId()]: "tile" }, wallStripHeightMm: { [wallId()]: 1800 } });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("Kerak emas removes it", () => {
    render(<DemontajSection />);
    fireEvent.click(screen.getAllByRole("button", { name: "Kerak emas" })[1]);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(useRoomStore.getState().designState.demolitionSuggestions?.dismissed).toEqual(["floor"]);
    expect(demolition() ?? null).toBeNull();
  });

  it("manual tile pick carries the old tile height", () => {
    render(<DemontajSection />);
    const group = screen.getAllByRole("radiogroup")[1];
    fireEvent.click(within(group).getByRole("radio", { name: "Plitka" }));
    expect(demolition()).toEqual({ walls: { [wallId()]: "tile" }, wallStripHeightMm: { [wallId()]: 1800 } });
  });
});

describe("lib/demolition", () => {
  it("keeps the other walls and the floor when one wall changes", () => {
    const s = withFloorStrip(withWallStrip(withWallStrip(null, "A", "tile"), "B", "paint_wallpaper"), "board");
    expect(withWallStrip(s, "A", null)).toEqual({ walls: { B: "paint_wallpaper" }, floor: "board" });
    expect(withFloorStrip(withWallStrip(s, "B", null), null)).toEqual({ walls: { A: "tile" } });
  });
});
