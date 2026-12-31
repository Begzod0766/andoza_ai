import i18n, { type TKey } from "@/i18n";
import { formatDecimal, formatUZS } from "@/lib/utils";
import { edgeNames, faceName } from "@/features/mebel/engine";
import type { BomLine, EdgeSide, Hole, NestResult, Part, Warning } from "@/features/mebel/engine";

/** A length in mm: whole millimetres as they are, a cut size to 0.1 mm. */
export function formatMm(n: number): string {
  return Number.isInteger(n) ? String(n) : formatDecimal(n, 1);
}

/** A band thickness: "2", "0.4" (decimal separator per language). */
export function formatBand(side: EdgeSide | number | null): string {
  const t = typeof side === "number" ? side : side?.thickness;
  if (t == null || t === 0) return "—";
  return Number.isInteger(t) ? String(t) : formatDecimal(t, 1);
}

export function edgesSummary(edges: Part["edges"]): string {
  return [edges.L1, edges.L2, edges.W1, edges.W2].map(formatBand).join(" · ");
}

/** An edge by its code and, where the part has them, its name in the cabinet: "W1 · tepa". */
export function edgeLabel(role: Part["role"], code: keyof Part["edges"]): string {
  const name = edgeNames(role)?.[code];
  return name ? `${code} · ${i18n.t(`mebel.edge_side.${name}`)}` : code;
}

/** The banded edges by name, "old 2 · tepa 0.4" ("—" for none); a part whose edges have no names gives their codes. */
export function bandedEdges(role: Part["role"], edges: Record<keyof Part["edges"], EdgeSide | number | null>): string {
  const names = edgeNames(role);
  const banded = (["L1", "L2", "W1", "W2"] as const).filter((s) => formatBand(edges[s]) !== "—");
  return banded.map((s) => `${names ? i18n.t(`mebel.edge_side.${names[s]}`) : s} ${formatBand(edges[s])}`).join(" · ") || "—";
}

/** A cut-list line's banded edges by name when every part it holds names them alike, else by code. */
export function groupEdges(g: { roles: Part["role"][]; edges: Part["edges"] }): string {
  const named = (r: Part["role"]) => bandedEdges(r, g.edges);
  return g.roles.every((r) => named(r) === named(g.roles[0])) ? named(g.roles[0]) : bandedEdges("free", g.edges);
}

/** Where a hole or a groove is: "A · ichki", or the end edge, "W2 · past". */
export function faceLabel(role: Part["role"], face: Hole["face"]): string {
  return face === "A" || face === "B" ? `${face} · ${i18n.t(`mebel.face.${faceName(role, face)}`)}` : edgeLabel(role, face);
}

/** A part's name: a free part's own, else its role's. */
export function partName(role: Part["role"], name?: string): string {
  return role === "free" && name ? name : i18n.t(`mebel.part.${role}`);
}

/** A cut-list line's name: every part it holds ("Old planka, Orqa planka"; free parts by their own names). */
export function groupName(g: { roles: Part["role"][]; names?: string[] }): string {
  return g.roles.map((r) => (r === "free" && g.names?.length ? g.names.join(", ") : partName(r))).join(", ");
}

/** What a board is cut from: "2 list 2800×2070 + 1 qoldiq". Only whole sheets are bought, so the size is theirs. */
export function sheetsText(n: NestResult, withSize = true): string {
  const whole = n.sheets.filter((s) => !s.stockId).length;
  const offcuts = n.sheets.length - whole;
  return [
    ...(whole > 0 || offcuts === 0 ? [`${i18n.t("mebel.nest.whole", { count: whole })}${withSize ? ` ${n.sheet.length}×${n.sheet.width}` : ""}`] : []),
    ...(offcuts > 0 ? [i18n.t("mebel.nest.from_store", { count: offcuts })] : []),
  ].join(" + ");
}

/** A number as exact as it is, up to three decimals, in the interface language: "0,45", "2072". */
export function formatExact(n: number): string {
  const [, decimals = ""] = String(Math.round(n * 1000) / 1000).split(".");
  return formatDecimal(n, decimals.length);
}

/** A message's numbers in the interface language. */
export function formatParams(params: Warning["params"]): Warning["params"] {
  return Object.fromEntries(Object.entries(params ?? {}).map(([k, v]) => [k, typeof v === "number" ? formatExact(v) : v]));
}

/** A BOM line's label in the interface language (the engine keeps keys). */
export function bomLabel(line: BomLine, materialName: (id: string | null) => string | null): string {
  const named = materialName(line.materialId);
  if (line.kind === "facade" && line.unit === "m2") return named ?? i18n.t("mebel.bom.facade_mdf");
  if (line.kind === "board" || line.kind === "back" || line.kind === "facade") {
    const t = formatMm(Number(line.label.split("_")[1]));
    return named ? `${named} (${t} ${i18n.t("mebel.mm")})` : i18n.t(`mebel.bom.${line.kind}`, { t });
  }
  if (line.kind === "edge") {
    const [t, w] = line.label.replace("edge_", "").split("x");
    return named ?? i18n.t("mebel.bom.edge", { t: formatBand(Number(t)), w });
  }
  if (line.label.startsWith("slide_")) {
    const [type, l] = line.label.slice(6).split("_"); // a job cut by the old rules names no type
    return l ? i18n.t("mebel.bom.slide_of", { type: i18n.t(`mebel.bom.slide_type.${type}` as TKey), l }) : i18n.t("mebel.bom.slide", { l: type });
  }
  if (line.label === "markup") return i18n.t("mebel.bom.markup", { p: line.qty });
  if (line.label.startsWith("banding_")) return i18n.t("mebel.bom.banding", { t: formatBand(Number(line.label.slice(8))) });
  return i18n.t(`mebel.bom.${line.label}` as TKey);
}

export function formatMoney(n: number | null): string {
  return n == null ? i18n.t("mebel.unpriced") : formatUZS(n);
}
