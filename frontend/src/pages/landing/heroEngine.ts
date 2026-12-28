/**
 * The landing's first screen and the sections under it (prototype app.js): the rendered room that turns
 * and takes a wall colour and a floor, the estimate sheet, the before/after slider and the three-step film.
 *
 * React renders the markup and its fixed text; this code owns what changes while the page is open (the
 * room canvas, the swatches, the sums, the sheet's options, the film's frames and caption). It starts on
 * the page's root and returns `dispose`, which stops every frame, timer and listener it started.
 */
import { fmtSum, HERO_FLOORS, HERO_WALLS, heroEstimate } from "./pricing";
import { LANDING_ASSETS, type LandingContext } from "./landingContext";

export type HeroEngine = { setLanguage(): void; dispose(): void };

export function startHero({ root, tr, motion }: LandingContext): HeroEngine {
  const $ = <T extends Element = HTMLElement>(s: string) => root.querySelector(s) as T;
  const all = <T extends Element = HTMLElement>(s: string) => [...root.querySelectorAll<T>(s)] as T[];
  const money = (n: number) => fmtSum(n) + " " + tr("sum");

  let wall = 0;
  let floor = 0;
  let custom = false;
  let focusTab: "wall" | "floor" = "wall";
  let alive = true;
  const frames = new Set<number>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const raf = (fn: FrameRequestCallback) => {
    const id = requestAnimationFrame((t) => {
      frames.delete(id);
      if (alive) fn(t);
    });
    frames.add(id);
  };
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (alive) fn();
    }, ms);
    timers.add(id);
  };

  const studio = $("#studio");
  const view = $<HTMLDialogElement>("#view");
  const sheet = $<HTMLDialogElement>("#sheet");
  const room = $<HTMLCanvasElement>("#room");
  const ctx = room.getContext("2d", { willReadFrequently: true });

  const cache = new Map<string, Promise<HTMLImageElement>>();
  function image(name: string): Promise<HTMLImageElement> {
    let p = cache.get(name);
    if (!p) {
      p = new Promise((yes, no) => {
        const im = new Image();
        im.onload = () => yes(im);
        im.onerror = () => {
          cache.delete(name);
          no(name);
        };
        im.src = LANDING_ASSETS + name + ".webp";
      });
      cache.set(name, p);
    }
    return p;
  }

  // ---- the turning room ----
  const mask = document.createElement("canvas");
  const mx = mask.getContext("2d", { willReadFrequently: true });
  let pos = 20;
  let paint = 0;
  let spin = 0;
  let drag: [number, number] | null = null;
  let queued = false;

  /** Recolours the walls (red in the mask) and the floor (green), keeping the render's light and shade. */
  function tint(a: Uint8ClampedArray, b: Uint8ClampedArray) {
    const w = [[0, 0, 0], [0.88, 1.06, 0.91], [1.34, 0.82, 0.65], [1.38, 1.23, 1.03]][wall];
    const f = [[1, 1, 1], [0.62, 0.52, 0.43], [1.02, 1.09, 1.22]][floor];
    for (let i = 0; i < a.length; i += 4) {
      const m = b[i] > b[i + 1] ? b[i] / 255 : 0;
      const k = b[i + 1] > b[i] ? Math.min(1, b[i + 1] / 192) : 0;
      if (wall && m) {
        const l = a[i] * 0.23 + a[i + 1] * 0.56 + a[i + 2] * 0.21;
        for (let j = 0; j < 3; j++) a[i + j] += (l * w[j] - a[i + j]) * m;
      } else if (floor && k) {
        for (let j = 0; j < 3; j++) a[i + j] *= 1 + k * (f[j] - 1);
      }
    }
  }

  async function display(): Promise<void> {
    const serial = ++paint;
    const src = pos === 20 ? "main" : "r" + pos;
    room.setAttribute("aria-valuenow", String(9 + pos * 1.5));
    try {
      const [im, layer] = await Promise.all([image(src), wall || floor ? image("m" + src) : null]);
      if (serial !== paint || !alive || !ctx) return;
      studio.classList.toggle("moving", pos !== 20);
      if (room.width !== im.width) {
        room.width = im.width;
        room.height = im.height;
      }
      ctx.clearRect(0, 0, room.width, room.height);
      ctx.drawImage(im, 0, 0);
      if (layer && mx) {
        if (mask.width !== im.width) {
          mask.width = im.width;
          mask.height = im.height;
        }
        mx.drawImage(layer, 0, 0);
        const pic = ctx.getImageData(0, 0, im.width, im.height);
        tint(pic.data, mx.getImageData(0, 0, im.width, im.height).data);
        ctx.putImageData(pic, 0, 0);
      }
    } catch {
      if (serial === paint && pos !== 20) {
        pos = 20;
        void display();
      }
    }
  }

  function move(n: number) {
    n = Math.min(40, Math.max(0, Math.round(n)));
    if (n === pos) return;
    pos = n;
    if (!queued) {
      queued = true;
      raf(() => {
        queued = false;
        void display();
      });
    }
  }

  /** The desktop intro only uses the central half of the rotation. */
  async function warm() {
    for (let i = 1; i <= 10 && alive && !spin && !document.hidden && scrollY < 100; i++) {
      await Promise.allSettled(["r" + (20 + i), "r" + (20 - i)].map(image));
    }
  }

  function rotate(auto = false) {
    const stop = ++spin;
    const from = pos;
    if (motion.matches) {
      if (!auto) move(pos === 20 ? 4 : pos === 4 ? 36 : 20);
      return;
    }
    const start = performance.now();
    const time = auto ? 3400 : 4200;
    function turn(t: number) {
      if (stop !== spin) return;
      const v = Math.min(1, (t - start) / time);
      move(20 + (from - 20) * (1 - v) ** 3 + (auto ? 10 : 20) * Math.sin(v * 2 * Math.PI) * Math.min(1, v * 9, (1 - v) * 9));
      if (v < 1) raf(turn);
    }
    raf(turn);
  }

  room.onpointerdown = (e) => {
    spin++;
    drag = [e.clientX, pos];
    room.setPointerCapture(e.pointerId);
  };
  room.onpointermove = (e) => {
    if (drag) move(drag[1] + ((e.clientX - drag[0]) * 64) / room.clientWidth);
  };
  room.onlostpointercapture = () => {
    drag = null;
  };
  room.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      spin++;
      move(e.key === "Home" ? 0 : e.key === "End" ? 40 : pos + (e.key === "ArrowRight" ? 2 : -2));
    }
  };
  $("#rotate").onclick = () => rotate();

  // ---- enlarge: the product card moves into the dialog and back ----
  const grid = $(".grid");
  $("#expand").onclick = () => {
    $("#viewBody").append(studio);
    view.showModal();
    room.focus({ preventScroll: true });
  };
  view.onclose = () => {
    grid.append(studio);
    $("#expand").focus({ preventScroll: true });
  };
  all<HTMLDialogElement>("dialog").forEach((d) => {
    (d.querySelector(".close") as HTMLElement).onclick = () => d.close();
    d.onclick = (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    };
  });

  // ---- the estimate sheet ----
  const form = $<HTMLFormElement>("#estimateForm");
  function values() {
    const [l, w, h] = custom ? all<HTMLInputElement>(".inputs input").map((e) => +e.value) : [undefined, undefined, undefined];
    const est = heroEstimate(wall, floor, l, w, h);
    const dims = custom ? { l: l as number, w: w as number, h: h as number } : { l: 4.2, w: 3.4, h: 2.8 };
    return { ...dims, ...est };
  }
  function cost() {
    const target = $("#totals");
    if (custom && !form.checkValidity()) {
      target.textContent = tr("wrong");
      return;
    }
    const { l, w, rolls, floorSqm, wallCost, floorCost, total } = values();
    const rows: [string, string][] = [
      [tr("area"), +(l * w).toFixed(4) + " m²"],
      [tr("wall") + " · " + rolls + " " + tr("roll"), money(wallCost)],
      [tr("floor") + " · " + floorSqm + " m²", money(floorCost)],
      [tr("total"), money(total)],
    ];
    target.replaceChildren(el("small", tr("note")), ...rows.map(([a, b]) => row(a, b)));
  }
  function swatches() {
    const box = $("#swatches");
    box.replaceChildren(
      ...HERO_WALLS.map(({ key, color }, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.style.setProperty("--c", color);
        b.title = tr(key);
        b.setAttribute("aria-label", tr(key));
        b.setAttribute("aria-pressed", String(wall === i));
        b.onclick = () => {
          wall = i;
          materials();
          (box.children[i] as HTMLElement).focus({ preventScroll: true });
        };
        return b;
      }),
    );
    $(".sum").textContent = money(heroEstimate(wall, floor).total);
  }
  function options() {
    const choices = $("#choices");
    const order: ("wall" | "floor")[] = focusTab === "floor" ? ["floor", "wall"] : ["wall", "floor"];
    choices.replaceChildren(
      ...order.flatMap((k) => {
        const list = k === "floor" ? HERO_FLOORS : HERO_WALLS;
        const sel = k === "floor" ? floor : wall;
        const head = el("div", tr(k), "choicesLine");
        head.append(el("span", money(list[sel].price) + " / " + (k === "floor" ? "m²" : tr("roll"))));
        const set = el("div", "", "optset");
        list.forEach(({ key, color }, i) => {
          const b = el("button", "", "option" + (i === sel ? " active" : "")) as HTMLButtonElement;
          b.type = "button";
          b.dataset.key = k;
          b.dataset.idx = String(i);
          b.setAttribute("aria-pressed", String(i === sel));
          const sample = el("span", "", "sample");
          sample.style.setProperty("--c", color);
          b.append(sample, tr(key));
          b.onclick = () => {
            if (k === "floor") floor = i;
            else wall = i;
            materials();
            (root.querySelector(`.option[data-key="${k}"][data-idx="${i}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
          };
          set.append(b);
        });
        return [head, set];
      }),
    );
    cost();
  }
  function materials() {
    spin++;
    swatches();
    if (sheet.open) options();
    if (!motion.matches) room.animate([{ opacity: 0.77 }, { opacity: 1 }], { duration: 330 });
    void display();
  }
  function estimate(own: boolean, tab: "wall" | "floor" = "wall") {
    custom = own;
    focusTab = tab;
    const dims = $<HTMLFieldSetElement>("#dimensions");
    dims.hidden = !own;
    dims.disabled = !own;
    $("#sheetTitle").textContent = tr(own ? "own" : "sample");
    options();
    sheet.showModal();
    sheet.scrollTop = 0;
  }
  all("[data-open]").forEach((b) => (b.onclick = () => estimate(false, b.dataset.open === "floor" ? "floor" : "wall")));
  all("[data-sheet]").forEach((b) => (b.onclick = () => estimate(true)));
  form.oninput = cost;
  form.onsubmit = (e) => {
    e.preventDefault();
    const { l, w, h, rolls, floorSqm, wallCost, floorCost, total } = values();
    const text = [
      "andoza.ai   /   " + tr(custom ? "own" : "sample"),
      tr("note"),
      l + " × " + w + " × " + h + " m",
      "",
      tr("wall") + " · " + tr(HERO_WALLS[wall].key) + "   " + rolls + " × " + fmtSum(HERO_WALLS[wall].price) + " = " + money(wallCost),
      tr("floor") + " · " + tr(HERO_FLOORS[floor].key) + "   " + floorSqm + " m² × " + fmtSum(HERO_FLOORS[floor].price) + " = " + money(floorCost),
      tr("total") + "   " + money(total),
      "",
      tr("formulaP"),
    ].join("\r\n");
    download("andoza-smeta.txt", text);
  };

  // ---- before / after ----
  const comparison = $(".comparison");
  const splitInput = $<HTMLInputElement>("#split");
  function split(v: number) {
    comparison.style.setProperty("--cut", v + "%");
    splitInput.value = String(v);
    $(".beforeText").hidden = v < 22;
    $(".afterText").hidden = v > 78;
    all("[data-split]").forEach((b) => b.classList.toggle("sel", +(b.dataset.split ?? 0) === (v == 0 ? 0 : v == 100 ? 100 : 38)));
  }
  splitInput.oninput = () => split(+splitInput.value);
  all("[data-split]").forEach((b) => (b.onclick = () => split(+(b.dataset.split ?? 38))));

  // ---- the three-step film ----
  let playNo = 0;
  let frame = 0;
  let seen = false;
  const movieImg = $<HTMLImageElement>("#movie");
  function caption() {
    const final = heroEstimate(0, 0).total; // Moviy + Eman, the film's last frame
    $("#caption").textContent = frame < 12 ? "4,20 × 3,40 m" : frame < 42 ? tr("design") : tr("ocean") + " · " + tr("oak") + " · " + money(final);
    all("[data-step]").forEach((b, i) => b.classList.toggle("on", i === (frame < 12 ? 0 : frame < 42 ? 1 : 2)));
  }
  async function movie(to = 42, replay = false) {
    seen = true;
    const id = ++playNo;
    if (replay) frame = 0;
    const dir = Math.sign(to - frame);
    const step = motion.matches ? 0 : dir;
    if (!step) frame = to;
    while (id === playNo && alive) {
      const f = frame;
      let im: HTMLImageElement;
      try {
        im = await image("a" + f);
      } catch {
        break;
      }
      if (id !== playNo || !alive) return;
      movieImg.src = im.src;
      caption();
      if (f === to || !step) break;
      for (let j = 1; j < 6 && j <= Math.abs(f - to); j++) image("a" + (f + step * j)).catch(() => {});
      await new Promise<void>((r) => later(r, f === 0 ? 380 : 72));
      if (id === playNo) frame += step;
    }
  }
  const watch = new IntersectionObserver(
    (entries) => {
      if (!seen && entries[0].isIntersecting) void movie(42, true);
    },
    { threshold: 0.34 },
  );
  watch.observe($(".movie"));
  all("[data-step]").forEach((b, i) => (b.onclick = () => void movie([0, 31, 42][i])));
  $("#replay").onclick = () => void movie(42, true);

  // ---- start ----
  caption();
  swatches();
  const saveData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
  void display().then(async () => {
    // On phones load just the front view. Dragging, keys and rotate still fetch
    // the frames they actually use through display().
    if (!alive || motion.matches || saveData() || window.matchMedia("(pointer: coarse), (max-width: 800px)").matches) return;
    await warm();
    if (alive && !spin && !motion.matches && !document.hidden && scrollY < 100 && !saveData()) rotate(true);
  });

  return {
    setLanguage() {
      caption();
      swatches();
      if (sheet.open) {
        $("#sheetTitle").textContent = tr(custom ? "own" : "sample");
        options();
      }
    },
    dispose() {
      alive = false;
      spin++;
      playNo++;
      paint++;
      frames.forEach(cancelAnimationFrame);
      timers.forEach(clearTimeout);
      watch.disconnect();
      if (view.open) view.close();
      if (sheet.open) sheet.close();
    },
  };
}

function el(tag: string, text: string, cls = ""): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function row(label: string, value: string): HTMLElement {
  const d = el("div", "", "tot");
  d.append(el("span", label), el("strong", value));
  return d;
}

/** Saves a UTF-8 text file (with a BOM, so Windows Notepad reads the Cyrillic right). */
export function download(name: string, text: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
