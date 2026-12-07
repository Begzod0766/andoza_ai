/** Part D (2026-12-06): radiators set in the Montaj stage are written to designState.radiators, which the estimate prices. */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { requestPanelFocus, takePanelFocus } from "@/lib/panelFocus";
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

  describe("opened from the wall ring's «Isitish» (phone QA 2026-12-07)", () => {
    it("scrolls to the radiators when the panel mounts for them", () => {
      const spy = vi.fn();
      Element.prototype.scrollIntoView = spy;
      requestPanelFocus("radiator");
      render(<RadiatorSection />);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.instances[0]).toBe(screen.getByTestId("radiator-section"));
      expect(takePanelFocus("radiator")).toBe(false);
    });

    it("scrolls when the panel is already open at Montaj", () => {
      const spy = vi.fn();
      Element.prototype.scrollIntoView = spy;
      render(<RadiatorSection />);
      expect(spy).not.toHaveBeenCalled();
      act(() => requestPanelFocus("radiator"));
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it("does not scroll when the panel was opened another way", () => {
      const spy = vi.fn();
      Element.prototype.scrollIntoView = spy;
      render(<RadiatorSection />);
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
