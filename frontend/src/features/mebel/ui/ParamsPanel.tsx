import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import type { TKey } from "@/i18n";
import {
  BACK_THICKNESS, BAND_THICKNESS, bandThickness, BOARD_THICKNESS, doorCount, drawerCount, FACADE_THICKNESS, LIMITS, newCabinet, RULES, sheetSize,
  sheetThickness, thicknessOfBand, thicknessOfSheet,
} from "@/features/mebel/engine";
import { nextX, relayout } from "./layout";
import { Chevron, NumField, Select, rowAction, summary, useShowAdded } from "./fields";
import { cabinetField, settingsSection } from "./errorField";
import { FreePartsPanel } from "./FreePartsPanel";
import { DrawerGrainField, GrooveWidthField, HingeSideField, SlideFields } from "./WorkshopFields";
import { formatMm } from "./format";
import type { CabinetSpec, ConstructionDefaults, EdgeBandRef, FurnitureProject, RulesNumber, Warning } from "@/features/mebel/engine";

export interface CatalogOption { id: string; name: string }
export interface CatalogOptions { ldsp: CatalogOption[]; hdf: CatalogOption[]; kromka: CatalogOption[]; mdf: CatalogOption[] }

type Update = (fn: (p: FurnitureProject) => FurnitureProject) => void

function MaterialSelect({
  id, label, value, options, thicknessOf, sheet, onChange,
}: {
  id: string; label: string; value: string | null; options: CatalogOption[]
  /** The thickness a name gives; one that gives none is said, for then nothing sets or checks it. */
  thicknessOf(name: string): number | null
  /** The common sheet, for a material we cut: one whose name gives no size of its own is laid out on it. */
  sheet?: { length: number; width: number }
  onChange(v: string | null): void
}) {
  const { t } = useTranslation();
  const name = options.find((o) => o.id === value)?.name;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Select
        id={id}
        label={label}
        value={value ?? ""}
        options={[
          { value: "", label: t("mebel.no_material") },
          // chosen, but not in the catalogue: not loaded yet, or gone from it
          ...(value && name == null ? [{ value, label: t("mebel.material_no_data") }] : []),
          ...options.map((o) => ({ value: o.id, label: o.name })),
        ]}
        onChange={(v) => onChange(v === "" ? null : v)}
      />
      {name && thicknessOf(name) == null && <p className="text-xs text-ink-muted">{t("mebel.no_thickness_in_name")}</p>}
      {name && sheet && sheetSize(name) == null && (
        <p className="text-xs text-ink-muted">{t("mebel.no_size_in_name", { l: sheet.length, w: sheet.width })}</p>
      )}
    </div>
  );
}

/** Folded away, a field in error would not be seen: its section opens as the error comes, and stays as the person leaves it. */
function useOpenOnError(errors: Warning[], section: "settings" | "facade") {
  const ref = useRef<HTMLDetailsElement>(null);
  const wrong = errors.some((e) => settingsSection(e) === section);
  useLayoutEffect(() => {
    if (wrong && ref.current) ref.current.open = true;
  }, [wrong]);
  return ref;
}

