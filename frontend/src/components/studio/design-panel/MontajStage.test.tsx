/**
 * Phone QA 2026-12-07: «Isitish» opened the Montaj panel on a large empty «Elektr nuqtalari yo'q» block with the
 * radiators below it. With no electrical points the radiators come first and the empty note is one short line
 * after them; with points, the list leads and «Isitish» scrolls down to the radiators (lib/panelFocus).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render as rtlRender, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { useRoomStore } from "@/store/roomStore";
import type { RoomGeometry } from "@/store/types";
import { MontajStage } from "./MontajStage";

// The points list offers shop products per device type (2026-12-14): none here.
vi.mock("@/lib/api/materials", () => ({ getMaterials: async () => [] }));

function render(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const geometry: RoomGeometry = {
  walls: [
    { id: "A", length: 4000, elements: [] },
    { id: "B", length: 3000, elements: [] },
    { id: "C", length: 4000, elements: [] },
    { id: "D", length: 3000, elements: [] },
  ],
};

const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("MontajStage", () => {
  beforeEach(() => {
    useRoomStore.getState().resetDesignState();
    useRoomStore.setState({ geometry, electricals: [] });
  });

  it("with no electrical points, the radiators lead and the empty note follows in a line", () => {
    render(<MontajStage />);
    const radiator = screen.getByTestId("radiator-section");
    const note = screen.getByTestId("montaj-empty");
    expect(follows(radiator, note)).toBe(true);
    expect(radiator.className).not.toContain("border-t");
    expect(note.textContent).toContain("3D da devorni bosing");
    expect(note.className).not.toContain("py-6");
    expect(note.className).not.toContain("text-center");
    expect(note.textContent).toContain("Elektr nuqtalari yo'q");
  });

  it("with points, their list leads and the radiators follow", () => {
    useRoomStore.setState({ electricals: [{ id: "1", type: "socket1", wallId: "A", positionMm: 500, heightMm: 300 }] });
    render(<MontajStage />);
    const list = screen.getByText("Elektr nuqtalari (1)");
    expect(follows(list, screen.getByTestId("radiator-section"))).toBe(true);
    expect(screen.queryByTestId("montaj-empty")).toBeNull();
  });
});
