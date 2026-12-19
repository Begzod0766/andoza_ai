import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { addMyMaterial, updateMyMaterial, type SellerMaterial, type SellerMaterialFields } from "@/lib/api";
import { fileAspect, urlAspect } from "./photoAspect";
import { isWallPaint } from "@/lib/wallPaint";
import { type FormError, formErrorText, requestError } from "@/lib/formError";
import {
  KIND_GROUPS,
  MATERIAL_KINDS,
  OTHER,
  PLANK_COUNTS,
  PLANK_MAX_MM,
  PLANK_MIN_MM,
  PLANKS_MAX,
  type ChipOption,
  type FieldSpec,
  type FieldValues,
  type MaterialKind,
  initialValues,
  materialKind,
  normalHex,
  numberBad,
  numberRange,
  plankFaceMm,
  plankInputs,
  readFields,
} from "./materialKinds";

export const MATERIALS_KEY = ["seller", "materials"] as const;

const MIN_PRICE = 1_000;
const MAX_PRICE = 20_000_000;

function Chips({ label, options, value, onPick, otherOn, onOther }: {
  label: string;
  options: { value: string; text: string }[];
  value: string | undefined;
  onPick: (v: string) => void;
  /** With «Boshqa»: whether it is on, and what picking it does. */
  otherOn?: boolean;
  onOther?: () => void;
}) {
  const { t } = useTranslation();
  const chip = (on: boolean) =>
    `min-h-[44px] px-3 rounded-xl border text-sm font-semibold ${on ? "border-brand bg-brand-tint text-accent" : "border-line text-ink"}`;
  return (
    <div role="radiogroup" aria-label={label}>
      <span className="block text-sm font-medium text-ink mb-1.5">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = !otherOn && value === o.value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onPick(o.value)} className={chip(on)}>
              {o.text}
            </button>
          );
        })}
        {onOther && (
          <button type="button" role="radio" aria-checked={!!otherOn} onClick={onOther} className={chip(!!otherOn)}>
            {t("seller.materials.f.other")}
          </button>
        )}
      </div>
    </div>
  );
}

