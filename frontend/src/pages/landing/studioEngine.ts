/**
 * The landing's scroll demo (prototype studio.js): seven steps of a room drawn on a 2D canvas, from the
 * LiDAR scan to the estimate. The section is tall and its stage sticks while the page scrolls; each
 * stretch of the scroll is one step, and the step buttons jump straight to one.
 *
 * Step 04 (wallpaper) is the landing's sample room: «Demoni ko'rish» and the #story / #oboy links open it.
 * The prices and the estimate come from ./pricing.
 *
 * React renders the frame; this code fills the step list, the copy, the tools panel and the canvas. It
 * returns `dispose`, which removes its window listeners and stops its frames.
 */
import { fmtSum, STUDIO_NOTCH, STUDIO_PRICES, STUDIO_WALLPAPERS, studioStats } from "./pricing";
import { download } from "./heroEngine";
import type { LandingContext } from "./landingContext";

export type StudioEngine = { setLanguage(): void; jumpToDemo(): void; dispose(): void };

type P = [number, number];
type Tri = [string, string, string];
type Fill = string | CanvasGradient | CanvasPattern;
type Hit = Record<string, number>;

/** The studio's finishes: the six wallpapers, then the oak laminate. */
const FINISH_KEYS = [...STUDIO_WALLPAPERS.map((w) => w.key), "oak"] as const;
const finishPrice = (i: number) => (i === 6 ? STUDIO_PRICES.laminatePerSqm : STUDIO_WALLPAPERS[i].price);

/** Where each step starts, as a share of the section's scroll. */
const STOPS = [0, 0.13, 0.26, 0.39, 0.6, 0.74, 0.89, 1];
/** How long each step's own animation runs, ms. */
const DURATION = [2400, 2000, 1250, 7500, 1900, 3700, 1];
/** Heights the furniture is picked up at (rug, bed, nightstand, wardrobe, desk, chair), m. */
const PICK_HEIGHT = [0, 0.5, 0.41, 1.65, 0.79, 0.49];

