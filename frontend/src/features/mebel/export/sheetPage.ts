import { FULL } from "@/features/mebel/ui/sheetWords";

/**
 * How a sheet's drawing, its parts and its cuts share a printed page: A4 landscape inside its
 * margins and the printout's own, mm. Worked out from what each needs, not left to the browser: it would cut a table that
 * runs past the page where it happens to end.
 */
const PAGE = { width: FULL.width, height: 188 };
/** A line of the page's title, of the note under it, of a cut; a row of parts with its frame; a gap between blocks. */
const TITLE = { line: 7.5, chars: 95 };
const NOTE = { line: 5.3, chars: 120, frame: 5.5 };
const CUT = { line: 3.8, heading: 5.5, perChar: 1.65, gap: 6 };
const ROW = 5.7;
const GAP = 4;
/** One table of parts beside the drawing, and the most rows it has under its heading. */
export const PARTS_WIDTH = 54;
/** The drawing: as tall as ever where there is room, and no smaller than can be read at the saw. */
const DRAWING = { most: FULL.height, least: 95 };

export interface SheetPage {
  /** the drawing's height */
  drawing: number
  /** the parts beside the drawing, a table each; empty where they are too many and get pages of their own */
  beside: number[]
  /** the same for the pages after it: tables by page */
  after: number[][]
  /** the cuts: under the drawing, or so many on each page of their own */
  cuts: { columns: number; pages: number[] }
}

/** `aspect`: the sheet's length over its width. `cutChars`: the longest cut line. */
export function sheetPage(s: {
  parts: number; cuts: number; cutChars: number; aspect: number; title: number; note: number
}): SheetPage {
  const room = PAGE.height - Math.ceil(s.title / TITLE.chars) * TITLE.line - GAP
    - (s.note > 0 ? Math.ceil(s.note / NOTE.chars) * NOTE.line + NOTE.frame + GAP : 0);
  const rows = Math.floor(room / ROW) - 1;
  const fill = (n: number, per: number) => Array.from({ length: Math.ceil(n / per) }, (_, i) => Math.min(per, n - i * per));
  const tables = fill(s.parts, rows);
  const beside = tables.length <= 2 ? tables : [];
  const width = PAGE.width - beside.length * (PARTS_WIDTH + GAP);

  const columns = (w: number) => Math.max(1, Math.floor((w + CUT.gap) / (s.cutChars * CUT.perChar + CUT.gap)));
  const cutsHeight = s.cuts === 0 ? 0 : GAP + CUT.heading + Math.ceil(s.cuts / columns(width)) * CUT.line;
  const tallest = Math.min(DRAWING.most, width / s.aspect);
  const samePage = room - cutsHeight >= Math.min(DRAWING.least, tallest);

  // pages of parts alone: as many tables as fit side by side
  const perPage = Math.floor((PAGE.width + GAP) / (PARTS_WIDTH + GAP));
  const own = beside.length > 0 ? [] : tables;
  const after = Array.from({ length: Math.ceil(own.length / perPage) }, (_, i) => own.slice(i * perPage, (i + 1) * perPage));
  // and pages of cuts: full columns under the heading
  const listed = columns(PAGE.width);
  const lines = Math.floor((room - CUT.heading) / CUT.line);
  return {
    drawing: Math.floor(Math.min(tallest, samePage ? room - cutsHeight : room)),
    beside, after,
    cuts: samePage ? { columns: columns(width), pages: [] } : { columns: listed, pages: fill(s.cuts, lines * listed) },
  };
}
