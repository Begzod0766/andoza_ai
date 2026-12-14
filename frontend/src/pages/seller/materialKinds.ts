import type { TFunction } from "i18next";
import type { TKey } from "@/i18n";
import type { SellerMaterial, SellerMaterialCategory, SellerMaterialFields } from "@/lib/api";

/**
 * What a shop can add as a surface product, and which fields each kind asks (2026-12-14).
 *
 * A kind is a list of fields; the form (SellerMaterialFormDialog) draws each field from its
 * type and merges what each one reads into the request. A new kind (bo'yoq, shift, plintus…)
 * is a new entry here plus, only if it needs one, a new field type in the form. The fields and
 * bounds follow the mobile app's add_finish_screen.dart and the server (/seller/materials).
 *
 * Every choice starts unpicked: nothing is filled in for the seller (as the oboy roll width).
 */

/** A field's values live in one flat string map, keyed by the field's own keys. */
export type FieldValues = Record<string, string>;

/** What a field can read besides the values: the photo's width / height, once known. */
export interface FieldContext {
  /** True when editing an existing row: an untouched optional group keeps the saved value. */
  editing: boolean;
  /** The photo's width / height (the new file, or the saved one), null until it loads. */
  aspect: number | null;
}

/** One option of a chip choice. `labelKey` is an i18n key; `vars` its interpolation. */
export interface ChipOption {
  value: string;
  labelKey: TKey;
  vars?: Record<string, string | number>;
}

/** A free number the seller types when they pick «Boshqa». */
export interface OtherInput {
  key: string;
  labelKey: TKey;
  min: number;
  max: number;
}

/** The value a chip choice holds when its «Boshqa» chip is on. */
export const OTHER = "other";

export type FieldSpec =
  /** One of a few chips; with `other`, a «Boshqa» chip that opens number inputs. */
  | {
      type: "chips";
      key: string;
      labelKey: TKey;
      hintKey?: TKey;
      options: ChipOption[];
      other?: OtherInput[];
      /** Turns the picked chip (and the «Boshqa» inputs) into the server's fields. */
      read: (v: FieldValues) => SellerMaterialFields | null;
      /** The values that show a saved row. */
      initial: (m: SellerMaterial) => FieldValues;
    }
  /** A typed number, optional or not. */
  | {
      type: "number";
      key: keyof SellerMaterialFields;
      labelKey: TKey;
      hintKey?: TKey;
      min: number;
      max: number;
      optional: boolean;
      placeholder?: string;
      initial: (m: SellerMaterial) => FieldValues;
    }
  /** A board's plank width and how many planks lie side by side in the photo: with the
   *  photo's shape this gives the real floor area it shows (face_w_mm / face_h_mm). */
  | {
      type: "plankFace";
      key: string;
      labelKey: TKey;
      hintKey?: TKey;
      widthPresetsMm: number[];
    };

export interface MaterialKind {
  category: SellerMaterialCategory;
  /** i18n keys under seller.materials. */
  titleKey: TKey;
  addKey: TKey;
  hintKey: TKey;
  fields: FieldSpec[];
}

// ---------- shared fields ----------

const MIN_CM = 5;
const MAX_CM = 200;

/** Common tile sizes, mm, short side first (the server stores them so). */
const TILE_SIZES_MM: [number, number][] = [[300, 300], [300, 600], [600, 600], [600, 1200]];

function num(s: string | undefined): number | null {
  if (s == null || !s.trim()) return null;
  const v = Number(s.trim().replace(",", "."));
  return Number.isFinite(v) ? v : null;
}

const finishField: FieldSpec = {
  type: "chips",
  key: "finish",
  labelKey: "seller.materials.f.finish",
  options: [
    { value: "glossy", labelKey: "seller.materials.f.glossy" },
    { value: "matte", labelKey: "seller.materials.f.matte" },
  ],
  read: (v) => (v.finish ? { finish: v.finish } : null),
  initial: (m): FieldValues => (m.finish ? { finish: m.finish } : {}),
};

