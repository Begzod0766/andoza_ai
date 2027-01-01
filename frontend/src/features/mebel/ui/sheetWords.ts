/** What is written on a sheet's drawing on paper, where its type keeps its size however small the drawing is: how it goes into a part, and where the cuts' numbers stand clear of it. */

/** The most a drawing has of a printed page, mm. */
export const FULL = { width: 264, height: 150 };
/**
 * The type of an id and of a cut's number, and the radius of the circle round it: in mm of the
 * sheet, as on a drawing that has the page to itself, and the most of that, mm on paper, that a smaller
 * drawing keeps.
 */
export const PRINT = { id: [34, 2.46], cut: [32, 2.3], circle: [30, 2.17] } as const;
/** A size's and an offcut's type, of an id's. */
export const SIZE = 0.85;
export const LEFTOVER = 0.8;
/** How wide a letter is taken to be, of its type size. */
const LETTER = { bold: 0.66, plain: 0.6 };

export interface Words {
  /** id over size, both in a line, or the id alone: its size is in the table beside the drawing */
  way: "two" | "one" | "id"
  /** read up the part: it is too narrow to write across */
  turned: boolean
  long: number
  high: number
}

/** How a part's id and size go into it, type of size `font`: the fullest way there is room for. */
export function fitWords(part: { length: number; width: number }, font: number, id: string, size: string): Words {
  const wide = { id: id.length * LETTER.bold * font, size: size.length * LETTER.plain * SIZE * font };
  const ways = [
    { way: "two", long: Math.max(wide.id, wide.size), high: 2.1 * font },
    { way: "one", long: wide.id + 0.5 * font + wide.size, high: 1.1 * font },
    { way: "id", long: wide.id, high: 1.1 * font },
  ] as const;
  for (const w of ways) {
    if (w.long <= part.length && w.high <= part.width) return { ...w, turned: false };
    if (w.long <= part.width && w.high <= part.length) return { ...w, turned: true };
  }
  return { ...ways[2], turned: part.width > part.length };
}

/** An offcut's one line of type: up it where it is too narrow for it. */
export const turnedLine = (o: { length: number; width: number }, font: number, text: string) =>
  text.length * LETTER.plain * font > o.length && o.width > o.length;

/** A rectangle by its middle and half its sides. */
export interface Spot { x: number; y: number; dx: number; dy: number }
const shared = (a: Spot, b: Spot) =>
  Math.max(0, Math.min(a.x + a.dx, b.x + b.dx) - Math.max(a.x - a.dx, b.x - b.dx))
  * Math.max(0, Math.min(a.y + a.dy, b.y + b.dy) - Math.max(a.y - a.dy, b.y - b.dy));

/** What it costs to cover another number, of what it costs to cover words, and how wide another cut's line counts, of `r`. */
const COST = { number: 0.3, line: 0.05 };

/**
 * Where on its line each cut's number stands, a circle of radius `r`: in the middle, or as near to
 * it as it covers no words, no other number and no other cut's line; where there is no such place,
 * where it covers least. Gone through twice: the first time the numbers still to come are not there.
 */
export function cutMarks(lines: { x1: number; y1: number; x2: number; y2: number }[], words: Spot[], r: number): [number, number][] {
  const STEPS = 8;
  const along = ({ x1, y1, x2, y2 }: (typeof lines)[number], past: number): Spot =>
    ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, dx: Math.abs(x2 - x1) / 2 + past, dy: Math.abs(y2 - y1) / 2 + past });
  const thin = lines.map((l) => along(l, (COST.line * r) / 2));
  const marks: Spot[] = [];
  for (const _ of [1, 2]) {
    lines.forEach((own, me) => {
      const line = along(own, r);
      const near = (spots: Spot[]) => spots.filter((s, i) => (spots === words || i !== me) && shared(line, s) > 0);
      const [texts, numbers, cuts] = [near(words), near(marks), near(thin)];
      const covered = (spot: Spot, by: Spot[]) => by.reduce((sum, s) => sum + shared(spot, s), 0);
      const long = Math.hypot(own.x2 - own.x1, own.y2 - own.y1);
      const step = Math.max(0, long / 2 - r) / STEPS / (long || 1);
      let least = Infinity;
      for (let i = 0; i <= 2 * STEPS && least > 0; i++) {
        const off = Math.ceil(i / 2) * step * (i % 2 ? 1 : -1);
        const spot = { x: line.x + (own.x2 - own.x1) * off, y: line.y + (own.y2 - own.y1) * off, dx: r, dy: r };
        const cost = covered(spot, texts) + COST.number * covered(spot, numbers) + covered(spot, cuts);
        if (cost < least) [marks[me], least] = [spot, cost];
      }
    });
  }
  return marks.map((m) => [m.x, m.y]);
}
