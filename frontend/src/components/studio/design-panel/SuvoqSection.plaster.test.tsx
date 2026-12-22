/**
 * Phone QA 2026-12 K11: the Suvoq stage showed the walls grey but nothing could be chosen, and the
 * estimate had no plaster line. The stage now sets the plaster layer (designState.plaster), which
 * the estimate prices as a line of its own, and offers the shop's plaster products.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRoomStore } from "@/store/roomStore";
import { SuvoqSection } from "./SuvoqSection";
import { PLASTER_LAYERS_MM } from "@/lib/plasterLayer";

const getMaterials = vi.fn();
vi.mock("@/lib/api/materials", () => ({
  getMaterials: (...args: unknown[]) => getMaterials(...args),
}));

function renderSimplified() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SuvoqSection
        simplified
        applyWallCovering={() => {}}
        handleSetPaintColor={() => {}}
        renderTexturePicker={() => null}
        plasterUploadCovering={() => ({ kind: "paint", color: "#fff" })}
      />
    </QueryClientProvider>,
  );
}

describe("SuvoqSection: the plaster layer", () => {
  beforeEach(() => {
    getMaterials.mockReset();
    getMaterials.mockResolvedValue([]);
    useRoomStore.getState().resetDesignState();
    useRoomStore.setState({ surfaces: {} });
  });

  it("offers every layer, none chosen at first", () => {
    renderSimplified();
    const group = screen.getByRole("radiogroup", { name: "Suvoq qatlami" });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(PLASTER_LAYERS_MM.length);
    expect(screen.getByRole("radio", { name: "15 mm" }).getAttribute("aria-checked")).toBe("false");
  });

  it("picking a layer stores it for the estimate, and picking it again takes it off", () => {
    renderSimplified();
    fireEvent.click(screen.getByRole("radio", { name: "15 mm" }));
    expect(screen.getByText(/150%/)).toBeVisible();
    expect(useRoomStore.getState().designState.plaster).toEqual({ thicknessMm: 15 });
    expect(screen.getByRole("radio", { name: "15 mm" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "15 mm" }));
    expect(useRoomStore.getState().designState.plaster).toBeNull();
    expect(screen.getByText(/Qalinlikni bilmasangiz/)).toBeVisible();
  });

  it("asks the shops for their plaster products", () => {
    renderSimplified();
    expect(getMaterials).toHaveBeenCalledWith(expect.objectContaining({ smeta_key: "suvoq" }));
  });
});