const surfaceField: FieldSpec = {
  type: "chips",
  key: "surface",
  labelKey: "seller.materials.f.surface",
  options: [
    { value: "pol", labelKey: "seller.materials.f.pol" },
    { value: "devor", labelKey: "seller.materials.f.devor" },
    { value: "both", labelKey: "seller.materials.f.both" },
  ],
  read: (v) => (v.surface ? { surface: v.surface } : null),
  initial: (m): FieldValues => (m.surface ? { surface: m.surface } : {}),
};

const tileSizeField: FieldSpec = {
  type: "chips",
  key: "tile_size",
  labelKey: "seller.materials.f.tile_size",
  options: TILE_SIZES_MM.map(([w, h]) => ({
    value: `${w}x${h}`, labelKey: "seller.materials.f.size_cm", vars: { w: w / 10, h: h / 10 },
  })),
  other: [
    { key: "tile_w_cm", labelKey: "seller.materials.f.tile_w_cm", min: MIN_CM, max: MAX_CM },
    { key: "tile_h_cm", labelKey: "seller.materials.f.tile_h_cm", min: MIN_CM, max: MAX_CM },
  ],
  read: (v) => {
    let a: number | null, b: number | null;
    if (v.tile_size === OTHER) {
      const w = num(v.tile_w_cm), h = num(v.tile_h_cm);
      if (w == null || h == null || w < MIN_CM || w > MAX_CM || h < MIN_CM || h > MAX_CM) return null;
      a = Math.round(w * 10); b = Math.round(h * 10);
    } else if (v.tile_size) {
      [a, b] = v.tile_size.split("x").map(Number);
    } else {
      return null;
    }
    return { tile_w_mm: Math.min(a, b), tile_h_mm: Math.max(a, b) };
  },
  initial: (m): FieldValues => {
    if (m.tile_w_mm == null || m.tile_h_mm == null) return {};
    const preset = TILE_SIZES_MM.find(([w, h]) => w === m.tile_w_mm && h === m.tile_h_mm);
    return preset
      ? { tile_size: `${preset[0]}x${preset[1]}` }
      : { tile_size: OTHER, tile_w_cm: String(m.tile_w_mm / 10), tile_h_cm: String(m.tile_h_mm / 10) };
  },
};

const thicknessField: FieldSpec = {
  type: "number",
  key: "thickness_mm",
  labelKey: "seller.materials.f.thickness",
  min: 2,
  max: 30,
  optional: true,
  placeholder: "8",
  initial: (m): FieldValues => (m.thickness_mm != null ? { thickness_mm: String(m.thickness_mm) } : {}),
};

// ---------- plank face ----------

/** Plank width bounds, mm, and how many planks a photo may show side by side. */
export const PLANK_MIN_MM = 40;
export const PLANK_MAX_MM = 500;
export const PLANKS_MAX = 20;
/** The patch the Studio lays is 50–5000 mm a side (shopFaceSizeMm, the server's bounds). */
const FACE_MIN_MM = 50;
const FACE_MAX_MM = 5000;
/** Plank counts offered as chips; more is «Boshqa». */
export const PLANK_COUNTS = [1, 2, 3, 4, 5, 6];

/**
 * The floor area a board photo shows, mm [across the image, down it]: the planks run along
 * the photo's long side, so its short side is `planks` widths and the long side follows the
 * photo's shape. Null when something is missing or the patch would be out of bounds.
 */
export function plankFaceMm(plankWidthMm: number | null, planks: number | null, aspect: number | null): [number, number] | null {
  if (plankWidthMm == null || planks == null || aspect == null || !(aspect > 0)) return null;
  if (plankWidthMm < PLANK_MIN_MM || plankWidthMm > PLANK_MAX_MM || !Number.isInteger(planks) || planks < 1 || planks > PLANKS_MAX) return null;
  const short = plankWidthMm * planks;
  const long = short * (aspect >= 1 ? aspect : 1 / aspect);
  const [w, h] = aspect >= 1 ? [long, short] : [short, long];
  const out: [number, number] = [Math.round(w), Math.round(h)];
  return out.every((x) => x >= FACE_MIN_MM && x <= FACE_MAX_MM) ? out : null;
}

/** The plank width and count a plankFace field holds, as numbers (null: not given). */
export function plankInputs(v: FieldValues): { width: number | null; count: number | null } {
  const width = v.plank_w === OTHER ? num(v.plank_w_mm) : num(v.plank_w);
  const count = v.planks === OTHER ? num(v.planks_n) : num(v.planks);
  return { width, count };
}

