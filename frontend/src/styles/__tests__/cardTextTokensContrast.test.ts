import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Text tokens used on platform cards (the admin «So'rovlar» tab among them: titles, routes,
// grey columns, status pills). Night once left that tab's text near-black on the dark card;
// every token must stay at WCAG AA (4.5:1) on the card and its soft tile, day and night.
const css = readFileSync(join(__dirname, "..", "global.css"), "utf8");

type Rgb = [number, number, number];

function channels(token: string): { day: Rgb; night: Rgb } {
  const found = [...css.matchAll(new RegExp(`${token}:\\s*(\\d+) (\\d+) (\\d+);`, "g"))].map(
    (m) => [Number(m[1]), Number(m[2]), Number(m[3])] as Rgb,
  );
  expect(found.length, token).toBeGreaterThanOrEqual(2);
  return { day: found[0], night: found[1] };
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("card text tokens", () => {
  for (const token of ["--ink", "--ink-muted", "--ok", "--warn", "--accent", "--bad"]) {
    for (const ground of ["--card", "--card-soft"]) {
      for (const theme of ["day", "night"] as const) {
        it(`${token} on ${ground} (${theme}) is at least 4.5:1`, () => {
          expect(contrast(channels(token)[theme], channels(ground)[theme])).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }
});
