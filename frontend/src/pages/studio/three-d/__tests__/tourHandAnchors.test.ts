import { describe, expect, it } from "vitest";
import { placeTourHandAnchor, TOUR_ANCHOR_PX } from "../TourHandAnchors";

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

describe("placeTourHandAnchor", () => {
  it("puts the anchor's centre on the projected spot, in page px, whatever the canvas's offset in its box", () => {
    const el = document.createElement("div");
    // The canvas starts 10 px into its box, which starts 50 px down the page.
    placeTourHandAnchor(el, { x: 120, y: 300 }, rect(10, 50, 390, 780), rect(0, 50, 400, 800));
    const centreX = 0 + parseFloat(el.style.left) + TOUR_ANCHOR_PX / 2;
    const centreY = 50 + parseFloat(el.style.top) + TOUR_ANCHOR_PX / 2;
    expect(Math.abs(centreX - (10 + 120))).toBeLessThan(1);
    expect(Math.abs(centreY - (50 + 300))).toBeLessThan(1);
    expect(el.style.display).toBe("block");
  });

  it("no spot: the anchor is taken off the layout, so the tour falls back to its fixed height", () => {
    const el = document.createElement("div");
    placeTourHandAnchor(el, { x: 1, y: 1 }, rect(0, 0, 10, 10), rect(0, 0, 10, 10));
    placeTourHandAnchor(el, null, rect(0, 0, 10, 10), rect(0, 0, 10, 10));
    expect(el.style.display).toBe("none");
  });
});