/** Whether the seller touched the plank inputs at all. */
export function plankTouched(v: FieldValues): boolean {
  return !!(v.plank_w || v.planks);
}

// ---------- the kinds ----------

/** Laminate planks are mostly 190–245 mm wide, parquet boards 70–190 mm. */
function boardKind(category: "parket" | "laminat", widths: number[]): MaterialKind {
  return {
    category,
    titleKey: `seller.materials.kind.${category}` as TKey,
    addKey: `seller.materials.add.${category}` as TKey,
    hintKey: `seller.materials.hint.${category}` as TKey,
    fields: [
      { type: "plankFace", key: "face", labelKey: "seller.materials.f.plank_w", hintKey: "seller.materials.f.plank_hint", widthPresetsMm: widths },
      thicknessField,
    ],
  };
}

export const MATERIAL_KINDS: MaterialKind[] = [
  {
    category: "plitka",
    titleKey: "seller.materials.kind.plitka",
    addKey: "seller.materials.add.plitka",
    hintKey: "seller.materials.hint.plitka",
    fields: [surfaceField, tileSizeField, finishField],
  },
  boardKind("parket", [70, 120, 190]),
  boardKind("laminat", [190, 195, 245]),
];

export function materialKind(category: string): MaterialKind | undefined {
  return MATERIAL_KINDS.find((k) => k.category === category);
}

/** The values that show a saved row in its kind's fields. */
export function initialValues(kind: MaterialKind, m: SellerMaterial | null | undefined): FieldValues {
  if (!m) return {};
  return Object.assign({}, ...kind.fields.map((f) => (f.type === "plankFace" ? {} : f.initial(m))));
}

export type ReadResult =
  | { ok: true; fields: SellerMaterialFields }
  /** `pending`: waits on the photo's shape; else a field is missing or out of bounds. */
  | { ok: false; pending?: boolean };

/** Reads every field of a kind into the server's fields, or says the form is not complete. */
export function readFields(kind: MaterialKind, v: FieldValues, ctx: FieldContext): ReadResult {
  const out: SellerMaterialFields = {};
  for (const f of kind.fields) {
    if (f.type === "chips") {
      const r = f.read(v);
      if (!r) return { ok: false };
      Object.assign(out, r);
    } else if (f.type === "number") {
      const raw = v[f.key];
      if (!raw?.trim()) {
        if (!f.optional) return { ok: false };
        continue;
      }
      const n = num(raw);
      if (n == null || n < f.min || n > f.max) return { ok: false };
      (out as Record<string, number>)[f.key] = n;
    } else {
      // A saved row may keep its face (or have none, from the app): the group is then optional.
      if (ctx.editing && !plankTouched(v)) continue;
      const { width, count } = plankInputs(v);
      if (width == null || count == null) return { ok: false };
      if (ctx.aspect == null) return { ok: false, pending: true };
      const face = plankFaceMm(width, count, ctx.aspect);
      if (!face) return { ok: false };
      out.face_w_mm = face[0];
      out.face_h_mm = face[1];
    }
  }
  return { ok: true, fields: out };
}

/** «Pol · 60×60 sm · Glyanets» / «Rasm 76×57 sm · 8 mm» under a row in the seller's list. */
export function materialSummary(m: SellerMaterial, t: TFunction): string {
  return [
    m.surface ? t(`seller.materials.f.${m.surface}` as TKey) : null,
    m.tile_w_mm && m.tile_h_mm ? t("seller.materials.f.size_cm", { w: m.tile_w_mm / 10, h: m.tile_h_mm / 10 }) : null,
    m.finish ? t(`seller.materials.f.${m.finish}` as TKey) : null,
    m.face_w_mm && m.face_h_mm ? t("seller.materials.face_cm", { w: Math.round(m.face_w_mm / 10), h: Math.round(m.face_h_mm / 10) }) : null,
    m.thickness_mm != null ? t("seller.materials.thickness_mm", { mm: m.thickness_mm }) : null,
  ].filter(Boolean).join(" · ");
}
