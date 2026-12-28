import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/Input";
import type { SellerModel } from "@/lib/api";

const axes = ["footprint_w", "footprint_d", "height_cm"] as const;
type Axis = typeof axes[number];
export type Dimensions = Record<Axis, string>;
const labels = {
  footprint_w: "dokon.model.size_width",
  footprint_d: "dokon.model.size_depth",
  height_cm: "dokon.model.size_height",
} as const;

export function modelDimensions(model: Pick<SellerModel, Axis>): Dimensions {
  return {
    footprint_w: String(model.footprint_w ?? ""),
    footprint_d: String(model.footprint_d ?? ""),
    height_cm: String(model.height_cm ?? ""),
  };
}

// Store manual edits in file coordinates. A quarter turn is its own inverse for dimensions.
export function turnedDimensions(size: Dimensions, yaw: number): Dimensions {
  return yaw % 180 === 0 ? size : { ...size, footprint_w: size.footprint_d, footprint_d: size.footprint_w };
}

function cm(text: string, axis: Axis) {
  const value = text.trim().replace(",", ".");
  const n = Number(value);
  return /^\d+(?:\.\d{1,2})?$/.test(value) && n > 0 && n <= (axis === "height_cm" ? 1000 : 2000) ? n : null;
}

export function parseDimensions(size: Dimensions) {
  const w = cm(size.footprint_w, "footprint_w");
  const d = cm(size.footprint_d, "footprint_d");
  const h = cm(size.height_cm, "height_cm");
  return w && d && h ? { footprint_w: w, footprint_d: d, height_cm: h } : null;
}

export function ModelDimensions({ initial, value, onChange, required = false }: {
  required?: boolean;
  initial: Dimensions;
  value: Dimensions | null;
  onChange: (size: Dimensions | null) => void;
}) {
  const { t } = useTranslation();
  const [locked, setLocked] = useState(false);
  const size = value ?? initial;
  const base = parseDimensions(initial);
  const invalid = Boolean((required || value) && !parseDimensions(size));
  function change(axis: Axis, text: string) {
    const next = { ...size, [axis]: text };
    const n = cm(text, axis);
    if (locked && base && n) {
      for (const other of axes) {
        if (axis !== other) next[other] = String(Math.round(base[other] * n / base[axis] * 100) / 100);
      }
    }
    onChange(next);
  }
  return (
    <fieldset className="min-w-0 space-y-2 rounded-2xl border border-line p-3">
      <legend className="px-1 text-sm font-bold text-ink">{t("dokon.model.size_title")}</legend>
      <div className="grid grid-cols-1 min-[390px]:grid-cols-3 gap-2">
        {axes.map(axis => (
          <Input key={axis} themed label={t(labels[axis])} type="text" inputMode="decimal"
            placeholder="—" value={size[axis]} aria-invalid={invalid && cm(size[axis], axis) == null}
            className="min-w-0 aria-invalid:border-red-500" onChange={e => change(axis, e.target.value)} />
        ))}
      </div>
      {invalid && <p role="alert" className="text-xs text-red-500">{t("dokon.model.size_invalid")}</p>}
      {(base || value) && <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        {base && <label className="flex items-center gap-2 py-1.5 text-ink-muted">
          <input type="checkbox" checked={locked} onChange={e => setLocked(e.target.checked)} />
          {t("dokon.model.size_ratio")}
        </label>}
        {value && <button type="button" className="font-semibold text-accent py-1.5"
          onClick={() => { setLocked(false); onChange(null); }}>{t("dokon.model.size_reset")}</button>}
      </div>}
    </fieldset>
  );
}
