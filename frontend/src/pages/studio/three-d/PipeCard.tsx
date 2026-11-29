import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Html } from "@react-three/drei";
import { useRoomStore } from "@/store/roomStore";
import type { DesignState } from "@/store/types";
import { intlLocale } from "@/i18n";
import { formatDecimal } from "@/lib/utils";
import { plumbingLayerShown } from "@/lib/plumbingStageOn";
import { roomRiser } from "@/lib/plumbingRuns";
import { withRailPoints } from "@/lib/towelRail";
import { withWasherPoints } from "@/lib/washer";
import { pipeOptions, type PipeDelta, type PipeHeight, type PipeJoin } from "@/lib/pipeOptions";
import { showToast } from "@/components/ui/Toast";
import { usePipeSelection, type PipeSel } from "@/features/studio/pipeSelection";
import { regrowPoints } from "./usePipeGrow";

const K = "studio.santexnika.pipe_card";
const MINUS = "−";
const sign = (x: number) => (x > 0 ? "+" : x < 0 ? MINUS : "");

/** A difference as the card and its toast say it: «+0.8 m quvur, +12 000 so'm», metres only without prices. */
export function pipeDeltaText(d: PipeDelta, t: TFunction): string {
  const uzs = d.uzs === null ? null : Math.round(d.uzs);
  if (d.m === 0 && uzs === 0) return t(`${K}.no_change`);
  const m = `${sign(d.m)}${formatDecimal(Math.abs(d.m), 1)}`;
  if (uzs === null || uzs === 0) return t(`${K}.delta_m`, { m });
  return t(`${K}.delta`, { m, sum: `${sign(uzs)}${Math.abs(uzs).toLocaleString(intlLocale())}` });
}

/** A saving is green, the rest neutral. */
const saves = (d: PipeDelta) => (d.uzs ?? d.m) < 0;

const pill = (on: boolean) =>
  `h-9 rounded-full border px-3 text-[12px] font-medium ${on ? "border-[#2E5BFF] bg-[#2E5BFF] text-white" : "border-black/15 text-[#111827]"}`;

function Delta({ d, id }: { d: PipeDelta; id: string }) {
  const { t } = useTranslation();
  return (
    <span data-testid={id} className={`text-[11px] ${saves(d) ? "text-[#16A34A]" : "text-[#6B7280]"}`}>
      {pipeDeltaText(d, t)}
    </span>
  );
}

const HEIGHTS = [["floor", "height_floor"], ["default", "height_20"], ["high", "height_1m"]] as const satisfies ReadonlyArray<readonly [PipeHeight, string]>;
const JOINS = [["tee", "tee"], ["collector", "collector"]] as const satisfies ReadonlyArray<readonly [PipeJoin, string]>;

/**
 * The card's content (spec 2026-11-24 § B): the pipe's kind and its group's length, the way round («Yo'l»),
 * and for water the trunk's height and the join, each choice not in force with what it changes in the
 * estimate. A pick is one `setDesignState` (one undo step, autosaved); the changed pipes grow again and a
 * toast repeats the difference. The card closes itself when its pipe is gone.
 */