export function startStudio({ root: page, tr, ts, motion }: LandingContext): StudioEngine {
  const $ = <T extends Element = HTMLElement>(s: string) => page.querySelector(s) as T;
  const all = <T extends Element = HTMLElement>(s: string) => [...page.querySelectorAll<T>(s)] as T[];
  const money = (n: number) => fmtSum(n) + " " + tr("sum");

  const root = $("#story");
  const pin = $(".walk");
  const board = $(".studio-board");
  const nav = $(".studio-nav");
  const tools = $(".studio-tools");
  const palette = $(".textures");
  const canvas = $<HTMLCanvasElement>("#interior");
  const ctx = canvas.getContext("2d");
  if (!ctx) return { setLanguage() {}, jumpToDemo() {}, dispose() {} };

  const stepName = (i: number) => ts(`steps.${i}.name`);
  const titleFor = (i: number) => ts("patterns." + FINISH_KEYS[i]);
  const dec = (n: number) => Number(n).toFixed(2);
  const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
  const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
  const pad = (i: number) => String(i).padStart(2, "0");

  let phase = -1;
  let pattern = 1;
  let manual = false;
  let oak = false;
  let focusFloor = false;
  let progress = 0;
  let started = 0;
  let updating = 0;
  let anim = 0;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverHint = -1;
  let W = 4.7;
  let H = 2.8;
  const D = 3.3;
  let win = 2.35;
  let winSide = 0;
  let count = 6;
  let activeItem = -1;
  let placed = false;
  let winSet = false;
  let scaled = false;
  let tracking: Hit | null = null;
  const notch = STUDIO_NOTCH.width;
  const depth = STUDIO_NOTCH.depth;
  const winW = 1.4;
  let objs: [number, number, number, number][] = [];

  function arrange() {
    objs = [
      [0.93, 1.39, 1.94, 1.61],
      [winSide ? 1.56 : clamp(win - 0.79, 1.2, W - 2.5), 0.025, 1.58, 2.07],
      [0.98, 0.06, 0.5, 0.48],
      [W - 0.87, 0.025, 0.84, 0.6],
      [0.04, D - 0.66, 0.68, 0.64],
      [0.81, D - 0.51, 0.43, 0.43],
    ];
  }
  arrange();
  const stats = () => studioStats(W, D, H, pattern);

  /** A 256 px repeating swatch for each finish, drawn here (no image files). */
  function tile(i: number): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d") as CanvasRenderingContext2D;
    const rect = (x: number, y: number, w: number, h: number, col: string) => {
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
    };
    const path = (pts: P[], col: string, l = 1) => {
      g.beginPath();
      pts.forEach((a) => g.lineTo(...a));
      g.strokeStyle = col;
      g.lineWidth = l;
      g.stroke();
    };
    let seed = 23;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    rect(0, 0, 256, 256, ["#f4f4fa", "#d6e8df", "#edc7c6", "#164935", "#c0c5ce", "#bc844d", "#d7a170"][i]);
    if (i === 0)
      for (let x = 0; x < 256; x += 32) {
        rect(x, 0, 13, 256, "#b6c6e4");
        rect(x + 15, 0, 2, 256, "#d6dff0");
      }
    if (i === 1) {
      for (let a = -256; a <= 512; a += 128) {
        path([[a, 0], [a + 256, 256]], "#94b5ae", 2);
        path([[a, 0], [a - 256, 256]], "#94b5ae", 2);
      }
      for (let j = 0; j < 4; j++)
        for (let k = 0; k < 4; k++)
          if ((j + k) % 2 === 1) {
            g.save();
            g.translate(j * 64, k * 64);
            g.rotate(Math.PI / 4);
            rect(-10, -10, 20, 20, "#fffef3");
            g.restore();
          }
    }
    if (i === 2 || i === 3)
      for (let x = -1; x < 3; x++)
        for (let y = -1; y < 3; y++) {
          g.save();
          g.translate(46 + x * 128, 55 + y * 128 + 38 * (x % 2));
          g.rotate((y % 2 === 0 ? -1 : 1) * 0.67);
          if (i === 2) {
            for (let j = 0; j < 8; j++) {
              g.rotate(Math.PI / 4);
              g.beginPath();
              g.ellipse(0, j % 2 ? 15 : 31, j % 2 ? 13 : 8, j % 2 ? 18 : 22, 0, 0, 7);
              g.fillStyle = j % 2 ? "#fff4ec" : "#849d79";
              g.fill();
            }
            g.fillStyle = "#dc826e";
            g.beginPath();
            g.arc(0, 0, 10, 0, 7);
            g.fill();
          } else {
            g.beginPath();
            g.moveTo(0, -55);
            g.bezierCurveTo(29, -35, 32, 11, 0, 50);
            g.bezierCurveTo(-26, 32, -33, -19, 0, -55);
            g.fillStyle = "#317c5a";
            g.fill();
            path([[0, -48], [0, 52]], "#90b889", 2);
            for (let k = -16; k <= 26; k += 10) for (const side of [-1, 1]) path([[0, k], [side * (18 - Math.abs(k) * 0.2), k - 15]], "#68a674", 1);
          }
          g.restore();
        }
    if (i === 4) {
      for (let n = 0; n < 250; n++) {
        g.fillStyle = rand() < 0.5 ? "#2229" : "#fff9";
        g.globalAlpha = 0.024;
        g.beginPath();
        g.arc(rand() * 256, rand() * 256, rand() * 50, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
      for (let a = 0; a <= 256; a += 128) {
        rect(a, 0, 1.8, 256, "#828d98");
        rect(0, a, 256, 1.8, "#828d98");
        rect(a + 7, 7, 4, 4, "#9a9fa7");
      }
    }
    if (i === 5 || i === 6) {
      const n = i === 5 ? 32 : 42.667;
      for (let j = 0; j < 256; j += n) {
        const shade = rand() * 10;
        rect(j, 0, n, 256, "rgba(100,42,10," + shade * 0.024 + ")");
        rect(j, 0, i === 5 ? 5 : 1, 256, i === 5 ? "#67452f" : "#9b6c45");
        rect(j + (i === 5 ? 5 : 1), 0, 1, 256, "#ffffff7a");
        if (i === 6) rect(j, rand() * 256, n, 1, "#8b5e3d");
        for (let k = 0; k < 90; k++) {
          const x = j + rand() * n;
          const y = rand() * 256;
          path([[x, y], [x + rand() * 2, y - 27], [x, y - 81]], rand() < 0.5 ? "#54240619" : "#fff6df29", 0.5);
        }
      }
    }
    for (let k = 0; k < 8000; k++) rect(rand() * 256, rand() * 256, 1, 1, rand() < 0.5 ? "#1214330c" : "#fff2");
    return c;
  }
  const tiles = FINISH_KEYS.map((_, i) => tile(i));
  const src = tiles.map((c) => c.toDataURL());

  // ---- projection and drawing ----
  let g: CanvasRenderingContext2D = ctx;
  let A = 0, B = 0, C = 0, E = 0, Z = 0, X = 0, Y = 0;
  let handles: P[] = [];
  function projection(tilt = 1) {
    const rot = (tilt * Math.PI) / 4;
    let scale = Math.min(
      660 / (W * Math.cos(rot) + D * Math.sin(rot)),
      490 / (D * Math.cos(rot) + W * Math.sin(rot)) / (1 - 0.5 * tilt),
      525 / ((D + W) * 0.35 + H * 0.88),
    );
    if (tilt === 0) scale = Math.min(545 / W, 380 / D);
    A = scale * Math.cos(rot);
    B = -scale * Math.sin(rot);
    C = scale * Math.sin(rot) * (1 - 0.52 * tilt);
    E = scale * Math.cos(rot) * (1 - 0.52 * tilt);
    Z = scale * 0.89 * tilt;
    X = 380 - (A * W + B * D) * 0.5;
    Y = 303 - (C * W + E * D - Z * H) * 0.5;
  }
  const pt = (x: number, y: number, z = 0): P => [X + A * x + B * y, Y + C * x + E * y - Z * z];
  function inverse(x: number, y: number, z = 0): P {
    x -= X;
    y -= Y - Z * z;
    return [(x * E - y * B) / (A * E - B * C), (y * A - x * C) / (A * E - B * C)];
  }
  function path(p: P[]) {
    g.beginPath();
    for (let i = 0; i < p.length; i++) g.lineTo(...p[i]);
  }
  function shape(p: P[], fill?: Fill, stroke?: Fill, width = 1) {
    path(p);
    g.closePath();
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    }
  }
  function line(p: P[], col: string, width = 1, dash: number[] = []) {
    path(p);
    g.setLineDash(dash);
    g.strokeStyle = col;
    g.lineWidth = width;
    g.stroke();
    g.setLineDash([]);
  }
  function rr(x: number, y: number, w: number, h: number, r: number, c: Fill) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = c;
    g.fill();
  }
  function dot(x: number, y: number, r: number, c: string) {
    g.fillStyle = c;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
  }
  function text(t: string, x: number, y: number, c = "#183668", size = 19, bold = 600, align: CanvasTextAlign = "center") {
    g.font = bold + " " + size + "px Inter, sans-serif";
    g.textAlign = align;
    g.textBaseline = "middle";
    g.fillStyle = c;
    g.fillText(t, x, y);
  }
  function tag(t: string, x: number, y: number, back = "#fff", color = "#183668", size = 19) {
    g.save();
    g.font = "600 " + size + "px Inter, sans-serif";
    const w = g.measureText(t).width + 28;
    x = clamp(x, w / 2 + 5, 755 - w / 2);
    y = clamp(y, 21, 589);
    g.shadowColor = "#081c4335";
    g.shadowBlur = 14;
    g.shadowOffsetY = 4;
    rr(x - w / 2, y - 19, w, 38, 11, back);
    g.restore();
    text(t, x, y, color, size);
  }
  function grad(x: number, y: number, u: number, v: number, ...c: string[]) {
    const gr = g.createLinearGradient(x, y, u, v);
    c.forEach((k, i) => gr.addColorStop(i / (c.length - 1), k));
    return gr;
  }
  function layer(pos: P, u: P, v: P, fn: () => void) {
    g.save();
    g.transform(u[0], u[1], v[0], v[1], ...pos);
    fn();
    g.restore();
  }
  function box(x: number, y: number, z: number, w: number, d: number, h: number, top: string, face: string, side?: string) {
    const points = (zz: number) => ([[x, y], [x + w, y], [x + w, y + d], [x, y + d]] as P[]).map((p) => pt(...p, zz));
    const a = points(z);
    const b = points(z + h);
    shape([a[1], a[2], b[2], b[1]], side || face, side || face, 0.7);
    shape([a[2], a[3], b[3], b[2]], face, face, 0.7);
    shape(b, top, top, 0.7);
  }
  const plan = (): P[] => [[0, 0], [W, 0], [W, D - depth], [W - notch, D - depth], [W - notch, D], [0, D]];
  const plane = (fn: () => void) => layer(pt(0, 0), [A, C], [B, E], fn);

  function plaster(which: number, h: number, patternIndex: number) {
    const span = which ? D : W;
    const axis: P = which ? [B, E] : [A, C];
    const wallAt = (u: number, v: number) => (which ? pt(0, u, v) : pt(u, 0, v));
    layer(pt(0, 0), axis, [0, -Z], () => {
      g.beginPath();
      g.rect(0, 0, span, h);
      g.clip();
      if (patternIndex >= 0) {
        g.save();
        const scale = (patternIndex === 5 ? 1.3 : 1.86) / 256;
        g.scale(scale, scale);
        g.fillStyle = g.createPattern(tiles[patternIndex], "repeat") as CanvasPattern;
        g.fillRect(0, 0, span / scale, h / scale);
        g.restore();
      } else {
        g.fillStyle = which ? "#dae2f1" : "#fff";
        g.fillRect(0, 0, span, h);
      }
      g.fillStyle = grad(0, 0, span, 0, "#18283e45", which ? "#23396229" : "#ffffff03", which ? "#192c4327" : "#ffffff10");
      g.fillRect(0, 0, span, h);
      g.fillStyle = grad(0, 0, 0, 0.36, "#1a243c4a", "#1a243c00");
      g.fillRect(0, 0, span, 0.36);
      rr(0, 0, span, 0.085, 0, "#fffcf6");
      if (which) {
        rr(0.48, 0, 0.99, 2.19, 0, "#fdf8ed");
        rr(0.525, 0, 0.9, 2.15, 0, "#8a5837");
        rr(0.548, 0, 0.877, 2.126, 0, grad(0.52, 0, 1.44, 0, "#bf885b", "#d19e72", "#bd875b"));
        for (let j = 0; j < 18; j++) rr(0.56 + j * 0.048, 0, 0.004, 2.11, 0, "#5f331d20");
        rr(0.68, 0.17, 0.62, 1.8, 0.01, "#a26d4666");
        rr(0.7, 0.19, 0.58, 1.76, 0.01, "#c89266");
        rr(1.27, 0.94, 0.062, 0.16, 0.024, "#524739");
        rr(1.17, 1, 0.18, 0.034, 0.012, "#f5d689");
      }
      if (phase >= 4 && winSide === which) {
        const off = win - winW / 2;
        const hi = Math.min(1.33, H - 1.12);
        g.save();
        g.translate(off, 0.86);
        rr(-0.058, -0.074, winW + 0.116, hi + 0.155, 0.012, "#20355966");
        rr(-0.035, -0.025, winW + 0.08, hi + 0.08, 0, "#fff");
        rr(0.015, 0.035, winW - 0.038, hi - 0.022, 0, grad(0, 0, 0, hi, "#f9feff", "#a9d4f7", "#7bb3e2"));
        shape([[0.03, 0.36], [0.03, 0.65], [0.73, hi], [1.03, hi]], "#ffffff5a");
        shape([[0.39, 0.035], [0.59, 0.035], [1.36, 0.97], [1.36, 1.2]], "#ffffff77");
        rr(0.674, 0, 0.052, hi, 0, "white");
        rr(0, hi * 0.72, winW, 0.038, 0, "white");
        rr(-0.09, -0.073, winW + 0.185, 0.097, 0.01, "#f4f5ff");
        g.restore();
      }
    });
    const lip: P = which ? [-A * 0.103, -C * 0.103] : [-B * 0.103, -E * 0.103];
    const a = wallAt(0, h);
    const b = wallAt(span, h);
    const c = wallAt(span, 0);
    const plus = (p: P): P => [p[0] + lip[0], p[1] + lip[1]];
    shape([a, b, plus(b), plus(a)], "#fff", "#d1dcec", 1);
    shape([b, c, plus(c), plus(b)], which ? "#cdd5e1" : "#d7dfed", "#bfcbdb", 1);
  }

  function shell(h: number) {
    const floorPts = plan().map((p) => pt(...p));
    const under = plan().map((p) => pt(...p, -0.14));
    g.save();
    g.shadowOffsetY = 21;
    g.shadowColor = "#1129594d";
    g.shadowBlur = 47;
    shape(under, "#b0c0d5");
    g.restore();
    for (let j = 1; j < 5; j++) shape([floorPts[j], floorPts[j + 1], under[j + 1], under[j]], j % 2 ? "#a7b7ce" : "#cdd8e6");
    plane(() => {
      path(plan());
      g.closePath();
      g.clip();
      if (phase >= 4 || (phase === 3 && oak)) {
        g.save();
        g.scale(0.007, 0.007);
        g.fillStyle = g.createPattern(tiles[6], "repeat") as CanvasPattern;
        g.fillRect(0, 0, W / 0.007, D / 0.007);
        g.restore();
      } else {
        g.fillStyle = grad(0, 0, W, D, "#9eafc9", "#c3d0e1", "#e7edf4");
        g.fillRect(0, 0, W, D);
      }
      for (let i = 0; i < 2; i++) {
        g.fillStyle = grad(0, 0, i ? 0.68 : 0, i ? 0 : 0.68, "#11213950", "#11213911", "#11213900");
        g.fillRect(0, 0, W, D);
      }
      if (phase >= 4) {
        const u = win - 0.7;
        g.save();
        if (winSide) g.transform(0, 1, 1, 0, 0, 0);
        for (let j = 0; j < 2; j++)
          shape([[u + j * 0.7, 0.34], [u + j * 0.7 + 0.65, 0.34], [u + j * 0.7 + 1.2, 2.07], [u + j * 0.7 + 0.55, 2.07]], "#fff8cb62");
        g.restore();
      }
    });
    if (h > 0.001) {
      plaster(1, h, phase >= 3 ? pattern : -1);
      plaster(0, h, phase >= 3 ? pattern : -1);
    }
  }

  function item(i: number, x: number, y: number, w: number, d: number, lift = 0, chosen = false) {
    const wood: Tri = ["#eac6a0", "#c99360", "#a36b42"];
    const cream: Tri = ["#fffcf6", "#e2d5c4", "#b9a895"];
    const white: Tri = ["#fff", "#f1f4fa", "#c7d1e1"];
    const block = (u: number, v: number, z: number, b: number, c: number, h: number, top: string, face: string, side?: string) =>
      box(x + u, y + v, z + lift, b, c, h, top, face, side);
    const air = (u: number, v: number, z: number) => pt(x + u, y + v, z + lift);
    plane(() => {
      g.shadowColor = "#25181066";
      g.shadowBlur = 18;
      rr(x - 0.02, y - 0.02, w + 0.04, d + 0.04, 0.05, chosen ? "#2762ff" : "#24110335");
    });
    if (i === 0) {
      layer(air(0, 0, 0.015), [A, C], [B, E], () => {
        rr(0, 0, w, d, 0.045, "#abc2cd");
        rr(0.035, 0.035, w - 0.07, d - 0.07, 0.04, "#376b82");
        rr(0.08, 0.08, w - 0.16, d - 0.16, 0.025, "#d8dfdb");
        rr(0.09, 0.09, w - 0.18, d - 0.18, 0.025, "#4a8092");
        for (let u = 0.17; u < w - 0.13; u += 0.13) for (let v = 0.17; v < d - 0.13; v += 0.13) dot(u, v, 0.012, "#f5f4e577");
      });
    } else if (i === 1) {
      block(0, 0, 0.04, w, d, 0.24, ...wood);
      block(0, 0, 0.05, w, 0.095, 0.94, ...wood);
      block(0.04, 0.12, 0.28, w - 0.08, d - 0.16, 0.21, ...white);
      block(0.035, 0.68, 0.43, w - 0.07, d - 0.71, 0.125, "#829ee2", "#4968a0", "#5675b4");
      block(0.015, 0.55, 0.48, w - 0.03, 0.24, 0.09, "#f9fcff", "#c9d5f2", "#ccdaf3");
      block(-0.012, 1.57, 0.48, w + 0.024, 0.312, 0.105, "#244ba1", "#17336d", "#173365");
      for (let j = 0; j < 2; j++) {
        const u = 0.09 + j * 0.719;
        block(u, 0.145, 0.495, 0.677, 0.365, 0.115, ...white);
        block(u + 0.074, 0.326, 0.542, 0.48, 0.156, 0.21, "#d9e3f7", "#a4b8db", "#7f92b5");
      }
    } else if (i === 2) {
      block(0, 0, 0.09, w, d, 0.43, ...wood);
      for (const z of [0.14, 0.32]) {
        block(0.024, d, z, w - 0.048, 0.025, 0.155, ...cream);
        dot(...air(0.25, d + 0.036, z + 0.073), 3, "#544234");
      }
      block(0.18, 0.128, 0.52, 0.137, 0.14, 0.06, ...wood);
      line([air(0.247, 0.2, 0.58), air(0.247, 0.2, 0.76)], "#a7753c", 3);
      dot(...air(0.247, 0.2, 0.796), 13, "#fff9db");
    } else if (i === 3) {
      block(0, 0, 0.04, w, d, 2.075, ...wood);
      for (let j = 0; j < 2; j++) {
        block(0.023 + j * 0.403, d, 0.12, 0.39, 0.03, 1.965, ...cream);
        const u = 0.36 + j * 0.116;
        line([air(u, d + 0.04, 0.94), air(u, d + 0.04, 1.25)], "#826347", 3);
      }
    } else if (i === 4) {
      for (const u of [0.04, w - 0.09]) for (const v of [0.045, d - 0.09]) block(u, v, 0.02, 0.044, 0.047, 0.71, "#837466", "#46362b", "#654f3d");
      block(0, 0, 0.722, w, d, 0.08, ...wood);
      block(0.148, 0.18, 0.801, 0.345, 0.31, 0.02, ...white);
      block(0.14, 0.19, 0.83, 0.032, 0.289, 0.244, "#bcc5d2", "#666c86", "#224170");
    } else {
      for (const u of [0.03, w - 0.08]) for (const v of [0.04, d - 0.08]) block(u, v, 0.02, 0.04, 0.04, 0.41, ...wood);
      block(0, 0, 0.43, w, d, 0.07, ...cream);
      block(w - 0.045, 0, 0.48, 0.048, d, 0.38, ...cream);
    }
  }

  /** Furniture thumbnails for step 06, drawn once. */
  const thumbs = objs.map(([, , w, d], i) => {
    const el = document.createElement("canvas");
    el.width = 150;
    el.height = 130;
    g = el.getContext("2d") as CanvasRenderingContext2D;
    projection();
    const scale = [0.51, 0.54, 1.25, 0.5, 0.97, 1.15][i];
    g.translate(75, 65);
    g.scale(scale, scale);
    const [cx, cy] = pt(w / 2, d / 2, [0.01, 0.33, 0.4, 1.02, 0.46, 0.42][i]);
    g.translate(-cx, -cy);
    item(i, 0, 0, w, d);
    g = ctx;
    return el.toDataURL();
  });

  function guide(a: P, b: P, txt: string, above = 0) {
    line([a, b], "#2662f7", 2, [6, 5]);
    for (const p of [a, b]) {
      dot(...p, 5, "#fff");
      dot(...p, 3, "#255ef4");
    }
    tag(txt, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + above, "#174de0", "white", 18);
  }

  function boardScene() {
    if (phase === 0) {
      projection(0);
      const pts = plan().map((p) => pt(...p));
      const cx = 380;
      const cy = 303;
      const theta = Math.PI * 2 * progress - Math.PI * 0.5;
      const rays: P[] = [];
      shape(pts, "#2560d826", "#7db5ff80", 2);
      for (let k = 0; k < 1260; k++) {
        const a = (2 * Math.PI * k) / 1260 - Math.PI * 0.5;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        let distance = Math.min(Math.abs((A * W * 0.5) / cos), Math.abs((E * D * 0.5) / sin));
        if (cos > 0 && sin > 0) distance = Math.min(distance, Math.max(((W / 2 - notch) * A) / cos, ((D / 2 - depth) * E) / sin));
        if (k < progress * 1260) rays.push([cx + distance * cos, cy + distance * sin]);
      }
      if (progress < 1 && rays.length) {
        g.save();
        path(pts);
        g.clip();
        g.beginPath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, 420, theta - 0.57, theta);
        g.closePath();
        g.fillStyle = "#49caff44";
        g.fill();
        line([[cx, cy], rays[rays.length - 1]], "#65e0ff", 3);
        g.restore();
      }
      for (let i = 0; i < rays.length; i++) {
        const [x, y] = rays[i];
        dot(x + Math.sin(i * 34.11) * 5, y + Math.cos(i * 2.13) * 5, i % 4 === 0 ? 2.9 : 1.9, i % 2 ? "#75edff" : "#effaff");
      }
      g.save();
      g.translate(cx, cy);
      g.rotate(theta + Math.PI * 0.5);
      for (const r of [88, 125]) {
        g.beginPath();
        g.arc(0, 0, r, 0, 7);
        g.strokeStyle = "#71c5ff65";
        g.lineWidth = 1.5;
        g.stroke();
      }
      rr(-33, -61, 66, 122, 13, "#afccff");
      rr(-30, -58, 60, 116, 11, "#091636");
      rr(-26, -54, 52, 108, 9, grad(-26, -54, 26, 54, "#2d62e5", "#14316e"));
      rr(-12, -51, 24, 6, 4, "#061534");
      for (let j = 0; j < 4; j++) {
        g.save();
        g.rotate((j * Math.PI) / 2);
        line([[-15, -5], [-15, -15], [-5, -15]], "#fff", 2.5);
        g.restore();
      }
      dot(0, 0, 3, "#fff");
      g.restore();
      return;
    }
    if (phase === 1) {
      projection(0);
      const pp = plan().map((p) => pt(...p));
      const v = progress * 6;
      if (v === 6) shape(pp, "#507cda3f");
      pp.forEach(([x, y], i) => {
        if (i > v) return;
        const [u, vv] = pp[(i + 1) % 6];
        const t = clamp(v - i);
        line([[x, y], [x + (u - x) * t, y + (vv - y) * t]], "#e7f6ff", 5);
        dot(x, y, 8, "#5ab4ff");
        dot(x, y, 4, "#fff");
        if (t === 1) {
          const off = [[0, -33], [48, 0], [0, 28], [45, 6], [0, 34], [-46, 0]][i];
          tag(dec([W, D - depth, notch, depth, W - notch, D][i]) + " m", (x + u) * 0.5 + off[0], (y + vv) * 0.5 + off[1], "#203e79", "#dbefff", 18);
        }
      });
      if (progress === 1) text(stats().area.toFixed(1) + " m²", 380, 300, "white", 35);
      return;
    }
    projection(phase === 2 ? 0.001 + 0.999 * ease(progress * 1.75) : 1);
    const h = phase === 2 ? H * ease((progress - 0.2) / 0.8) : H;
    shell(h);
    if (phase === 2 && progress > 0.8) {
      handles = [pt(0, 0, H), pt(W, 0, H)];
      guide(pt(0, 0, 0), pt(0, 0, H), dec(H) + " m");
      guide(pt(W, D - depth, -0.18), pt(0, D - depth, -0.18), dec(W) + " m");
      handles.forEach(([x, y], i) => {
        dot(x, y, 21, "white");
        dot(x, y, 18, "#235af9");
        g.save();
        g.translate(x, y);
        if (i) g.rotate(Math.PI / 2);
        for (const d of [-1, 1]) line([[-6, d * 5], [0, d * 10], [6, d * 5]], "#fff", 2.7);
        g.restore();
      });
    }
    if (phase === 4) {
      const at = (u: number, z: number) => (winSide ? pt(0, u, z) : pt(u, 0, z));
      const len = winSide ? D : W;
      const a = at(win, 1.43);
      guide(at(0, 1.42), at(win - 0.7, 1.42), dec(win - 0.7) + " m", -16);
      guide(at(win + 0.7, 1.42), at(len, 1.42), dec(len - win - 0.7) + " m", -16);
      dot(...a, 17, "#fff");
      dot(...a, 12, "#225bfa");
      if (Math.abs(win - len / 2) < 0.01) {
        line([at(win, 0), at(win, H)], "#2867ff", 2, [5, 5]);
        tag(ts("centre"), ...at(win, H + 0.12));
      }
    }
    if (phase >= 5) {
      const list = objs.map((o, i) => ({ o, i })).filter(({ i }) => i < count || phase === 6);
      list.sort((a, b) => (a.i === 0 ? -1 : b.i === 0 ? 1 : a.o[0] + a.o[1] - (b.o[0] + b.o[1])));
      for (const { o, i } of list) {
        const t = phase === 5 && !placed ? ease((progress * 6 - i) * 1.6) : 1;
        g.save();
        g.globalAlpha = t;
        item(i, ...o, (1 - t) * 0.94, i === activeItem);
        g.restore();
      }
      if (activeItem >= 0 && phase === 5) {
        const [x, y, w] = objs[activeItem];
        guide(pt(x + w / 2, 0), pt(x + w / 2, y), dec(y) + " m");
      }
    }
    if (phase === 6) {
      const { rolls, meters, skirting } = stats();
      const callouts: [number, number, number, string, number, number][] = [
        [0, 2.43, 1.97, stepName(3) + " · " + rolls + " " + tr("roll"), 155, 89],
        [W - 0.19, 1.32, 0, tr("floor") + " · " + meters + " m²", 622, 553],
        [0, 1.62, 0.1, ts("skirting") + " · " + skirting, 133, 472],
      ];
      for (const [u, v, z, t, sx, sy] of callouts) {
        const a = pt(u, v, z);
        line([a, [sx, sy]], "#3362e8", 2.2);
        dot(...a, 8, "white");
        dot(...a, 5, "#295fff");
        tag(t, sx, sy);
      }
    }
  }
  function draw() {
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, 760, 610);
    g.lineJoin = "round";
    g.lineCap = "round";
    boardScene();
  }

  // ---- the side panel ----
  const lineInfo = (name: string, val: string, cls = "") => '<div class="studio-line ' + cls + '"><span>' + name + "</span><b>" + val + "</b></div>";
  const makeRange = (key: string, label: string, min: number, max: number, val: number) =>
    "<label>" + lineInfo(label, '<span id="' + key + 'Value">' + dec(val) + "</span> m") + '<input aria-label="' + label + '" type="range" min="' + min + '" max="' + max + '" step=".01" value="' + val + '" id="' + key + '"></label>';
  const materialRow = (i: number) =>
    '<button type="button" class="' + (i === 6 ? "surface" : "material") + '" data-finish="' + i + '" aria-pressed="false"><img alt="" src="' + src[i] + '"><span>' + titleFor(i) + "</span><small>" + money(finishPrice(i)) + " / " + (i === 6 ? "m²" : tr("roll")) + "</small></button>";
  function entries(): [string, string, number][] {
    const { rolls, meters, skirting, wc, fc, sc, labor, area } = stats();
    return [
      [stepName(3) + " · " + titleFor(pattern), rolls + " " + tr("roll"), wc],
      [titleFor(6), meters + " m²", fc],
      [ts("skirting") + " 2,5 m", skirting + " " + ts("pcs"), sc],
      [ts("labour"), area.toFixed(1) + " m²", labor],
    ];
  }
  function bill() {
    return (
      entries().map(([name, amount, price]) => '<div class="billrow"><span>' + name + "</span><span>" + amount + "</span><b>" + fmtSum(price) + "</b></div>").join("") +
      lineInfo(ts("total"), money(stats().total), "total") +
      '<p class="fine">' + ts("fine") + '</p><button type="button" class="downloadStory">' + tr("save") + "</button>"
    );
  }
  function exportBill() {
    const text = [
      "andoza.ai   /   " + stepName(6),
      stats().area.toFixed(1) + " m²",
      ...entries().map(([n, q, p]) => n + "    " + q + "    " + money(p)),
      ts("total") + "    " + money(stats().total),
      ts("fine"),
    ].join("\r\n");
    download("andoza-studio.txt", text);
  }
  function refreshPanel() {
    const { area, rolls, meters, wc, fc } = stats();
    $(".roomstats").textContent = ts("bedroom") + "  ·  " + area.toFixed(1) + " m²";
    const display = $("#studioReadout");
    if (!display) return;
    if (phase === 0) display.innerHTML = lineInfo(ts("points"), fmtSum(Math.floor(1260 * progress))) + lineInfo(ts("device"), "iPhone / iPad Pro");
    if (phase === 1) display.innerHTML = lineInfo(ts("walls"), Math.floor(progress * 6) + " / 6") + lineInfo(tr("area"), progress === 1 ? area.toFixed(1) + " m²" : "—");
    if (phase === 2) {
      $("#riseHValue").textContent = dec(H * ease((progress - 0.2) / 0.8));
      $("#riseWValue").textContent = dec(W);
      $<HTMLInputElement>("#riseH").value = String(H);
      $<HTMLInputElement>("#riseW").value = String(W);
    }
    if (phase === 3) {
      all("[data-finish]").forEach((el) => {
        const index = +(el.dataset.finish ?? 0);
        el.setAttribute("aria-pressed", String(index === 6 ? oak : index === pattern));
        el.classList.toggle("guide", el.classList.contains("texture") && index === hoverHint && !manual);
      });
      const label = focusFloor && oak ? titleFor(6) + " · " + meters + " m²" : titleFor(pattern) + " · " + rolls + " " + tr("roll");
      display.innerHTML = lineInfo(label, money(focusFloor && oak ? fc : wc), "total");
    }
    if (phase === 4) {
      const len = winSide ? D : W;
      const range = $<HTMLInputElement>("#windowPos");
      range.value = String(win);
      range.max = String(len - 0.73);
      range.min = String(winSide ? 2.24 : 0.73);
      display.innerHTML = lineInfo(ts("left"), dec(win - 0.7) + " m") + lineInfo(ts("right"), dec(len - win - 0.7) + " m");
    }
    if (phase === 5) {
      all("[data-item]").forEach((el, i) => {
        el.setAttribute("aria-pressed", String(i < count));
        (el.querySelector("span") as HTMLElement).textContent = i < count ? "✓" : "+";
      });
      const used = objs.slice(1, count).reduce((sum, [, , w, d]) => sum + w * d, 0);
      display.innerHTML = lineInfo(ts("placed"), count + " / 6") + lineInfo(ts("free"), (area - used).toFixed(1) + " m²");
    }
  }
  function buildPanel() {
    nav.innerHTML = STOPS.slice(0, 7)
      .map((_, i) => '<button type="button" data-jump="' + i + '" class="' + (phase > i ? "past" : "") + '" ' + (phase === i ? 'aria-current="step"' : "") + "><span>" + pad(i + 1) + "</span>" + stepName(i) + "</button>")
      .join("");
    $(".studio-copy h2").textContent = ts(`steps.${phase}.title`);
    $(".studio-copy p").textContent = ts(`steps.${phase}.desc`);
    canvas.setAttribute("aria-label", ts(`steps.${phase}.title`));
    canvas.style.cursor = phase === 2 || phase === 4 || phase === 5 ? "grab" : "default";
    $(".pageNo").textContent = pad(phase + 1) + " / 07";
    const back = $("#backStage");
    back.textContent = ts("back");
    back.hidden = phase === 0;
    $("#goStage").textContent = phase === 6 ? tr("replay") : ts("next");
    const skip = $(".studio-foot a");
    skip.textContent = ts("skip");
    skip.hidden = phase === 6;
    board.dataset.phase = String(phase);
    let contents = "";
    palette.innerHTML = "";
    if (phase === 2) contents = makeRange("riseH", tr("height"), 2.4, 3.5, H) + makeRange("riseW", tr("width"), 4.45, 5.8, W);
    if (phase === 3) {
      contents = '<div class="materials">' + STUDIO_WALLPAPERS.map((_, i) => materialRow(i)).join("") + "</div>" + materialRow(6);
      palette.innerHTML = STUDIO_WALLPAPERS.map(
        (_, i) => '<button type="button" class="texture" data-finish="' + i + '" aria-label="' + titleFor(i) + '" title="' + titleFor(i) + '"><img alt="" src="' + src[i] + '"><small>' + (i + 1) + "</small></button>",
      ).join("");
    }
    if (phase === 4) contents = '<input type="range" aria-label="' + stepName(4) + '" min="0.73" max="' + (W - 0.73) + '" step=".01" id="windowPos">';
    if (phase === 5)
      contents = '<div class="furn">' + thumbs.map((thumb, i) => '<button type="button" data-item="' + i + '"><img alt="" src="' + thumb + '">' + ts(`furniture.${i}`) + "<span></span></button>").join("") + "</div>";
    if (phase === 6) contents = bill();
    tools.innerHTML = contents + '<div id="studioReadout" aria-live="' + (phase === 3 ? "polite" : "off") + '"></div>';
    refreshPanel();
  }

  // ---- steps ----
  function stopAnim() {
    cancelAnimationFrame(anim);
    anim = 0;
  }
  function finish(n: number) {
    stopAnim();
    manual = true;
    hoverHint = -1;
    focusFloor = n === 6;
    if (n === 6) oak = !oak;
    else pattern = n;
    refreshPanel();
    draw();
    if (!motion.matches) canvas.animate([{ opacity: 0.68 }, { opacity: 1 }], { duration: 260 });
  }
  function setWindow(v: number, side = 0) {
    stopAnim();
    winSide = side;
    winSet = true;
    const length = side ? D : W;
    win = clamp(Math.abs(v - length / 2) < 0.085 ? length / 2 : v, side ? 2.24 : 0.73, length - 0.73);
    if (!placed) arrange();
    refreshPanel();
    draw();
  }
  function changeScale(key: number, v: number) {
    stopAnim();
    progress = 1;
    scaled = true;
    if (key === 0) H = +clamp(v, 2.4, 3.5).toFixed(2);
    if (key === 1) {
      W = +clamp(v, 4.45, 5.8).toFixed(2);
      if (!winSet) win = W / 2;
      else if (!winSide) win = Math.min(win, W - 0.73);
      arrange();
      placed = false;
    }
    refreshPanel();
    draw();
  }
  function runFrame(time: number) {
    const t = Math.max(0, time - started);
    const bounds = root.getBoundingClientRect();
    if (bounds.bottom <= 0 || bounds.top > innerHeight || (phase === 0 && bounds.top > innerHeight * 0.72)) {
      stopAnim();
      return;
    }
    progress = clamp(t / DURATION[phase]);
    if (phase === 3 && !manual) {
      // the hand taps the six wallpapers in turn, then settles on Romb with the oak floor
      const i = Math.floor(t / 1200);
      const target = i < 6 ? (t % 1200 > 410 ? i : Math.max(0, i - 1)) : 1;
      if (hoverHint === (i < 6 ? i : -1) && pattern === target && progress < 1) {
        anim = requestAnimationFrame(runFrame);
        return;
      }
      hoverHint = i < 6 ? i : -1;
      if (i < 6) {
        pattern = t % 1200 > 410 ? i : Math.max(0, i - 1);
        oak = false;
      }
      if (i === 6 || progress === 1) {
        pattern = 1;
        oak = true;
        focusFloor = false;
        hoverHint = -1;
      }
    }
    if (phase === 4 && !winSet) {
      winSide = 0;
      win = W * 0.5 - 0.78 * Math.sin(progress * Math.PI * 2) * (1 - progress);
      arrange();
    }
    if (phase === 5 && !placed) count = Math.ceil(progress * 6);
    refreshPanel();
    draw();
    if (progress < 1) anim = requestAnimationFrame(runFrame);
    else anim = 0;
  }
  function show(p: number, force = false) {
    if (phase === p && !force) return;
    stopAnim();
    phase = p;
    tracking = null;
    if (p === 5 && !placed) {
      if (!winSet) win = W / 2;
      arrange();
    }
    if (p === 6) {
      count = 6;
      activeItem = -1;
      if (!placed) arrange();
    }
    if (p !== 5) activeItem = -1;
    if (p !== 3) hoverHint = -1;
    if (p !== 4 && !winSet) win = W / 2;
    const animate = !motion.matches && p !== 6 && !(p === 3 && manual) && !(p === 5 && placed) && !(p === 4 && winSet) && !(p === 2 && scaled);
    progress = animate ? 0 : 1;
    if (p === 5) count = animate ? 0 : 6;
    if (p === 3 && !manual) {
      pattern = animate ? 0 : 1;
      oak = false;
      focusFloor = false;
    }
    buildPanel();
    draw();
    if (animate) {
      started = performance.now();
      anim = requestAnimationFrame(runFrame);
    }
  }

  // ---- scroll ----
  const header = $("header");
  function layout() {
    const rect = root.getBoundingClientRect();
    const bar = header.offsetHeight;
    const top = Math.min(bar, innerHeight - pin.offsetHeight);
    pin.style.top = top + "px";
    const amount = rect.height - pin.offsetHeight;
    return { start: scrollY + rect.top - top, amount, p: clamp((top - rect.top) / amount) };
  }
  function stepAt(p: number) {
    const end = STOPS.findIndex((x) => x > p);
    return end < 0 ? 6 : end - 1;
  }

  // Keep native scrolling, but cap a continuous wheel burst or touch fling at the
  // middle of the neighbouring step. Entering from outside stops at the first/last.
  let origin: number | null = null;
  let lastWheel = 0;
  let lastDelta = 0;
  let capped = false;
  let direction = 0;
  function release() {
    origin = null;
    direction = 0;
    capped = false;
  }
  function wheel(e: WheelEvent) {
    if (e.defaultPrevented || e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const sign = Math.sign(e.deltaY);
    // A heavy canvas frame can delay the decaying tail of a fling. Only extend
    // the gap after hitting a stop, never for a fresh or reversed wheel stroke.
    const delta = Math.abs(e.deltaY);
    const tail = capped && delta < lastDelta;
    if (direction !== sign || e.timeStamp - lastWheel > (tail ? 900 : 180)) {
      origin = scrollY;
      capped = false;
    }
    lastDelta = delta;
    direction = sign;
    lastWheel = e.timeStamp;
    if (!e.cancelable) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    const { start, amount } = layout();
    if (limitFling(start, amount, scrollY + e.deltaY * unit)) {
      capped = true;
      e.preventDefault();
    }
  }
  function touch(e: TouchEvent) {
    release();
    if (e.touches.length === 1) origin = scrollY;
  }
  function limitFling(start: number, amount: number, y = scrollY) {
    if (origin === null || amount <= 0) return false;
    const from = (origin - start) / amount;
    const first = from < 0 ? -1 : from > 1 ? 7 : stepAt(from);
    const sign = Math.sign(y - origin);
    const target = first + sign;
    if (!sign || target < 0 || target > 6) return false;
    const at = Math.round(start + amount * (STOPS[target] + STOPS[target + 1]) / 2);
    if ((y - at) * sign <= 0) return false;
    window.scrollTo({ top: at, behavior: "instant" });
    return true;
  }
  function jump(p: number) {
    release();
    const { start, amount } = layout();
    const at = start + amount * (STOPS[p] + (p === 3 ? 0.08 : 0.037));
    window.scrollTo({ top: at, behavior: "instant" as ScrollBehavior });
    show(p, true);
  }
  function follow() {
    updating = 0;
    const pos = layout();
    const next = stepAt(limitFling(pos.start, pos.amount) ? layout().p : pos.p);
    const bounds = root.getBoundingClientRect();
    if (bounds.bottom <= 0 || bounds.top >= innerHeight) {
      stopAnim();
      return;
    }
    if (next !== phase) show(next);
    else if (anim === 0 && phase === 0 && progress < 1 && bounds.top < innerHeight * 0.72) show(0, true);
  }
  function check() {
    if (!updating) updating = requestAnimationFrame(follow);
  }
  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(check, 80);
  };
  page.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("touchstart", touch, { passive: true });
  window.addEventListener("pointerdown", release, true);
  window.addEventListener("keydown", release, true);
  window.addEventListener("click", release, true);
  window.addEventListener("scroll", check, { passive: true });
  window.addEventListener("resize", onResize);

  $("#backStage").onclick = () => jump(Math.max(0, phase - 1));
  $("#goStage").onclick = () => jump((phase + 1) % 7);
  $(".again").onclick = () => {
    if (phase === 3) {
      manual = false;
      oak = false;
      focusFloor = false;
    }
    if (phase === 4) {
      winSet = false;
      winSide = 0;
      win = W / 2;
    }
    if (phase === 5) {
      placed = false;
      arrange();
    }
    if (phase === 2) scaled = false;
    if (phase === 6) {
      jump(0);
      return;
    }
    show(phase, true);
  };
  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    if (b.hasAttribute("data-jump")) {
      const i = +(b.dataset.jump ?? 0);
      jump(i);
      (nav.children[i] as HTMLElement | undefined)?.focus({ preventScroll: true });
    }
    if (b.hasAttribute("data-finish")) finish(+(b.dataset.finish ?? 0));
    if (b.classList.contains("downloadStory")) exportBill();
    if (b.hasAttribute("data-item")) {
      stopAnim();
      placed = true;
      activeItem = +(b.dataset.item ?? 0);
      count = Math.max(activeItem + 1, count);
      refreshPanel();
      draw();
    }
  });
  tools.oninput = (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === "riseH") changeScale(0, +t.value);
    if (t.id === "riseW") changeScale(1, +t.value);
    if (t.id === "windowPos") setWindow(+t.value, winSide);
  };

  // ---- dragging on the canvas ----
  function local(e: PointerEvent): P {
    const r = canvas.getBoundingClientRect();
    const s = Math.min(r.width / 760, r.height / 610);
    return [380 + (e.clientX - r.left - r.width / 2) / s, 305 + (e.clientY - r.top - r.height / 2) / s];
  }
  function hit(e: PointerEvent): Hit | null {
    const [x, y] = local(e);
    if (phase === 2 && progress > 0.8) {
      const idx = handles.findIndex(([u, v]) => Math.hypot(u - x, v - y) < 42);
      if (idx >= 0) return { idx, x, y, H, W };
    }
    if (phase === 4) {
      const side = x < X ? 1 : 0;
      const u = (x - X) / (side ? B : A);
      const v = (Y + u * (side ? E : C) - y) / Z;
      if (u < 0 || u > (side ? D : W) || v < 0 || v > H) return null;
      return { side };
    }
    if (phase === 5) {
      const touching = objs
        .map(([u, v, w, d], i): Hit | null => {
          if (i >= count) return null;
          const [a, b] = inverse(x, y, PICK_HEIGHT[i]);
          for (let step = 0; step <= 10; step++) {
            const [m, n] = inverse(x, y, (PICK_HEIGHT[i] * step) / 10);
            if (m >= u - 0.1 && m <= u + w + 0.1 && n >= v - 0.1 && n <= v + d + 0.1) return { i, u, v, a, b, high: i === 0 ? -1 : u + v };
          }
          return null;
        })
        .filter((h): h is Hit => h !== null)
        .sort((a, b) => b.high - a.high);
      if (touching.length) return touching[0];
      if (activeItem >= 0) {
        const [u, v, w, d] = objs[activeItem];
        return { i: activeItem, u, v, a: u + w / 2, b: v + d / 2 };
      }
    }
    return null;
  }
  function slide(e: PointerEvent) {
    if (!tracking) return;
    const [x, y] = local(e);
    if (phase === 2) {
      const a = tracking;
      if (a.idx === 0) changeScale(0, a.H + ((a.y - y) / Z) * 1.8);
      else changeScale(1, a.W + ((x - a.x) / A) * 2);
    }
    if (phase === 4) {
      const side = x < X ? 1 : 0;
      setWindow((x - X) / (side ? B : A), side);
    }
    if (phase === 5) {
      const { i, u, v, a, b } = tracking;
      const [m, n] = inverse(x, y, PICK_HEIGHT[i]);
      const obj = objs[i];
      const w = obj[2];
      const d = obj[3];
      let nx = clamp(u + m - a, 0, W - w);
      let ny = clamp(v + n - b, 0, D - d);
      if (nx < 0.1) nx = 0;
      if (ny < 0.1) ny = 0;
      if (W - w - nx < 0.1) nx = W - w;
      if (nx + w > W - notch && ny + d > D - depth) {
        if (nx + w - (W - notch) < ny + d - (D - depth) || d > D - depth) nx = W - notch - w;
        else ny = D - depth - d;
      }
      // the bed snaps under the window
      if (i === 1 && !winSide && Math.abs(nx + w / 2 - win) < 0.24 && ny < 0.5) nx = clamp(win - w / 2, 0, W - w);
      if (i === 1 && winSide && Math.abs(ny + d / 2 - win) < 0.25 && nx < 0.55) ny = clamp(win - d / 2, 0, D - d);
      obj[0] = nx;
      obj[1] = ny;
      draw();
      refreshPanel();
    }
  }
  canvas.onpointerdown = (e) => {
    tracking = hit(e);
    if (!tracking) return;
    canvas.setPointerCapture(e.pointerId);
    if (phase === 5) {
      stopAnim();
      placed = true;
      count = 6;
      activeItem = tracking.i;
    }
    slide(e);
  };
  canvas.onpointermove = (e) => {
    if (tracking) slide(e);
    else if (e.pointerType === "mouse") canvas.style.cursor = hit(e) ? "grab" : "default";
  };
  canvas.onlostpointercapture = () => {
    tracking = null;
  };

  // ---- #story / #oboy open the wallpaper step ----
  function anchor() {
    release();
    if (location.hash === "#oboy" || location.hash === "#story") jump(3);
    else check();
  }
  window.addEventListener("hashchange", anchor);
  show(0);
  anchor();

  return {
    setLanguage() {
      if (phase >= 0) {
        buildPanel();
        draw();
        check();
      }
    },
    jumpToDemo: () => jump(3),
    dispose() {
      stopAnim();
      cancelAnimationFrame(updating);
      clearTimeout(resizeTimer);
      page.removeEventListener("wheel", wheel);
      window.removeEventListener("touchstart", touch);
      window.removeEventListener("pointerdown", release, true);
      window.removeEventListener("keydown", release, true);
      window.removeEventListener("click", release, true);
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("hashchange", anchor);
    },
  };
}
