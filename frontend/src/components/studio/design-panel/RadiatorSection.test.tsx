/** Part D (2026-12-06): radiators set in the Montaj stage are written to designState.radiators, which the estimate prices. */
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useRoomStore } from "@/store/roomStore";
import type { RoomGeometry } from "@/store/types";
import { RadiatorSection } from "./RadiatorSection";

const geometry: RoomGeometry = {
  walls: [
    { id: "A", length: 4000, elements: [{ id: "w", type: "deraza", width: 1200, height: 1500, sill_height: 900, position: 1400 }] },
    { id: "B", length: 3000, elements: [] },
    { id: "C", length: 4000, elements: [] },
    { id: "D", length: 3000, elements: [] },
  ],
};

describe("RadiatorSection", () => {
  beforeEach(() => {
    useRoomStore.getState().resetDesignState();
    useRoomStore.setState({ geometry });
  });

  it("suggests the sections for the room and places one under the window", () => {
    render(<RadiatorSection />);
    expect(screen.getByText(/taxminan 7 seksiya/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deraza tagiga avtomatik qo'yish" }));
    const [r] = useRoomStore.getState().designState.radiators ?? [];
    expect(r).toMatchObject({ wallId: "A", positionMm: 2000, sections: 7 });
  });

  it("changes the sections and takes a radiator off", () => {
    render(<RadiatorSection />);
    fireEvent.click(screen.getByRole("button", { name: "Devorga radiator qo'shish" }));
    expect(useRoomStore.getState().designState.radiators).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Seksiya qo'shish" }));
    expect(useRoomStore.getState().designState.radiators?.[0].sections).toBe(8);
    fireEvent.click(screen.getByRole("button", { name: "Seksiyani kamaytirish" }));
    fireEvent.click(screen.getByRole("button", { name: "Seksiyani kamaytirish" }));
    expect(screen.getByTestId("radiator-sections").textContent).toBe("6");
    fireEvent.change(screen.getByLabelText("Devor"), { target: { value: "B" } });
    expect(useRoomStore.getState().designState.radiators?.[0]).toMatchObject({ wallId: "B", positionMm: 1500 });
    fireEvent.click(screen.getByRole("button", { name: "Olib tashlash" }));
    expect(useRoomStore.getState().designState.radiators).toEqual([]);
  });
});