/** Project settings (construction defaults) and the cabinets with their sizes. */
export function ParamsPanel({
  project, update, errors, catalog, focusCabinetId = null, offcutCount = 0, rules = RULES,
}: {
  project: FurnitureProject; update: Update; errors: Warning[]; catalog: CatalogOptions
  /** The cabinet of the part selected in the 3D view or a table: its row opens. */
  focusCabinetId?: string | null
  /** Offcuts in the workshop's store. */
  offcutCount?: number
  /** The workshop rules the project is drawn by: a job cut by the old ones knows no slide types or groove widths. */
  rules?: RulesNumber
}) {
  const { t } = useTranslation();
  // One cabinet row open at a time; a new one opens as it is added.
  const [openId, setOpenId] = useState<string | null>(project.cabinets[0]?.id ?? null);
  useEffect(() => {
    if (focusCabinetId) setOpenId(focusCabinetId);
  }, [focusCabinetId]);
  const { added, show } = useShowAdded();
  const d = project.defaults;
  const setDefaults = (patch: (d: ConstructionDefaults) => ConstructionDefaults) =>
    update((p) => ({ ...p, defaults: patch(p.defaults) }));
  const setBand = (which: "visible" | "hidden", patch: Partial<EdgeBandRef>) =>
    setDefaults((x) => ({ ...x, edge: { ...x.edge, [which]: { ...x.edge[which], ...patch } } }));
  const setCabinet = (id: string, patch: Partial<CabinetSpec>) =>
    update((p) => ({ ...p, cabinets: p.cabinets.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  // A new cabinet stands to the right of the row; labels keep counting up.
  const nextLabel = () => `M${Math.max(0, ...project.cabinets.map((c) => Number(c.label.replace(/\D/g, "")) || 0)) + 1}`;
  const addCabinet = (type: CabinetSpec['type']) =>
    update((p) => {
      const cab = newCabinet(nextLabel(), 0, type);
      setOpenId(cab.id);
      if (p.cabinets.length < LIMITS.cabinets) added(cab.id); // one too many: what says so is at the top
      return { ...p, cabinets: [...p.cabinets, { ...cab, position: { x: nextX(p.cabinets, type, cab.width), z: 0 } }] };
    });
  const duplicate = (c: CabinetSpec) => {
    const id = crypto.randomUUID();
    setOpenId(id);
    if (project.cabinets.length < LIMITS.cabinets) added(id);
    update((p) => ({ ...p, cabinets: [...p.cabinets, { ...structuredClone(c), id, label: nextLabel(), position: { x: nextX(project.cabinets, c.type, c.width), z: 0 } }] }));
  };
  const confirm = useConfirm();
  // A removed cabinet is saved away at once, with all its settings: ask first.
  const remove = async (id: string, label: string) => {
    if (!(await confirm({ title: t("mebel.remove_confirm", { label }), destructive: true, confirmLabel: t("mebel.remove") }))) return;
    update((p) => ({ ...p, cabinets: p.cabinets.filter((c) => c.id !== id) }));
  };

  const errorFor = (cabId: string, key: keyof CabinetSpec) => {
    const e = errors.find((x) => x.cabinetId === cabId && cabinetField(x) === key);
    return e ? t(`mebel.error.${e.code}` as TKey, e.params) : undefined;
  };
  /** Choosing a material sets the thickness its name gives; one we cannot use changes nothing, and the warning says so. */
  const thicknessFrom = <T,>(options: CatalogOption[], id: string | null, read: (name: string) => T | null): { thickness?: T } => {
    const name = options.find((o) => o.id === id)?.name;
    const thickness = name ? read(name) : null;
    return thickness == null ? {} : { thickness };
  };
  const mm = <T extends number>(values: readonly T[]) => values.map((v) => ({ value: v, label: v === 0 ? "—" : `${formatMm(v)} ${t("mebel.mm")}` }));
  /** A construction setting out of its range, said at its own field. */
  const settingError = (code: string) => {
    const e = errors.find((x) => x.code === code);
    return e && t(`mebel.error.${code}` as TKey, e.params);
  };
  const gapError = settingError("gap_range");
  const settingsRef = useOpenOnError(errors, "settings");
  const facadeRef = useOpenOnError(errors, "facade");
  const sheetError = errors.find((e) => e.code === "sheet_size");
  const [sheetMin, sheetMax] = LIMITS.sheet;
  // the side that is wrong is marked; when neither is by itself (nothing left after the trim), both
  const sideOk = (v: number) => Number.isInteger(v) && v >= sheetMin && v <= sheetMax;
  const sheetErrorFor = (v: number) =>
    sheetError && (!sideOk(v) || (sideOk(d.sheet.length) && sideOk(d.sheet.width))) ? t("mebel.error.sheet_size", sheetError.params) : undefined;

  return (
    <div className="flex flex-col gap-5">
      {/* Set once per project, then folded away so the cabinets get the room. */}
      <details data-testid="section-settings" ref={settingsRef} className="group rounded-2xl border border-line p-3">
        <summary className={summary}>{t("mebel.settings")}<Chevron /></summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Select id="mebel-t" label={t("mebel.board_thickness")} value={d.board.thickness}
            options={mm(BOARD_THICKNESS)}
            onChange={(v) => setDefaults((x) => ({ ...x, board: { ...x.board, thickness: v } }))} />
          <MaterialSelect id="mebel-board" label={t("mebel.board_material")} value={d.board.materialId} options={catalog.ldsp} thicknessOf={sheetThickness} sheet={d.sheet}
            onChange={(v) => setDefaults((x) => ({ ...x, board: { ...x.board, materialId: v, ...thicknessFrom(catalog.ldsp, v, (n) => thicknessOfSheet("board", n)) } }))} />
          <Select id="mebel-back" label={t("mebel.back_kind")} value={d.back.kind}
            options={(["hdf_nailed", "hdf_groove", "none"] as const).map((v) => ({ value: v, label: t(`mebel.back.${v}`) }))}
            onChange={(v) => setDefaults((x) => ({ ...x, back: { ...x.back, kind: v } }))} />
          {/* drawer bottoms and free HDF parts are cut from it even with no back */}
          <Select id="mebel-back-t" label={t("mebel.back_thickness")} value={d.back.thickness} options={mm(BACK_THICKNESS)}
            onChange={(v) => setDefaults((x) => ({ ...x, back: { ...x.back, thickness: v } }))} />
          {rules !== 1 && d.back.kind === "hdf_groove" && <GrooveWidthField d={d} setDefaults={setDefaults} />}
          <MaterialSelect id="mebel-back-mat" label={t("mebel.back_material")} value={d.back.materialId ?? null} options={catalog.hdf} thicknessOf={sheetThickness} sheet={d.sheet}
            onChange={(v) => setDefaults((x) => ({ ...x, back: { ...x.back, materialId: v, ...thicknessFrom(catalog.hdf, v, (n) => thicknessOfSheet("back", n)) } }))} />
          <Select id="mebel-joint" label={t("mebel.bottom_joint")} value={d.bottomJoint}
            options={(["between_sides", "under_sides"] as const).map((v) => ({ value: v, label: t(`mebel.joint.${v}`) }))}
            onChange={(v) => setDefaults((x) => ({ ...x, bottomJoint: v }))} />
          {rules === 1
            ? <p data-testid="old-rules" className="col-span-2 text-xs text-ink-muted">{t("mebel.old_rules")}</p>
            : <SlideFields d={d} setDefaults={setDefaults} />}
          {(["visible", "hidden"] as const).map((which) => (
            <div key={which} className="contents">
              <Select id={`mebel-edge-${which}`} label={t(`mebel.edge_${which}`)} value={d.edge[which].thickness}
                options={mm(BAND_THICKNESS)}
                onChange={(v) => setBand(which, { thickness: v })} />
              <MaterialSelect id={`mebel-edge-${which}-mat`} label={t("mebel.edge_material")} value={d.edge[which].materialId}
                options={catalog.kromka} thicknessOf={bandThickness} onChange={(v) => setBand(which, { materialId: v, ...thicknessFrom(catalog.kromka, v, thicknessOfBand) })} />
            </div>
          ))}
          <NumField id="mebel-sheet-l" label={`${t("mebel.sheet_size")}, L`} value={d.sheet.length} error={sheetErrorFor(d.sheet.length)}
            onChange={(v) => setDefaults((x) => ({ ...x, sheet: { ...x.sheet, length: v } }))} />
          <NumField id="mebel-sheet-w" label={`${t("mebel.sheet_size")}, W`} value={d.sheet.width} error={sheetErrorFor(d.sheet.width)}
            onChange={(v) => setDefaults((x) => ({ ...x, sheet: { ...x.sheet, width: v } }))} />
          <p className="col-span-2 -mt-1 text-xs text-ink-muted">{t("mebel.sheet_hint")}</p>
          <NumField id="mebel-kerf" label={t("mebel.kerf")} value={d.kerf ?? 4} error={settingError("kerf_range")}
            onChange={(v) => setDefaults((x) => ({ ...x, kerf: v }))} />
          <NumField id="mebel-trim" label={t("mebel.trim")} value={d.trim ?? 10} error={settingError("trim_range")}
            onChange={(v) => setDefaults((x) => ({ ...x, trim: v }))} />
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={d.edge.premilled}
            onChange={(e) => setDefaults((x) => ({ ...x, edge: { ...x.edge, premilled: e.target.checked } }))} />
          {t("mebel.premilled")}
        </label>
        <label className="mt-2 flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={!!d.useOffcuts}
            onChange={(e) => setDefaults((x) => ({ ...x, useOffcuts: e.target.checked }))} />
          {t("mebel.offcuts.use", { n: offcutCount })}
        </label>
      </details>

      <details data-testid="section-facade" ref={facadeRef} className="group rounded-2xl border border-line p-3">
        <summary className={summary}>{t("mebel.facade")}<Chevron /></summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Select id="mebel-facade-kind" label={t("mebel.facade_kind")} value={d.facade?.kind ?? "none"}
            options={(["ldsp", "mdf", "none"] as const).map((v) => ({ value: v, label: t(`mebel.facade_kinds.${v}`) }))}
            onChange={(v) => setDefaults((x) => ({ ...x, facade: { ...x.facade, kind: v, materialId: null } }))} />
          {d.facade?.kind !== "none" && (
            <MaterialSelect id="mebel-facade-mat" label={t("mebel.facade_material")} value={d.facade.materialId}
              options={d.facade.kind === "mdf" ? catalog.mdf : catalog.ldsp} thicknessOf={sheetThickness} sheet={d.facade.kind === "mdf" ? undefined : d.sheet}
              onChange={(v) => setDefaults((x) => ({
                ...x,
                facade: { ...x.facade, materialId: v, ...thicknessFrom(x.facade.kind === "mdf" ? catalog.mdf : catalog.ldsp, v, (n) => thicknessOfSheet("facade", n)) },
              }))} />
          )}
          {d.facade?.kind !== "none" && (
            <Select id="mebel-facade-t" label={t("mebel.facade_thickness")} value={d.facade.thickness}
              options={mm(FACADE_THICKNESS)}
              onChange={(v) => setDefaults((x) => ({ ...x, facade: { ...x.facade, thickness: v } }))} />
          )}
          {(d.facade?.kind !== "none" || gapError) && (
            <NumField id="mebel-facade-gap" label={t("mebel.facade_gap")} value={d.facade.gap} error={gapError}
              onChange={(v) => setDefaults((x) => ({ ...x, facade: { ...x.facade, gap: v } }))} />
          )}
          {d.facade?.kind === "ldsp" && <DrawerGrainField d={d} setDefaults={setDefaults} />}
        </div>
      </details>

      <section className="flex flex-col gap-2">
        {/* stays in view while the list scrolls */}
        <div className="sticky top-0 z-10 -mx-1 flex flex-col gap-2 bg-card px-1 py-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-ink">{t("mebel.cabinets")}</h2>
            <button type="button" onClick={() => update((p) => ({ ...p, cabinets: relayout(p.cabinets) }))}
              title={t("mebel.relayout_hint")}
              className="whitespace-nowrap text-xs font-semibold text-ink-muted hover:text-ink">
              {t("mebel.relayout")}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1" role="group" aria-label={t("mebel.add_cabinet")}>
            {(["base", "wall", "tall"] as const).map((type) => (
              <button key={type} type="button" onClick={() => addCabinet(type)}
                className="whitespace-nowrap rounded-full bg-accent/15 px-2 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25">
                {t(`mebel.add.${type}`)}
              </button>
            ))}
          </div>
        </div>
        {project.cabinets.map((c) => {
          const hasError = errors.some((e) => e.cabinetId === c.id);
          // a cabinet with an error stays open, so its red field is in view
          const open = openId === c.id || hasError;
          return (
          <details key={c.id} ref={show(c.id)} data-testid={`cabinet-${c.label}`} open={open}
            className={`group scroll-mb-4 scroll-mt-24 rounded-2xl border ${open ? "border-accent/40 bg-accent/10" : "border-line"}`}>
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm"
              onClick={(e) => { e.preventDefault(); setOpenId(openId === c.id ? null : c.id); }}>
              {hasError && <span data-testid="cabinet-error-dot" className="h-2 w-2 shrink-0 rounded-full bg-red-500" />}
              <span className="font-bold text-ink">{c.label}</span>
              <span className="text-ink-muted">· {t(`mebel.type.${c.type ?? "base"}`)}</span>
              <span className="ml-auto truncate tabular-nums text-xs text-ink-muted">
                {`${c.width}×${c.height}×${c.depth} · ${t("mebel.position_short", { x: c.position.x })}`}
              </span>
              <Chevron />
            </summary>
            <div className="grid grid-cols-2 gap-3 px-3 pb-3">
              <NumField id={`${c.id}-w`} label={t("mebel.width")} value={c.width} error={errorFor(c.id, "width")}
                onChange={(v) => setCabinet(c.id, { width: v })} />
              <NumField id={`${c.id}-h`} label={t("mebel.height")} value={c.height} error={errorFor(c.id, "height")}
                onChange={(v) => setCabinet(c.id, { height: v })} />
              <NumField id={`${c.id}-d`} label={t("mebel.depth")} value={c.depth} error={errorFor(c.id, "depth")}
                onChange={(v) => setCabinet(c.id, { depth: v })} />
              <NumField id={`${c.id}-s`} label={t("mebel.shelves")} value={c.shelves} error={errorFor(c.id, "shelves")}
                disabled={(c.drawers ?? 0) > 0} onChange={(v) => setCabinet(c.id, { shelves: v })} />
              {(c.type ?? "base") === "base" && (
                <Select id={`${c.id}-drawers`} label={t("mebel.drawers")} value={String(c.drawers ?? 0)} error={errorFor(c.id, "drawers")}
                  options={["0", "1", "2", "3", "4"].map((v) => ({ value: v, label: v }))}
                  onChange={(v) => setCabinet(c.id, { drawers: Number(v) as 0 | 1 | 2 | 3 | 4 })} />
              )}
              <NumField id={`${c.id}-x`} label={t("mebel.position_x")} value={c.position.x} error={errorFor(c.id, "position")}
                onChange={(v) => setCabinet(c.id, { position: { ...c.position, x: v } })} />
              <Select id={`${c.id}-doors`} label={t("mebel.doors")} disabled={(c.drawers ?? 0) > 0} error={errorFor(c.id, "doors")}
                value={c.doors == null ? "auto" : String(c.doors)}
                options={["auto", "0", "1", "2"].map((v) => ({ value: v, label: v === "auto" ? t("mebel.doors_auto") : v }))}
                onChange={(v) => setCabinet(c.id, { doors: v === "auto" ? undefined : (Number(v) as 0 | 1 | 2) })} />
              {d.facade?.kind !== "none" && drawerCount(c) === 0 && doorCount(c) === 1 && (
                <HingeSideField cabinet={c} onChange={(hinge) => setCabinet(c.id, { hinge })} />
              )}
            </div>
            <div className="flex gap-2 px-3 pb-3">
              <button type="button" onClick={() => duplicate(c)} className={`${rowAction} text-ink-muted hover:text-ink`}>
                {t("mebel.duplicate")}
              </button>
              {/* the last cabinet may go once a free part keeps the project from being empty */}
              {(project.cabinets.length > 1 || (project.freeParts ?? []).length > 0) && (
                <button type="button" onClick={() => void remove(c.id, c.label)} className={`${rowAction} text-red-500`}>
                  {t("mebel.remove")}
                </button>
              )}
            </div>
          </details>
          );
        })}
      </section>

      <FreePartsPanel project={project} update={update} errors={errors} />
    </div>
  );
}
