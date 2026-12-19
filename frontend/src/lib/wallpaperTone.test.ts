import { describe, expect, it } from "vitest";
import { brightnessLabel, isNeutralBrightness, toneLut, toneTableValues, toneValue } from "./wallpaperTone";

describe("wallpaperTone (parity with backend app/services/wallpaper_tone.py)", () => {
  it("1 is the identity", () => {
    expect(toneLut(1)).toEqual(Array.from({ length: 256 }, (_, i) => i));
    expect(isNeutralBrightness(1)).toBe(true);
    expect(isNeutralBrightness(undefined)).toBe(true);
    expect(isNeutralBrightness(1.05)).toBe(false);
  });

  it("matches the server's 8-bit values", () => {
    // From tone_lut on the server: 1.6 → [147]=227, [190]=248, [255]=254, [127]=203, [128]=205;
    // 1.8 → [255]=255; 1.3 → [220]=245; 0.6 → [200]=120.
    const l16 = toneLut(1.6);
    expect([l16[147], l16[190], l16[255], l16[127], l16[128]]).toEqual([227, 248, 254, 203, 205]);
    expect(toneLut(1.8)[255]).toBe(255);
    expect(toneLut(1.3)[220]).toBe(245);
    expect(toneLut(0.6)[200]).toBe(120);
  });

  it("the SVG table interpolates within about one 8-bit step of the curve", () => {
    for (const b of [0.6, 1.3, 1.8]) {
      const table = toneTableValues(b).split(" ").map(Number);
      const n = table.length - 1;
      for (let v = 0; v <= 255; v++) {
        const pos = (v / 255) * n;
        const i = Math.min(n - 1, Math.floor(pos));
        const approx = table[i] + (table[i + 1] - table[i]) * (pos - i);
        expect(Math.abs(approx - toneValue(v / 255, b)) * 255).toBeLessThan(1.5);
      }
    }
  });

  it("labels", () => {
    expect(brightnessLabel(1)).toBe("");
    expect(brightnessLabel(1.3)).toBe("+30%");
    expect(brightnessLabel(0.8)).toBe("−20%");
  });
});
