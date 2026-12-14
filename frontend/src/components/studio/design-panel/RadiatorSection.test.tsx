/** Part D (2026-12-06): radiators set in the Montaj stage are written to designState.radiators, which the estimate prices. */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render as rtlRender, screen, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { requestPanelFocus, takePanelFocus } from "@/lib/panelFocus";
import { useRoomStore } from "@/store/roomStore";
import type { RoomGeometry } from "@/store/types";
import { RadiatorSection } from "./RadiatorSection";

// The shops' radiators list under the radiators (2026-12-14): none here.
vi.mock("@/lib/api/materials", () => ({ getMaterials: vi.fn(() => Promise.resolve([])) }));

function Client({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: Client });

const geometry: RoomGeometry = {
  walls: [
    { id: "A", length: 4000, elements: [{ id: "w", type: "deraza", width: 1200, height: 1500, sill_height: 900, position: 1400 }] },
    { id: "B", length: 3000, elements: [] },
    { id: "C", length: 4000, elements: [] },
    { id: "D", length: 3000, elements: [] },
  ],
};

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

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
    fireEvent.click(screen.getByRole("radio", { name: "Devor B" }));
    expect(useRoomStore.getState().designState.radiators?.[0]).toMatchObject({ wallId: "B", positionMm: 1500 });
    fireEvent.click(screen.getByRole("button", { name: "Olib tashlash" }));
    expect(useRoomStore.getState().designState.radiators).toEqual([]);
  });

  // Phone QA 2026-12-07: the OS's oversized native select in the sheet; the wall is picked with the app's chips.
  it("picks the wall with chips, one per wall, not a native select", () => {
    useRoomStore.getState().setDesignState({ radiators: [{ id: "r", wallId: "A", positionMm: 2000, sections: 7 }] });
    render(<RadiatorSection />);
    expect(screen.queryByRole("combobox")).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Devor" });
    expect(Array.from(group.querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(["Devor A", "Devor B", "Devor C", "Devor D"]);
    expect(screen.getByRole("radio", { name: "Devor A" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Devor C" }));
    expect(useRoomStore.getState().designState.radiators?.[0]).toMatchObject({ wallId: "C", positionMm: 2000 });
    expect(screen.getByRole("radio", { name: "Devor C" }).getAttribute("aria-checked")).toBe("true");
  });

  it("leads the panel without the rule above it when it comes first", () => {
    const { rerender } = render(<RadiatorSection />);
    expect(screen.getByTestId("radiator-section").className).toContain("border-t");
    rerender(<RadiatorSection first />);
    expect(screen.getByTestId("radiator-section").className).not.toContain("border-t");
  });

  describe("opened from the wall ring's «Isitish» (phone QA 2026-12-07)", () => {
    it("scrolls to the radiators when the panel mounts for them", async () => {
      const spy = vi.fn();
      Element.prototype.scrollIntoView = spy;
      requestPanelFocus("radiator");
      render(<RadiatorSection />);
      // A frame later, after the sheet put its body back at the top (DesignPanelDock).
      expect(spy).not.toHaveBeenCalled();
      await act(nextFrame);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.instances[0]).toBe(screen.getByTestId("radiator-section"));
      expect(takePanelFocus("radiator")).toBe(false);
    });

    it("scrolls when the panel is already open at Montaj", async () => {
      const spy = vi.fn();
      Element.prototype.scrollIntoView = spy;
      render(<RadiatorSection />);
      expect(spy).not.toHaveBeenCalled();
      act(() => requestPanelFocus("radiator"));
      await act(nextFrame);
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it("does not scroll when the panel was opened another way", async () => {
      const spy = vi.fn();
      Element.prototype.scrollIntoView = spy;
      render(<RadiatorSection />);
      await act(nextFrame);
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
