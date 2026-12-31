/** The settings the hardware makers' sheets ask for: slides, the groove, the grain of a drawer front, a door's side. */
import { useTranslation } from "react-i18next";
import { GROOVE_WIDTHS, grooveFor, SLIDE_NARROWER, SLIDE_TYPES, slideNarrower } from "@/features/mebel/engine";
import type { CabinetSpec, ConstructionDefaults } from "@/features/mebel/engine";
import { Select } from "./fields";
import { formatMm } from "./format";

interface Settings {
  d: ConstructionDefaults
  setDefaults(patch: (d: ConstructionDefaults) => ConstructionDefaults): void
}

/** Both columns of the settings: half a phone's width cuts these names before the number that tells them apart. */
const WHOLE_ROW = "col-span-2 flex flex-col gap-3";

/** Drawer slides and what they take of the cabinet's inside; a type brings its own number, which may be changed after. */
export function SlideFields({ d, setDefaults }: Settings) {
  const { t } = useTranslation();
  return (
    <div className={WHOLE_ROW}>
      <Select id="mebel-slide" label={t("mebel.slide.type")} value={d.slide.type}
        options={SLIDE_TYPES.map((v) => ({ value: v, label: t(`mebel.slide.types.${v}`) }))}
        onChange={(type) => setDefaults((x) => ({ ...x, slide: { type, narrower: slideNarrower(type) } }))} />
      <p className="-mt-1 text-xs text-ink-muted">{t("mebel.slide.hint")}</p>
      <Select id="mebel-slide-narrower" label={t("mebel.slide.narrower")} value={d.slide.narrower}
        options={SLIDE_NARROWER.map((v) => ({ value: v as number, label: `${v} ${t("mebel.mm")}` }))}
        onChange={(narrower) => setDefaults((x) => ({ ...x, slide: { ...x.slide, narrower } }))} />
    </div>
  );
}

/** The width of the groove an HDF back sits in. */
export function GrooveWidthField({ d, setDefaults }: Settings) {
  const { t } = useTranslation();
  const mm = (v: number) => `${formatMm(v)} ${t("mebel.mm")}`;
  return (
    <div className={WHOLE_ROW}>
      <Select id="mebel-groove" label={t("mebel.groove_width")} value={d.back.grooveWidth ?? 0}
        options={[
          { value: 0, label: `${t("mebel.groove_auto")} (${mm(grooveFor(d.back.thickness))})` },
          ...GROOVE_WIDTHS.map((v) => ({ value: v as number, label: mm(v) })),
        ]}
        onChange={(grooveWidth) => setDefaults((x) => ({ ...x, back: { ...x.back, grooveWidth } }))} />
    </div>
  );
}

/** Which way the grain runs on drawer fronts cut here. */
export function DrawerGrainField({ d, setDefaults }: Settings) {
  const { t } = useTranslation();
  return (
    <div className={WHOLE_ROW}>
      <Select id="mebel-drawer-grain" label={t("mebel.drawer_grain.label")} value={d.drawerGrain}
        options={(["vertical", "horizontal"] as const).map((v) => ({ value: v, label: t(`mebel.drawer_grain.${v}`) }))}
        onChange={(drawerGrain) => setDefaults((x) => ({ ...x, drawerGrain }))} />
    </div>
  );
}

/** The side a single door hangs on. */
export function HingeSideField({ cabinet, onChange }: { cabinet: CabinetSpec; onChange(side: "left" | "right"): void }) {
  const { t } = useTranslation();
  return (
    <Select id={`${cabinet.id}-hinge`} label={t("mebel.hinge_side.label")} value={cabinet.hinge === "right" ? "right" : "left"}
      options={(["left", "right"] as const).map((v) => ({ value: v, label: t(`mebel.hinge_side.${v}`) }))}
      onChange={onChange} />
  );
}
