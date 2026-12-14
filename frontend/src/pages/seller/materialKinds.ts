import type { TFunction } from "i18next";
import type { LucideIcon } from "lucide-react";
import {
  AppWindow, Cable, Droplet, DoorOpen, Flame, Frame, Grid3x3, Heater, Layers, Lightbulb, PaintBucket, PanelTop, Plug,
  RectangleHorizontal, RectangleVertical, Rows3, Ruler, ServerCog, Thermometer, ToggleRight, Waves, Wrench,
  BrickWall, Droplets, Grid2x2, PaintRoller, Pipette, ShieldCheck, Square, Umbrella,
} from "lucide-react";
import type { TKey } from "@/i18n";
import type { SellerMaterial, SellerMaterialCategory, SellerMaterialFields } from "@/lib/api";

/**
 * What a shop can add to the materials catalogue, and which fields each kind asks (2026-12-14).
 *
 * A kind is a list of fields; the form (SellerMaterialFormDialog) draws each field from its
 * type and merges what each one reads into the request. A new kind (shift, elektr, plintus…)
 * is a new entry here plus, only if it needs one, a new field type in the form. The fields and
 * bounds follow the mobile app (add_finish_screen.dart, add_paint_screen.dart,
 * add_opening_screen.dart, add_ceiling_screen.dart, add_electrical_screen.dart,
 * add_plumbing_screen.dart, add_plinth_radiator_screen.dart, add_building_material_screen.dart) and the
 * server (app.services.seller_kinds).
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
      /** A label that follows the other values (paint coverage: per litre or per kg). */
      labelFor?: (v: FieldValues) => TKey;
      hintKey?: TKey;
      min: number;
      max: number;
      /** Bounds that follow the other values (a primer's pack: 1–60 kg or 1–30 litres). */
      rangeFor?: (v: FieldValues) => [number, number];
      /** Whole numbers only (sizes in mm). */
      integer?: boolean;
      optional: boolean;
      /** An optional field that the other values make required (coverage of a kg can). */
      requiredWhen?: (v: FieldValues) => boolean;
      /** Emptied on an edit, it is sent empty so the server clears it. */
      clearable?: boolean;
      /** Shown and read only when this holds (a radiator's sections, or its size); hidden on an
       *  edit, it is sent empty so the server clears what the row had. */
      when?: (v: FieldValues) => boolean;
      placeholder?: string;
      initial: (m: SellerMaterial) => FieldValues;
    }
  /** A colour: preset swatches and a #RRGGBB code. */
  | {
      type: "color";
      key: "color_hex";
      labelKey: TKey;
      optional: boolean;
      presets: string[];
      initial: (m: SellerMaterial) => FieldValues;
    }
  /** A short free text (brand); optional ones are cleared when emptied on an edit. */
  | {
      type: "text";
      key: "brand";
      labelKey: TKey;
      maxLength: number;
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

/** The kind chooser's sections: finishes (and skirting, step 6), electrical (step 4), plumbing
 *  parts (step 5), heating (radiators, step 6), building materials (step 7). */
export type KindGroup = "finish" | "elektr" | "santex" | "isitish" | "qurilish";
export const KIND_GROUPS: KindGroup[] = ["finish", "elektr", "santex", "isitish", "qurilish"];

export interface MaterialKind {
  category: SellerMaterialCategory;
  group: KindGroup;
  icon: LucideIcon;
  /** i18n keys under seller.materials. */
  titleKey: TKey;
  addKey: TKey;
  hintKey: TKey;
  /** What the price is for: a m² (tile, boards, stretch film), a can (paint), a sheet
   *  (gypsum board), a metre (cable) or a piece (door, window, profile, LED strip, cornice,
   *  the other electrical and every plumbing part), a bag, a pack, a roll or a tube (the
   *  building materials). */
  per: "m2" | "can" | "sheet" | "m" | "piece" | "bag" | "pack" | "roll" | "tube";
  /** Paint and the ceiling materials may come without a photo (the Studio shows their
   *  colour, name and price). */
  photoRequired: boolean;
  /** What to photograph, under the photo input. */
  photoHintKey: TKey;
  /** An example name for the name input. */
  namePhKey: TKey;
  fields: FieldSpec[];
  /** Fields the kind always sends with no input of their own (a mix's pack is in kg). */
  fixed?: SellerMaterialFields;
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

// ---------- paint, doors, windows ----------

/** Common wall colours to start from (the app's paintPresets); any other is typed. */
export const PAINT_PRESETS = [
  "#FFFFFF", "#F5F0E8", "#EDE6D6", "#E8DCC8", "#D9C7A7", "#C8B89A",
  "#D9D9D9", "#B0B5B9", "#7D8287", "#D6E4E5", "#A9C6D9", "#5B7FA6",
  "#DDE8D3", "#A8BF9A", "#6E8B5E", "#F3D9C9", "#E4B7A0", "#B5654A",
];

const HEX_RE = /^#?[0-9A-Fa-f]{6}$/;

/** A typed colour as the server stores it (#RRGGBB, upper case), or null. */
export function normalHex(raw: string | undefined): string | null {
  const s = (raw ?? "").trim();
  return HEX_RE.test(s) ? `#${s.replace("#", "").toUpperCase()}` : null;
}

const brandField: FieldSpec = {
  type: "text",
  key: "brand",
  labelKey: "seller.materials.f.brand",
  maxLength: 80,
  initial: (m): FieldValues => (m.brand ? { brand: m.brand } : {}),
};

const colorInitial = (m: SellerMaterial): FieldValues => (m.color_hex ? { color_hex: m.color_hex } : {});

function chips(key: keyof SellerMaterial & keyof SellerMaterialFields, labelKey: TKey, values: string[]): FieldSpec {
  return {
    type: "chips",
    key,
    labelKey,
    options: values.map((value) => ({ value, labelKey: `seller.materials.f.${key}_v.${value}` as TKey })),
    read: (v) => (v[key] && values.includes(v[key]) ? { [key]: v[key] } : null),
    initial: (m): FieldValues => (m[key] != null ? { [key]: String(m[key]) } : {}),
  };
}

function mmField(key: "width_mm" | "height_mm", labelKey: TKey, [min, max]: [number, number], hintKey?: TKey): FieldSpec {
  return {
    type: "number", key, labelKey, hintKey, min, max, integer: true, optional: false,
    initial: (m): FieldValues => (m[key] != null ? { [key]: String(m[key]) } : {}),
  };
}

/** A door 300–3000 wide and 1500–3000 high, a window 300–3000 each way (the server's bounds). */
const DOOR_W: [number, number] = [300, 3000];
const DOOR_H: [number, number] = [1500, 3000];
const WINDOW_W: [number, number] = [300, 3000];
const WINDOW_H: [number, number] = [300, 3000];

const paintKind: MaterialKind = {
  category: "boyoq",
  group: "finish",
  icon: PaintBucket,
  titleKey: "seller.materials.kind.boyoq",
  addKey: "seller.materials.add.boyoq",
  hintKey: "seller.materials.hint.boyoq",
  per: "can",
  photoRequired: false,
  photoHintKey: "seller.materials.photo_hint.boyoq",
  namePhKey: "seller.materials.name_ph_kind.boyoq",
  fields: [
    brandField,
    { type: "color", key: "color_hex", labelKey: "seller.materials.f.color", optional: false, presets: PAINT_PRESETS, initial: colorInitial },
    {
      type: "chips",
      key: "finish",
      labelKey: "seller.materials.f.finish",
      options: [
        { value: "matte", labelKey: "seller.materials.f.matte" },
        { value: "satin", labelKey: "seller.materials.f.satin" },
        { value: "glossy", labelKey: "seller.materials.f.glossy" },
      ],
      read: (v) => (v.finish ? { finish: v.finish } : null),
      initial: (m): FieldValues => (m.finish ? { finish: m.finish } : {}),
    },
    chips("pack_unit", "seller.materials.f.pack_unit", ["litr", "kg"]),
    {
      type: "number", key: "pack_qty", labelKey: "seller.materials.f.pack", min: 0.1, max: 100, optional: false, placeholder: "10",
      initial: (m): FieldValues => (m.pack_qty != null ? { pack_qty: String(m.pack_qty) } : {}),
    },
    {
      type: "number", key: "coverage_m2", labelKey: "seller.materials.f.coverage_litr",
      labelFor: (v) => (v.pack_unit === "kg" ? "seller.materials.f.coverage_kg" : "seller.materials.f.coverage_litr"),
      hintKey: "seller.materials.f.coverage_hint", min: 1, max: 30, optional: true, clearable: true,
      // The estimate's paint norm is per litre: a kg can has to say what it covers.
      requiredWhen: (v) => v.pack_unit === "kg",
      initial: (m): FieldValues => (m.coverage_m2 != null ? { coverage_m2: String(m.coverage_m2) } : {}),
    },
  ],
};

const doorKind: MaterialKind = {
  category: "eshik",
  group: "finish",
  icon: DoorOpen,
  titleKey: "seller.materials.kind.eshik",
  addKey: "seller.materials.add.eshik",
  hintKey: "seller.materials.hint.eshik",
  per: "piece",
  photoRequired: true,
  photoHintKey: "seller.materials.photo_hint.eshik",
  namePhKey: "seller.materials.name_ph_kind.eshik",
  fields: [
    brandField,
    mmField("width_mm", "seller.materials.f.width_mm", DOOR_W),
    mmField("height_mm", "seller.materials.f.height_mm", DOOR_H, "seller.materials.f.size_hint"),
    chips("door_kind", "seller.materials.f.door_kind", ["hinged", "double_hinged", "sliding", "double_sliding"]),
    chips("door_use", "seller.materials.f.door_use", ["ichki", "kirish"]),
    { type: "color", key: "color_hex", labelKey: "seller.materials.f.color_optional", optional: true, presets: PAINT_PRESETS, initial: colorInitial },
  ],
};

const windowKind: MaterialKind = {
  category: "deraza",
  group: "finish",
  icon: AppWindow,
  titleKey: "seller.materials.kind.deraza",
  addKey: "seller.materials.add.deraza",
  hintKey: "seller.materials.hint.deraza",
  per: "piece",
  photoRequired: true,
  photoHintKey: "seller.materials.photo_hint.deraza",
  namePhKey: "seller.materials.name_ph_kind.deraza",
  fields: [
    brandField,
    mmField("width_mm", "seller.materials.f.width_mm", WINDOW_W),
    mmField("height_mm", "seller.materials.f.height_mm", WINDOW_H, "seller.materials.f.size_hint"),
    chips("window_opening", "seller.materials.f.window_opening", ["fixed", "casement", "tilt_turn", "sliding"]),
    chips("frame_material", "seller.materials.f.frame_material", ["pvc", "aluminum", "wood"]),
    {
      type: "chips",
      key: "glazing",
      labelKey: "seller.materials.f.glazing",
      options: [1, 2, 3].map((n) => ({ value: String(n), labelKey: "seller.materials.f.glazing_n" as TKey, vars: { n } })),
      read: (v) => (["1", "2", "3"].includes(v.glazing) ? { glazing: Number(v.glazing) } : null),
      initial: (m): FieldValues => (m.glazing != null ? { glazing: String(m.glazing) } : {}),
    },
    { type: "color", key: "color_hex", labelKey: "seller.materials.f.color_optional", optional: true, presets: PAINT_PRESETS, initial: colorInitial },
  ],
};

// ---------- ceiling materials ----------

/** Ceiling white and the warm whites and greys a stretch film or cornice usually comes in
 *  (the app's ceilingPresets). */
export const CEILING_PRESETS = ["#FFFFFF", "#F4F1EA", "#EDE9E0", "#E3E6E8", "#D8D3C8", "#1F1F1F"];

/** A gypsum board sheet, mm (1200×2500 is the common one), and its optional thickness. */
const SHEET_W: [number, number] = [500, 1500];
const SHEET_H: [number, number] = [1500, 4000];

/** One piece's length, m: a profile 0.5–6, an LED strip roll 0.5–100, a cornice strip 0.5–4. */
function lengthField([min, max]: [number, number]): FieldSpec {
  return {
    type: "number", key: "pack_qty", labelKey: "seller.materials.f.length_m", hintKey: "seller.materials.f.length_hint",
    min, max, optional: false,
    initial: (m): FieldValues => (m.pack_qty != null ? { pack_qty: String(m.pack_qty) } : {}),
  };
}

function ceilingKind(
  category: "natyajnoy" | "gipsokarton" | "profil" | "led_lenta" | "galtel",
  icon: LucideIcon,
  per: MaterialKind["per"],
  fields: FieldSpec[],
): MaterialKind {
  return {
    category,
    group: "finish",
    icon,
    titleKey: `seller.materials.kind.${category}` as TKey,
    addKey: `seller.materials.add.${category}` as TKey,
    hintKey: `seller.materials.hint.${category}` as TKey,
    per,
    photoRequired: false,
    photoHintKey: "seller.materials.photo_hint.ceiling",
    namePhKey: `seller.materials.name_ph_kind.${category}` as TKey,
    fields: [brandField, ...fields],
  };
}

const ceilingKinds: MaterialKind[] = [
  ceilingKind("natyajnoy", Layers, "m2", [
    {
      type: "chips",
      key: "finish",
      labelKey: "seller.materials.f.finish",
      options: [
        { value: "matte", labelKey: "seller.materials.f.film_v.matte" },
        { value: "glossy", labelKey: "seller.materials.f.film_v.glossy" },
      ],
      read: (v) => (v.finish ? { finish: v.finish } : null),
      initial: (m): FieldValues => (m.finish ? { finish: m.finish } : {}),
    },
    { type: "color", key: "color_hex", labelKey: "seller.materials.f.color", optional: false, presets: CEILING_PRESETS, initial: colorInitial },
  ]),
  ceilingKind("gipsokarton", RectangleVertical, "sheet", [
    mmField("width_mm", "seller.materials.f.width_mm", SHEET_W),
    mmField("height_mm", "seller.materials.f.height_mm", SHEET_H, "seller.materials.f.sheet_hint"),
    {
      type: "number", key: "thickness_mm", labelKey: "seller.materials.f.thickness", min: 6, max: 25, optional: true, placeholder: "12.5",
      initial: (m): FieldValues => (m.thickness_mm != null ? { thickness_mm: String(m.thickness_mm) } : {}),
    },
  ]),
  ceilingKind("profil", Ruler, "piece", [lengthField([0.5, 6])]),
  ceilingKind("led_lenta", Lightbulb, "piece", [lengthField([0.5, 100])]),
  ceilingKind("galtel", PanelTop, "piece", [
    lengthField([0.5, 4]),
    { type: "color", key: "color_hex", labelKey: "seller.materials.f.color_optional", optional: true, presets: CEILING_PRESETS, initial: colorInitial },
  ]),
];

// ---------- electrical (step 4) and plumbing parts (step 5) ----------

/** The estimate line a socket, switch, light, mixer, trap, rail or other part prices: the
 *  seller picks it, the server stores it as the row's smeta_key. */
function variantField(labelKey: TKey, values: string[], hintKey?: TKey): FieldSpec {
  return {
    type: "chips",
    key: "smeta_key",
    labelKey,
    hintKey,
    // "light:pendant" → "light_pendant": a ":" would read as an i18n namespace.
    options: values.map((value) => ({ value, labelKey: `seller.materials.f.variant_v.${value.replace(":", "_")}` as TKey })),
    read: (v) => (v.smeta_key && values.includes(v.smeta_key) ? { smeta_key: v.smeta_key } : null),
    initial: (m): FieldValues => (m.smeta_key && values.includes(m.smeta_key) ? { smeta_key: m.smeta_key } : {}),
  };
}

/** The name of a row's variant, or null for a key this build does not know. */
export function variantText(m: SellerMaterial, t: TFunction): string | null {
  const key = m.smeta_key;
  if (!key || !KNOWN_VARIANTS.has(key)) return null;
  return t(`seller.materials.f.variant_v.${key.replace(":", "_")}` as TKey);
}

export const SOCKET_VARIANTS = ["rozetka", "rozetka_2", "rozetka_media", "rozetka_kuch", "rozetka_ip44"];
export const SWITCH_VARIANTS = ["vyklyuchatel", "vyklyuchatel_2"];
/** The Studio's 13 light types (LIGHT_TYPES). */
export const LIGHT_VARIANTS = [
  "pendant", "chandelier", "ceiling", "downlight", "spotlight", "ies", "led_panel", "led_linear",
  "track", "led_track", "bra", "bath", "floor_lamp",
].map((t) => `light:${t}`);
export const MIXER_VARIANTS = ["smesitel_rakovina", "smesitel_oshxona", "smesitel_vanna", "smesitel_dush", "smesitel_bide"];
export const TRAP_VARIANTS = [
  "sifon_rakovina", "sifon_oshxona", "sifon_vanna", "sifon_dush", "trap_pol", "gofra_unitaz", "sifon_kir", "sifon_idish",
];
export const RAIL_VARIANTS = ["sochiq_quritgich", "sochiq_quritgich_el"];
export const PART_VARIANTS = [
  "kran_kir", "kran_idish", "podvodka", "kollektor", "hisoblagich_suv", "filtr_suv", "reduktor", "klapan_teskari",
];
const KNOWN_VARIANTS = new Set([
  ...SOCKET_VARIANTS, ...SWITCH_VARIANTS, ...LIGHT_VARIANTS, ...MIXER_VARIANTS, ...TRAP_VARIANTS, ...RAIL_VARIANTS, ...PART_VARIANTS,
]);

/** The frame colours sockets, switches and fittings usually come in (the app's electricalPresets). */
export const ELECTRICAL_PRESETS = ["#FFFFFF", "#F3EEE3", "#C0C0C0", "#5A5D63", "#1F1F1F", "#C9A45C"];
/** Chrome, black, gold, white, bronze, graphite: mixers and towel rails (plumbingColorPresets). */
export const PLUMBING_PRESETS = ["#C9CDD2", "#1F1F1F", "#C8A24A", "#FFFFFF", "#8C6A43", "#5A5D63"];

/** A 3-core cable's sections the server takes; 6 mm² prices the cooker's own line. */
export const CABLE_SECTIONS = [1.5, 2.5, 4, 6];
/** The Studio's towel rail sizes, width × height mm (RAIL_SIZES; the server takes only these). */
export const RAIL_SIZES: [number, number][] = [[500, 500], [500, 600], [500, 800], [600, 800], [600, 1000]];

const cableField: FieldSpec = {
  type: "chips",
  key: "cable_mm2",
  labelKey: "seller.materials.f.cable_mm2",
  hintKey: "seller.materials.f.cable_hint",
  options: CABLE_SECTIONS.map((mm2) => ({ value: String(mm2), labelKey: "seller.materials.f.cable_v", vars: { mm2 } })),
  read: (v) => (CABLE_SECTIONS.map(String).includes(v.cable_mm2) ? { cable_mm2: Number(v.cable_mm2) } : null),
  initial: (m): FieldValues => (m.cable_mm2 != null ? { cable_mm2: String(Number(m.cable_mm2)) } : {}),
};

const railSizeField: FieldSpec = {
  type: "chips",
  key: "rail_size",
  labelKey: "seller.materials.f.rail_size",
  hintKey: "seller.materials.f.rail_size_hint",
  options: RAIL_SIZES.map(([w, h]) => ({ value: `${w}x${h}`, labelKey: "seller.materials.size_mm", vars: { w, h } })),
  read: (v) => {
    const size = RAIL_SIZES.find(([w, h]) => `${w}x${h}` === v.rail_size);
    return size ? { width_mm: size[0], height_mm: size[1] } : null;
  },
  initial: (m): FieldValues => {
    const size = RAIL_SIZES.find(([w, h]) => w === m.width_mm && h === m.height_mm);
    return size ? { rail_size: `${size[0]}x${size[1]}` } : {};
  },
};

function shopColor(presets: string[]): FieldSpec {
  return { type: "color", key: "color_hex", labelKey: "seller.materials.f.color_optional", optional: true, presets, initial: colorInitial };
}

function shopKind(
  group: "elektr" | "santex",
  category: SellerMaterialCategory,
  icon: LucideIcon,
  fields: FieldSpec[],
  per: MaterialKind["per"] = "piece",
): MaterialKind {
  return {
    category,
    group,
    icon,
    titleKey: `seller.materials.kind.${category}` as TKey,
    addKey: `seller.materials.add.${category}` as TKey,
    hintKey: `seller.materials.hint.${category}` as TKey,
    per,
    photoRequired: false,
    photoHintKey: "seller.materials.photo_hint.shop",
    namePhKey: `seller.materials.name_ph_kind.${category}` as TKey,
    fields,
  };
}

/** Socket, switch, light: a variant and maybe a colour; cable: its section, per metre (the
 *  server picks kabel or kabel_kuch); panel: its module count. Brand optional for all. */
const electricalKinds: MaterialKind[] = [
  shopKind("elektr", "rozetka", Plug, [variantField("seller.materials.f.variant", SOCKET_VARIANTS), brandField, shopColor(ELECTRICAL_PRESETS)]),
  shopKind("elektr", "vyklyuchatel", ToggleRight, [variantField("seller.materials.f.variant", SWITCH_VARIANTS), brandField, shopColor(ELECTRICAL_PRESETS)]),
  shopKind("elektr", "kabel", Cable, [cableField, brandField], "m"),
  shopKind("elektr", "shchit", ServerCog, [
    brandField,
    {
      type: "number", key: "panel_modules", labelKey: "seller.materials.f.panel_modules", min: 2, max: 72, integer: true, optional: false, placeholder: "12",
      initial: (m): FieldValues => (m.panel_modules != null ? { panel_modules: String(m.panel_modules) } : {}),
    },
  ]),
  shopKind("elektr", "chiroq", Lightbulb, [
    variantField("seller.materials.f.light_type", LIGHT_VARIANTS, "seller.materials.f.light_type_hint"),
    brandField,
    shopColor(ELECTRICAL_PRESETS),
  ]),
];

/** Mixer, trap, other part: what it is for; towel rail: water or electric and a Studio size;
 *  water heater: its tank; WC frame: name, brand and price. All by the piece. */
const plumbingKinds: MaterialKind[] = [
  shopKind("santex", "smesitel", Droplet, [
    variantField("seller.materials.f.plumb_variant", MIXER_VARIANTS, "seller.materials.f.plumb_variant_hint"), brandField, shopColor(PLUMBING_PRESETS),
  ]),
  shopKind("santex", "sifon", Waves, [variantField("seller.materials.f.plumb_variant", TRAP_VARIANTS, "seller.materials.f.plumb_variant_hint"), brandField]),
  shopKind("santex", "sochiq_quritgich", Heater, [
    variantField("seller.materials.f.rail_kind", RAIL_VARIANTS), railSizeField, brandField, shopColor(PLUMBING_PRESETS),
  ]),
  shopKind("santex", "boyler", Flame, [
    brandField,
    {
      type: "number", key: "volume_l", labelKey: "seller.materials.f.volume_l", min: 10, max: 300, integer: true, optional: false, placeholder: "80",
      initial: (m): FieldValues => (m.volume_l != null ? { volume_l: String(m.volume_l) } : {}),
    },
  ]),
  shopKind("santex", "installyatsiya", Frame, [brandField]),
  shopKind("santex", "santex_qism", Wrench, [variantField("seller.materials.f.plumb_variant", PART_VARIANTS, "seller.materials.f.plumb_variant_hint"), brandField]),
];

// ---------- skirting boards and radiators (step 6) ----------

/** What a skirting board is made of; a radiator's body (aluminium and bimetal are sectional,
 *  steel a panel). */
export const PLINTH_MATERIALS = ["mdf", "pvc", "wood", "aluminum", "polyurethane"];
export const RADIATOR_MATERIALS = ["aluminum", "bimetal", "steel"];
const SECTIONAL = ["aluminum", "bimetal"];
/** White, cream, walnut, wenge, grey, black; radiators white, anthracite, black. */
export const PLINTH_PRESETS = ["#FFFFFF", "#F5F0E6", "#8B5A2B", "#4A3426", "#9E9E9E", "#1F1F1F"];
export const RADIATOR_PRESETS = ["#FFFFFF", "#3C3F44", "#1F1F1F"];

function intField(
  key: "width_mm" | "height_mm" | "sections" | "heat_w",
  labelKey: TKey,
  [min, max]: [number, number],
  more: { hintKey?: TKey; optional?: boolean; when?: (v: FieldValues) => boolean } = {},
): FieldSpec {
  return {
    type: "number", key, labelKey, min, max, integer: true, optional: !!more.optional, clearable: !!more.optional,
    hintKey: more.hintKey, when: more.when,
    initial: (m): FieldValues => (m[key] != null ? { [key]: String(m[key]) } : {}),
  };
}

/** A skirting board: its body, height × thickness (the Studio's skirting sliders, 30–200 ×
 *  10–40 mm; the server keeps them in height_mm × width_mm) and one piece's length, 0.5–4 m. */
const plinthKind: MaterialKind = {
  category: "plintus",
  group: "finish",
  icon: RectangleHorizontal,
  titleKey: "seller.materials.kind.plintus",
  addKey: "seller.materials.add.plintus",
  hintKey: "seller.materials.hint.plintus",
  per: "piece",
  photoRequired: false,
  photoHintKey: "seller.materials.photo_hint.shop",
  namePhKey: "seller.materials.name_ph_kind.plintus",
  fields: [
    chips("body_material", "seller.materials.f.body_material", PLINTH_MATERIALS),
    intField("height_mm", "seller.materials.f.pr_height", [30, 200]),
    intField("width_mm", "seller.materials.f.pr_thickness", [10, 40]),
    {
      type: "number", key: "pack_qty", labelKey: "seller.materials.f.pr_length", hintKey: "seller.materials.f.pr_plinth_hint",
      min: 0.5, max: 4, optional: false,
      initial: (m): FieldValues => (m.pack_qty != null ? { pack_qty: String(m.pack_qty) } : {}),
    },
    brandField,
    shopColor(PLINTH_PRESETS),
  ],
};

/** A radiator: aluminium or bimetal with its sections as sold (1 = priced per section), or a
 *  steel panel with its width × height; heat output optional. Switching between the two on an
 *  edit clears the other's fields. */
const radiatorKind: MaterialKind = {
  category: "radiator",
  group: "isitish",
  icon: Thermometer,
  titleKey: "seller.materials.kind.radiator",
  addKey: "seller.materials.add.radiator",
  hintKey: "seller.materials.hint.radiator",
  per: "piece",
  photoRequired: false,
  photoHintKey: "seller.materials.photo_hint.shop",
  namePhKey: "seller.materials.name_ph_kind.radiator",
  fields: [
    chips("body_material", "seller.materials.f.body_material", RADIATOR_MATERIALS),
    intField("sections", "seller.materials.f.sections", [1, 40], {
      hintKey: "seller.materials.f.sections_hint", when: (v) => SECTIONAL.includes(v.body_material),
    }),
    intField("width_mm", "seller.materials.f.pr_width", [300, 3000], { when: (v) => v.body_material === "steel" }),
    intField("height_mm", "seller.materials.f.pr_height", [200, 1000], {
      hintKey: "seller.materials.f.panel_hint", when: (v) => v.body_material === "steel",
    }),
    intField("heat_w", "seller.materials.f.heat_w", [50, 10000], { optional: true, when: (v) => RADIATOR_MATERIALS.includes(v.body_material) }),
    brandField,
    shopColor(RADIATOR_PRESETS),
  ],
};

// ---------- building materials (step 7) ----------

/** A mix's pack, kg (grout from 0.5, screed from 5), a primer's also in litres; a tape roll, m. */
const MIX_KG: [number, number] = [1, 60];
const GROUT_KG: [number, number] = [0.5, 60];
const SCREED_KG: [number, number] = [5, 60];
const PRIMER_L: [number, number] = [1, 30];
const TAPE_M: [number, number] = [1, 100];
/** What one m² takes, in the pack's unit (plaster: a 10 mm layer). */
const CONSUMPTION: Partial<Record<SellerMaterialCategory, [number, number]>> = {
  suvoq: [3, 20], shpatlyovka: [0.3, 5], grunt: [0.03, 1], plitka_yelimi: [1, 10], zatirka: [0.05, 2], gidro_mastika: [0.3, 5],
};
/** White, light grey, grey, anthracite, beige, black: grout, glass and silicone (the app's buildingColorPresets). */
export const BUILDING_PRESETS = ["#FFFFFF", "#D9D6CF", "#9CA3AF", "#3F4247", "#E6D8BF", "#1F1F1F"];

const isLitre = (v: FieldValues) => v.pack_unit === "litr";

function packField(labelKey: TKey, range: [number, number], primer = false): FieldSpec {
  return {
    type: "number", key: "pack_qty", labelKey, min: range[0], max: range[1], optional: false,
    ...(primer ? {
      labelFor: (v: FieldValues): TKey => (isLitre(v) ? "seller.materials.f.bm_pack_litr" : "seller.materials.f.bm_pack_kg"),
      rangeFor: (v: FieldValues): [number, number] => (isLitre(v) ? PRIMER_L : MIX_KG),
      // Its unit picked first: until then the pack has no bounds to check.
      when: (v: FieldValues) => !!v.pack_unit,
    } : {}),
    initial: (m): FieldValues => (m.pack_qty != null ? { pack_qty: String(m.pack_qty) } : {}),
  };
}

function consumptionField(category: SellerMaterialCategory): FieldSpec {
  const [min, max] = CONSUMPTION[category]!;
  const primer = category === "grunt";
  return {
    type: "number", key: "consumption_m2",
    labelKey: category === "suvoq" ? "seller.materials.f.bm_rate_plaster" : "seller.materials.f.bm_rate_kg",
    labelFor: primer ? (v): TKey => (isLitre(v) ? "seller.materials.f.bm_rate_litr" : "seller.materials.f.bm_rate_kg") : undefined,
    hintKey: "seller.materials.f.bm_rate_hint", min, max, optional: true, clearable: true,
    // A kilogram of primer has no litre to assume: a litre primer must say its l/m².
    requiredWhen: primer ? isLitre : undefined,
    ...(primer ? { when: (v: FieldValues) => !!v.pack_unit } : {}),
    initial: (m): FieldValues => (m.consumption_m2 != null ? { consumption_m2: String(m.consumption_m2) } : {}),
  };
}

function buildingKind(
  category: SellerMaterialCategory, icon: LucideIcon, per: MaterialKind["per"], fields: FieldSpec[], fixed?: SellerMaterialFields,
): MaterialKind {
  return {
    category,
    group: "qurilish",
    icon,
    titleKey: `seller.materials.kind.${category}` as TKey,
    addKey: `seller.materials.add.${category}` as TKey,
    hintKey: `seller.materials.hint.${category}` as TKey,
    per,
    photoRequired: false,
    photoHintKey: "seller.materials.photo_hint.building",
    namePhKey: `seller.materials.name_ph_kind.${category}` as TKey,
    fields,
    fixed,
  };
}

/** A mix sold by the pack in kg: brand, the pack's kg, maybe what one m² takes (and a colour). */
function mixKind(category: SellerMaterialCategory, icon: LucideIcon, per: MaterialKind["per"], kg: [number, number],
  more: { rate?: boolean; colour?: boolean } = {}): MaterialKind {
  return buildingKind(category, icon, per, [
    brandField,
    packField("seller.materials.f.bm_pack_kg", kg),
    ...(more.rate === false ? [] : [consumptionField(category)]),
    ...(more.colour ? [shopColor(BUILDING_PRESETS)] : []),
  ], { pack_unit: "kg" });
}

/** Plaster, putty, primer, tile adhesive, grout, mastic, tape, skinali, screed, silicone: each
 *  prices its own estimate line (the server sets smeta_key; it is not sent). */
const buildingKinds: MaterialKind[] = [
  mixKind("suvoq", BrickWall, "bag", MIX_KG),
  mixKind("shpatlyovka", PaintRoller, "bag", MIX_KG),
  buildingKind("grunt", Droplets, "pack", [
    brandField,
    chips("pack_unit", "seller.materials.f.bm_pack_size", ["kg", "litr"]),
    packField("seller.materials.f.bm_pack_kg", MIX_KG, true),
    consumptionField("grunt"),
  ]),
  mixKind("plitka_yelimi", Grid3x3, "bag", MIX_KG),
  mixKind("zatirka", Grid2x2, "pack", GROUT_KG, { colour: true }),
  mixKind("gidro_mastika", ShieldCheck, "pack", MIX_KG),
  buildingKind("gidro_lenta", Umbrella, "roll", [brandField, packField("seller.materials.f.bm_tape_m", TAPE_M)], { pack_unit: "m" }),
  buildingKind("skinali", Square, "m2", [brandField, shopColor(BUILDING_PRESETS)]),
  mixKind("styajka", Layers, "pack", SCREED_KG, { rate: false }),
  buildingKind("silikon", Pipette, "tube", [brandField, shopColor(BUILDING_PRESETS)]),
];

// ---------- the kinds ----------

/** Laminate planks are mostly 190–245 mm wide, parquet boards 70–190 mm. */
function boardKind(category: "parket" | "laminat", widths: number[]): MaterialKind {
  return {
    category,
    group: "finish",
    icon: Rows3,
    titleKey: `seller.materials.kind.${category}` as TKey,
    addKey: `seller.materials.add.${category}` as TKey,
    hintKey: `seller.materials.hint.${category}` as TKey,
    per: "m2",
    photoRequired: true,
    photoHintKey: "seller.materials.image_hint",
    namePhKey: "seller.materials.name_ph",
    fields: [
      { type: "plankFace", key: "face", labelKey: "seller.materials.f.plank_w", hintKey: "seller.materials.f.plank_hint", widthPresetsMm: widths },
      thicknessField,
    ],
  };
}

export const MATERIAL_KINDS: MaterialKind[] = [
  {
    category: "plitka",
    group: "finish",
    icon: Grid3x3,
    titleKey: "seller.materials.kind.plitka",
    addKey: "seller.materials.add.plitka",
    hintKey: "seller.materials.hint.plitka",
    per: "m2",
    photoRequired: true,
    photoHintKey: "seller.materials.image_hint",
    namePhKey: "seller.materials.name_ph",
    fields: [surfaceField, tileSizeField, finishField],
  },
  boardKind("parket", [70, 120, 190]),
  boardKind("laminat", [190, 195, 245]),
  paintKind,
  doorKind,
  windowKind,
  ...ceilingKinds,
  plinthKind,
  ...electricalKinds,
  ...plumbingKinds,
  radiatorKind,
  ...buildingKinds,
];

export function materialKind(category: string): MaterialKind | undefined {
  return MATERIAL_KINDS.find((k) => k.category === category);
}

/** What a row's price is for, as the shop list says it (the app's saleUnit): its kind's, or for
 *  a kind this build does not know, the row's own unit. */
export function pricePer(m: SellerMaterial): MaterialKind["per"] {
  const kind = materialKind(m.category);
  if (kind) return kind.per;
  return m.unit === "dona" ? "piece" : m.unit === "m" ? "m" : m.unit === "qop" ? "bag" : m.unit === "rulon" ? "roll" : "m2";
}

/** The values that show a saved row in its kind's fields. */
export function initialValues(kind: MaterialKind, m: SellerMaterial | null | undefined): FieldValues {
  if (!m) return {};
  return Object.assign({}, ...kind.fields.map((f) => (f.type === "plankFace" ? {} : f.initial(m))));
}

/** Whether a number field must be filled, given the other values. */
export function numberRequired(f: Extract<FieldSpec, { type: "number" }>, v: FieldValues): boolean {
  return !f.optional || !!f.requiredWhen?.(v);
}

/** A number field's bounds, given the other values. */
export function numberRange(f: Extract<FieldSpec, { type: "number" }>, v: FieldValues = {}): [number, number] {
  return f.rangeFor?.(v) ?? [f.min, f.max];
}

/** A typed number outside its field's bounds (or not whole where it must be): show why. */
export function numberBad(f: Extract<FieldSpec, { type: "number" }>, raw: string | undefined, v: FieldValues = {}): boolean {
  if (!raw?.trim()) return false;
  const n = num(raw);
  const [min, max] = numberRange(f, v);
  return n == null || n < min || n > max || (!!f.integer && !Number.isInteger(n));
}

export type ReadResult =
  | { ok: true; fields: SellerMaterialFields }
  /** `pending`: waits on the photo's shape; else a field is missing or out of bounds. */
  | { ok: false; pending?: boolean };

/** Reads every field of a kind into the server's fields, or says the form is not complete. */
export function readFields(kind: MaterialKind, v: FieldValues, ctx: FieldContext): ReadResult {
  const out: SellerMaterialFields = { ...kind.fixed };
  for (const f of kind.fields) {
    if (f.type === "chips") {
      const r = f.read(v);
      if (!r) return { ok: false };
      Object.assign(out, r);
    } else if (f.type === "number") {
      if (f.when && !f.when(v)) {
        if (ctx.editing) (out as Record<string, string>)[f.key] = "";
        continue;
      }
      const raw = v[f.key];
      if (!raw?.trim()) {
        if (numberRequired(f, v)) return { ok: false };
        if (f.clearable && ctx.editing) (out as Record<string, string>)[f.key] = "";
        continue;
      }
      if (numberBad(f, raw, v)) return { ok: false };
      (out as Record<string, number>)[f.key] = num(raw) as number;
    } else if (f.type === "color") {
      if (!v.color_hex?.trim()) {
        if (!f.optional) return { ok: false };
        if (ctx.editing) out.color_hex = "";
        continue;
      }
      const hex = normalHex(v.color_hex);
      if (!hex) return { ok: false };
      out.color_hex = hex;
    } else if (f.type === "text") {
      const s = (v[f.key] ?? "").trim();
      if (s.length > f.maxLength) return { ok: false };
      if (s) out[f.key] = s;
      else if (ctx.editing) out[f.key] = "";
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

/** The kinds whose colour is a field of their own (shown in the summary). */
const COLOURED = [
  "boyoq", "natyajnoy", "galtel", "rozetka", "vyklyuchatel", "chiroq", "smesitel", "sochiq_quritgich", "plintus", "radiator",
  "zatirka", "skinali", "silikon",
];

/** «Pol · 60×60 sm · Glyanets» / «Rasm 76×57 sm · 8 mm» / «#F5F0E8 · Mat · 10 litr» /
 *  «800×2000 mm · Bir tabaqali · Ichki» under a row in the seller's list. */
export function materialSummary(m: SellerMaterial, t: TFunction): string {
  const v = (key: string, value: string | number | null | undefined) =>
    value != null ? t(`seller.materials.f.${key}_v.${value}` as TKey) : null;
  return [
    variantText(m, t),
    m.cable_mm2 != null ? t("seller.materials.f.cable_v", { mm2: Number(m.cable_mm2) }) : null,
    m.panel_modules != null ? t("seller.materials.modules_n", { n: m.panel_modules }) : null,
    m.volume_l != null ? t("seller.materials.volume_n", { n: m.volume_l }) : null,
    m.surface ? t(`seller.materials.f.${m.surface}` as TKey) : null,
    m.body_material ? t(`seller.materials.f.body_material_v.${m.body_material}` as TKey) : null,
    m.sections != null ? t("seller.materials.sections_n", { n: m.sections }) : null,
    // A skirting board reads height × thickness; a door, window, sheet, rail or panel width × height.
    m.width_mm && m.height_mm
      ? t("seller.materials.size_mm", m.category === "plintus" ? { w: m.height_mm, h: m.width_mm } : { w: m.width_mm, h: m.height_mm })
      : null,
    m.heat_w != null ? t("seller.materials.heat_n", { n: m.heat_w }) : null,
    m.category === "natyajnoy" && m.finish ? t(`seller.materials.f.film_v.${m.finish}` as TKey) : null,
    COLOURED.includes(m.category) && m.color_hex ? m.color_hex : null,
    v("door_kind", m.door_kind),
    v("door_use", m.door_use),
    v("window_opening", m.window_opening),
    v("frame_material", m.frame_material),
    m.glazing != null ? t("seller.materials.f.glazing_n", { n: m.glazing }) : null,
    m.tile_w_mm && m.tile_h_mm ? t("seller.materials.f.size_cm", { w: m.tile_w_mm / 10, h: m.tile_h_mm / 10 }) : null,
    m.finish && m.category !== "natyajnoy" ? t(`seller.materials.f.${m.finish}` as TKey) : null,
    m.face_w_mm && m.face_h_mm ? t("seller.materials.face_cm", { w: Math.round(m.face_w_mm / 10), h: Math.round(m.face_h_mm / 10) }) : null,
    m.thickness_mm != null ? t("seller.materials.thickness_mm", { mm: m.thickness_mm }) : null,
    m.pack_qty != null && m.pack_unit && m.pack_unit !== "m2" ? t("seller.materials.pack", { qty: m.pack_qty, unit: t(`seller.materials.f.pack_unit_v.${m.pack_unit}` as TKey) }) : null,
    m.coverage_m2 != null && m.pack_unit ? t("seller.materials.coverage", { m2: m.coverage_m2, unit: t(`seller.materials.f.pack_unit_v.${m.pack_unit}` as TKey) }) : null,
    m.consumption_m2 != null && m.pack_unit ? t("seller.materials.consumption_n", { n: Number(m.consumption_m2), unit: t(`seller.materials.f.pack_unit_v.${m.pack_unit}` as TKey) }) : null,
    m.brand || null,
  ].filter(Boolean).join(" · ");
}