/** Draws one field of a kind from its type. */
function Field({ field, values, set, aspect }: {
  field: FieldSpec;
  values: FieldValues;
  set: (patch: FieldValues) => void;
  aspect: number | null;
}) {
  const { t } = useTranslation();
  const optionText = (o: ChipOption) => t(o.labelKey, o.vars);

  if (field.type === "chips") {
    const otherOn = values[field.key] === OTHER;
    return (
      <div className="space-y-2">
        <Chips
          label={t(field.labelKey)}
          options={field.options.map((o) => ({ value: o.value, text: optionText(o) }))}
          value={values[field.key]}
          onPick={(v) => set({ [field.key]: v })}
          otherOn={field.other ? otherOn : undefined}
          onOther={field.other ? () => set({ [field.key]: OTHER }) : undefined}
        />
        {field.other && otherOn && (
          <div className="grid grid-cols-2 gap-2">
            {field.other.map((o) => (
              <Input key={o.key} themed label={t(o.labelKey)} type="number" min={o.min} max={o.max} step="any"
                value={values[o.key] ?? ""} onChange={(e) => set({ [o.key]: e.target.value })} />
            ))}
          </div>
        )}
        {field.hintKey && <p className="text-xs text-ink-muted">{t(field.hintKey)}</p>}
      </div>
    );
  }

  if (field.type === "number") {
    const raw = values[field.key];
    const [min, max] = numberRange(field, values);
    return (
      <Input themed label={t(field.labelFor?.(values) ?? field.labelKey)} type="number" min={min} max={max}
        step={field.integer ? 1 : "any"} value={raw ?? ""} placeholder={field.placeholder}
        onChange={(e) => set({ [field.key]: e.target.value })}
        error={numberBad(field, raw, values) ? t("seller.materials.f.range", { min, max }) : undefined}
        helperText={field.hintKey ? t(field.hintKey) : undefined} />
    );
  }

  if (field.type === "text") {
    return (
      <Input themed label={t(field.labelKey)} value={values[field.key] ?? ""} maxLength={field.maxLength}
        onChange={(e) => set({ [field.key]: e.target.value })} />
    );
  }

  if (field.type === "color") {
    const raw = values.color_hex ?? "";
    const hex = normalHex(raw);
    return (
      <div className="space-y-2">
        <div role="radiogroup" aria-label={t(field.labelKey)}>
          <span className="block text-sm font-medium text-ink mb-1.5">{t(field.labelKey)}</span>
          <div className="flex flex-wrap gap-1.5">
            {field.presets.map((p) => {
              const on = hex === p;
              return (
                <button key={p} type="button" role="radio" aria-checked={on} aria-label={p} title={p}
                  onClick={() => set({ color_hex: on && field.optional ? "" : p })}
                  className={`h-10 w-10 rounded-lg border ${on ? "border-brand ring-2 ring-brand" : "border-line"}`}
                  style={{ backgroundColor: p }} />
              );
            })}
          </div>
        </div>
        <div className="flex items-end gap-2">
          <span aria-hidden="true" className="mb-2 h-8 w-8 shrink-0 rounded-md border border-line" style={{ backgroundColor: hex ?? "transparent" }} />
          <div className="flex-1">
            <Input themed label={t("seller.materials.f.color_hex")} value={raw} maxLength={7} placeholder="#F5F0E8"
              onChange={(e) => set({ color_hex: e.target.value.replace(/[^#0-9A-Fa-f]/g, "") })}
              error={raw.trim() && !hex ? t("seller.materials.f.color_bad") : undefined} />
          </div>
        </div>
      </div>
    );
  }

  // plankFace: plank width (chips + «Boshqa»), planks side by side in the photo, and the size it gives.
  const { width, count } = plankInputs(values);
  const face = plankFaceMm(width, count, aspect);
  const given = width != null && count != null;
  return (
    <div className="space-y-2 rounded-2xl border border-line p-3">
      <Chips
        label={t(field.labelKey)}
        options={field.widthPresetsMm.map((mm) => ({ value: String(mm), text: t("seller.materials.f.mm", { mm }) }))}
        value={values.plank_w}
        onPick={(v) => set({ plank_w: v })}
        otherOn={values.plank_w === OTHER}
        onOther={() => set({ plank_w: OTHER })}
      />
      {values.plank_w === OTHER && (
        <Input themed label={t("seller.materials.f.plank_w_custom")} type="number" min={PLANK_MIN_MM} max={PLANK_MAX_MM} step="any"
          value={values.plank_w_mm ?? ""} onChange={(e) => set({ plank_w_mm: e.target.value })} />
      )}
      <Chips
        label={t("seller.materials.f.planks")}
        options={PLANK_COUNTS.map((n) => ({ value: String(n), text: String(n) }))}
        value={values.planks}
        onPick={(v) => set({ planks: v })}
        otherOn={values.planks === OTHER}
        onOther={() => set({ planks: OTHER })}
      />
      {values.planks === OTHER && (
        <Input themed label={t("seller.materials.f.planks_custom")} type="number" min={1} max={PLANKS_MAX} step={1}
          value={values.planks_n ?? ""} onChange={(e) => set({ planks_n: e.target.value })} />
      )}
      {field.hintKey && <p className="text-xs text-ink-muted">{t(field.hintKey)}</p>}
      {given && (
        <p role="status" className={`text-xs font-semibold ${face ? "text-ink" : aspect == null ? "text-ink-muted" : "text-red-500"}`}>
          {face
            ? t("seller.materials.face_result", { w: Math.round(face[0] / 10), h: Math.round(face[1] / 10) })
            : aspect == null ? t("seller.materials.face_need_photo") : t("seller.materials.face_bad")}
        </p>
      )}
    </div>
  );
}

/** The fields of `next` that differ from the saved row (only those go in a PATCH). An emptied
 *  optional field ("") is sent only when the row has a value to clear. */
function changedFields(m: SellerMaterial, next: SellerMaterialFields): SellerMaterialFields {
  const out: SellerMaterialFields = {};
  for (const [k, v] of Object.entries(next) as [keyof SellerMaterialFields, string | number][]) {
    const saved = (m as unknown as Record<string, unknown>)[k] ?? "";
    if (v !== saved) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/**
 * Add a shop's material (first pick the kind: a finish, an electrical product, a plumbing part, a radiator or a
 * building material), or edit one. The fields come
 * from the kind (materialKinds.ts). A new row waits for an admin; an approved row keeps its
 * photo, and a price or property change sends it back to review (the server decides).
 */
export function SellerMaterialFormDialog({ open, onOpenChange, material }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  material?: SellerMaterial | null;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const editing = !!material;
  const [kind, setKind] = useState<MaterialKind | null>(material ? materialKind(material.category) ?? null : null);
  const [values, setValues] = useState<FieldValues>(() => (kind ? initialValues(kind, material) : {}));
  const [name, setName] = useState(material?.name ?? "");
  const [price, setPrice] = useState(material ? String(material.price_uzs) : "");
  const [file, setFile] = useState<File | null>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const [error, setError] = useState<FormError>(null);
  const [done, setDone] = useState(false);
  const approved = material?.status === "approved";

  // The photo's shape: a board's real size follows it.
  useEffect(() => {
    let live = true;
    setAspect(null);
    const load = file ? fileAspect(file) : material?.image_url ? urlAspect(material.image_url) : Promise.resolve(null);
    load.then((a) => { if (live) setAspect(a); });
    return () => { live = false; };
  }, [file, material?.image_url]);

  const priceNum = Number(price);
  const priceOk = Number.isInteger(priceNum) && priceNum >= MIN_PRICE && priceNum <= MAX_PRICE;
  const read = kind ? readFields(kind, values, { editing, aspect }) : { ok: false as const };
  const complete = !!kind && read.ok && !!name.trim() && priceOk && (editing || !!file || !kind.photoRequired);

  const save = useMutation({
    mutationFn: () => {
      if (!kind || !read.ok) throw new Error("incomplete");
      if (!material) {
        return addMyMaterial(file, { category: kind.category, name: name.trim(), priceUzs: priceNum, ...read.fields });
      }
      return updateMyMaterial(material.id, {
        ...(name.trim() !== material.name ? { name: name.trim() } : {}),
        ...(priceNum !== material.price_uzs ? { priceUzs: priceNum } : {}),
        ...changedFields(material, read.fields),
      }, file);
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: MATERIALS_KEY });
      // Still live after an edit (a name-only change): just close. Anything waiting for review: say so.
      if (editing && saved.status === "approved") onOpenChange(false);
      else setDone(true);
    },
    onError: (err) => setError(requestError(err, "seller.materials.save_failed")),
  });

  const title = editing ? t("seller.materials.form_edit") : kind ? t(kind.addKey) : t("seller.materials.form_new");

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={kind ? t(kind.hintKey) : t("seller.materials.pick_kind")} themed>
      {done ? (
        <div className="space-y-4">
          <p role="status" className="text-sm text-ink">{t("seller.materials.saved")}</p>
          <div className="flex justify-end">
            <Button type="button" onClick={() => onOpenChange(false)}>{t("seller.materials.close")}</Button>
          </div>
        </div>
      ) : !kind ? (
        <div className="space-y-4">
          {KIND_GROUPS.map((g) => (
            <section key={g} aria-labelledby={`kind-group-${g}`} className="space-y-2">
              <h3 id={`kind-group-${g}`} className="text-xs font-bold uppercase tracking-wide text-ink-muted">{t(`seller.materials.group.${g}` as TKey)}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {MATERIAL_KINDS.filter((k) => k.group === g).map((k) => (
                  <button key={k.category} type="button" onClick={() => { setKind(k); setValues({}); }}
                    className="flex items-center gap-2 sm:gap-3 sm:flex-col sm:items-start min-h-[56px] rounded-2xl border border-line bg-card-soft p-2.5 sm:p-3 text-left hover:border-brand">
                    <k.icon size={20} className="text-accent shrink-0" aria-hidden="true" />
                    <span className="min-w-0 break-words text-[13px] sm:text-sm font-bold leading-tight text-ink">{t(k.titleKey)}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (complete) save.mutate();
          }}
          className="space-y-4"
        >
          {approved ? (
            <p className="text-xs text-ink-muted">{t("seller.materials.image_locked")}</p>
          ) : (
            <div>
              <label htmlFor="mat-image" className="block text-sm font-medium text-ink mb-1.5">
                {t(kind.photoRequired ? "seller.materials.image" : "seller.materials.image_optional")}
              </label>
              <input id="mat-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs w-full" />
              <p className="text-xs text-ink-muted mt-1">{t(kind.photoHintKey)}</p>
            </div>
          )}

          <Input themed label={t("seller.materials.name")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t(kind.namePhKey)} maxLength={200} />
          {/* An enamel (ПФ-115…) is for metal and wood: the Studio's wall paint list leaves it out by its name. */}
          {kind.category === "boyoq" && name.trim() && !isWallPaint(name) && (
            <p role="note" className="text-xs text-warn">{t("seller.materials.enamel_note")}</p>
          )}
          <Input themed label={t(`seller.materials.price_label.${kind.per}` as TKey)} type="number" min={MIN_PRICE} max={MAX_PRICE} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="150000"
            error={price.trim() && !priceOk ? t("seller.materials.price_bad") : undefined} />

          {kind.fields.filter((f) => f.type !== "number" || !f.when || f.when(values)).map((f) => (
            <Field key={f.key} field={f} values={values} set={(p) => setValues((v) => ({ ...v, ...p }))} aspect={aspect} />
          ))}

          {approved && <p className="text-xs text-ink-muted">{t("seller.materials.recheck")}</p>}
          {material?.status === "rejected" && <p className="text-xs text-ink-muted">{t("seller.materials.resubmit")}</p>}
          {error && <p role="alert" className="text-sm text-red-500">{formErrorText(t, error)}</p>}

          <div className="flex justify-end gap-2 pt-2">
            {!editing && <Button type="button" variant="soft" onClick={() => setKind(null)}>{t("common.orqaga")}</Button>}
            <Button type="submit" disabled={!complete} loading={save.isPending}>{t("seller.materials.save")}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
