import { describe, expect, it } from "vitest";
import { fmtSum, HERO_FLOORS, HERO_WALLS, heroEstimate, STUDIO_DEFAULT_WALLPAPER, STUDIO_WALLPAPERS, studioStats } from "./pricing";

const wallIndex = (key: string) => HERO_WALLS.findIndex((w) => w.key === key);
const floorIndex = (key: string) => HERO_FLOORS.findIndex((f) => f.key === key);
const studioIndex = (key: string) => STUDIO_WALLPAPERS.findIndex((w) => w.key === key);

// The control figures of the technical note (section 5).
describe("hero estimate", () => {
  it("prices the 4.20 × 3.40 × 2.80 m room with Moviy and Eman at 4 255 000", () => {
    const e = heroEstimate(wallIndex("ocean"), floorIndex("oak"));
    expect(e).toMatchObject({ rolls: 9, floorSqm: 16, wallCost: 1935000, floorCost: 2320000, total: 4255000 });
  });

  it("changes by 477 000 with Terrakota", () => {
    expect(heroEstimate(wallIndex("clay"), floorIndex("oak")).total).toBe(4732000);
  });

  it("follows typed dimensions: 4.20 × 5.00 × 2.80 m, Terrakota and Yong'oq is 7 364 000", () => {
    expect(heroEstimate(wallIndex("clay"), floorIndex("walnut"), 4.2, 5, 2.8).total).toBe(7364000);
  });

  it("does not round a whole drop or a whole m² up by float noise", () => {
    // 3 × 3 m: perimeter 12 m is exactly 20 drops; 9 × 1.1 = 9.9 → 10 m²
    expect(heroEstimate(0, 0, 3, 3, 2.5)).toMatchObject({ rolls: 5, floorSqm: 10 });
  });
});

describe("studio estimate", () => {
  it("is 5 792 000 for the sample room with Romb", () => {
    const s = studioStats(4.7, 3.3, 2.8, studioIndex("diamond"));
    expect(s).toMatchObject({ area: 14.2, rolls: 9, meters: 16, skirting: 7, wc: 1935000, fc: 2320000, sc: 476000, labor: 1061000, total: 5792000 });
  });

  it("is 6 269 000 with Tropik barg", () => {
    expect(studioStats(4.7, 3.3, 2.8, studioIndex("tropical")).total).toBe(6269000);
  });

  it("starts on Romb", () => {
    expect(STUDIO_WALLPAPERS[STUDIO_DEFAULT_WALLPAPER].key).toBe("diamond");
  });
});

it("groups thousands with spaces", () => {
  expect(fmtSum(4255000)).toBe("4 255 000");
});