export function PipeCardBody({ sel }: { sel: PipeSel }) {
  const { t } = useTranslation();
  const saved = useRoomStore((s) => s.plumbing);
  const towelRails = useRoomStore((s) => s.towelRails);
  const washers = useRoomStore((s) => s.washers);
  const geometry = useRoomStore((s) => s.geometry);
  const manualRiser = useRoomStore((s) => s.plumbingRiser);
  const ds = useRoomStore((s) => s.designState);
  const prices = useRoomStore((s) => s.plumbingPrices);
  // The points PlumbingPoints3D draws, rails' and machines' included.
  const points = useMemo(() => withWasherPoints(withRailPoints(saved, towelRails, geometry), washers, geometry), [saved, towelRails, washers, geometry]);
  const riser = useMemo(() => roomRiser(geometry, manualRiser), [geometry, manualRiser]);
  const opts = useMemo(() => pipeOptions({ geometry, riser, points, ds, sel, prices }), [geometry, riser, points, ds, sel, prices]);
  const close = () => usePipeSelection.getState().select(null);
  useEffect(() => { if (!opts) usePipeSelection.getState().select(null); }, [opts]);
  if (!opts) return null;

  const group = sel.group;
  const pick = (patch: Partial<DesignState>, d: PipeDelta) => {
    useRoomStore.getState().setDesignState(patch);
    regrowPoints(points.filter((p) => (group === "drain") === (p.kind === "drain")).map((p) => p.id));
    showToast({ title: pipeDeltaText(d, t) });
  };
  const way = opts.way;
  const onWay = () => {
    if (way.kind === "one_way_door" || way.kind === "none") return;
    // The spot the options chose: a tap on a node is moved 1 mm into a gap, or the pick would change nothing.
    if (way.kind === "other") { pick({ pipeAvoid: { ...ds.pipeAvoid, [group]: way.spot } }, way.delta); return; }
    const { [group]: _gone, ...rest } = ds.pipeAvoid ?? {};
    pick({ pipeAvoid: Object.keys(rest).length > 0 ? rest : undefined }, way.delta);
  };
  const title = `${t(`${K}.${opts.title}`)}${opts.wide ? " · Ø110" : ""} · ${formatDecimal(opts.lengthM, 1)} m`;

  return (
    <div className="flex flex-col gap-2 text-left" style={{ minWidth: 220, maxWidth: 300, whiteSpace: "normal" }}>
      <div className="flex items-center justify-between gap-2">
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#111827" }}>{title}</p>
        <button type="button" aria-label={t("common.yopish")} onClick={close}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[16px] leading-none text-[#6B7280]">✕</button>
      </div>
      {way.kind !== "none" && <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold text-[#6B7280]">{t(`${K}.way`)}</span>
        {way.kind === "one_way_door" ? (
          <span className="text-[11px] text-[#9CA3AF]">{t(`${K}.one_way_door`)}</span>
        ) : (
          <>
            <button type="button" onClick={onWay} className={`${pill(false)} self-start`}>
              {t(`${K}.${way.kind === "other" ? "other_way" : "way_back"}`)}
            </button>
            <Delta d={way.delta} id="delta-way" />
          </>
        )}
      </div>}
      {opts.height && (
        <ChipRow label={t(`${K}.height`)} name="height" items={HEIGHTS.map(([k, key]) => ({ k, text: t(`${K}.${key}`), d: opts.height![k] }))}
          onPick={(k, d) => pick({ waterTrunk: k === "default" ? undefined : (k as "floor" | "high") }, d)} />
      )}
      {opts.join && (
        <ChipRow label={t(`${K}.join`)} name="join" items={JOINS.map(([k, key]) => ({ k, text: t(`${K}.${key}`), d: opts.join![k] }))}
          onPick={(k, d) => pick({ waterScheme: k === "collector" ? "collector" : undefined }, d)} />
      )}
      {!prices && <span className="text-[11px] text-[#9CA3AF]">{t(`${K}.no_prices`)}</span>}
    </div>
  );
}

function ChipRow({ label, name, items, onPick }: {
  label: string; name: string;
  items: Array<{ k: string; text: string; d: PipeDelta | "current" }>;
  onPick: (k: string, d: PipeDelta) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold text-[#6B7280]">{label}</span>
      <div className="flex flex-wrap gap-1">
        {items.map(({ k, text, d }) => (
          <div key={k} className="flex flex-col items-center gap-0.5">
            <button type="button" aria-pressed={d === "current"} className={pill(d === "current")}
              onClick={() => d !== "current" && onPick(k, d)}>{text}</button>
            {d !== "current" && <Delta d={d} id={`delta-${name}-${k}`} />}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The card at the tapped spot of the selected pipe, as a rail's or machine's card floats over it (FixtureCard3D). */
export function PipeCard3D() {
  const rawSel = usePipeSelection((s) => s.sel);
  const layerOn = useRoomStore((s) => plumbingLayerShown(s) && s.showPipeRuns);
  // The card belongs to the pipe layer: with it off the selection goes too.
  useEffect(() => { if (rawSel && !layerOn) usePipeSelection.getState().select(null); }, [rawSel, layerOn]);
  const sel = layerOn ? rawSel : null;
  if (!sel) return null;
  return (
    <Html position={sel.world} center zIndexRange={[110, 0]} style={{ pointerEvents: "none" }}>
      <div
        // The hold-to-delete menu keeps off this card, as off a fixture's.
        data-hold-avoid=""
        onPointerDown={(e) => e.stopPropagation()}
        style={{ pointerEvents: "all", background: "white", borderRadius: 12, padding: "10px 12px", boxShadow: "0 6px 20px rgba(0,0,0,.18)" }}
      >
        <PipeCardBody sel={sel} />
      </div>
    </Html>
  );
}
