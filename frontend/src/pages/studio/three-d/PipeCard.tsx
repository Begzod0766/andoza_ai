import { useDismissSwipe, MenuBackdrop } from "@/components/studio/StudioDismiss"
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useRoomStore } from "@/store/roomStore";
import type { DesignState } from "@/store/types";
import { currentLanguage, intlLocale } from "@/i18n";
import { formatDecimal } from "@/lib/utils";
import { plumbingLayerShown } from "@/lib/plumbingStageOn";
import { roomRiser } from "@/lib/plumbingRuns";
import { withRailPoints } from "@/lib/towelRail";
import { withWasherPoints } from "@/lib/washer";
import { pipeOptions, type PipeDelta, type PipeHeight, type PipeJoin } from "@/lib/pipeOptions";
import { showToast } from "@/components/ui/Toast";
import { usePipeSelection, type PipeSel } from "@/features/studio/pipeSelection";
import { regrowPoints } from "./usePipeGrow";
import { tapNote } from "@/lib/tapDebug";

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

/** More pipe yet cheaper: a floor trunk is not chased into the wall (spec § B). Said, or it reads as a slip. */
export const floorSavesChase = (d: PipeDelta | "current") => d !== "current" && d.m > 0 && d.uzs !== null && d.uzs < 0;

/** A saving is green, the rest neutral. */
const saves = (d: PipeDelta) => (d.uzs ?? d.m) < 0;

const pill = (on: boolean) =>
  `h-9 rounded-full border px-2 text-[12px] font-medium ${on ? "border-[#2E5BFF] bg-[#2E5BFF] text-white" : "border-black/15 text-[#111827]"}`;

/**
 * A choice's so'm difference as the card shows it under the choice (the owner, 2026-11-29: the metres and the
 * full sum were too much; the estimate has them): «+282 ming», «−1.2 mln» (ru «тыс.»/«млн», en «k»/«M»), the
 * rounding of formatUZSCompact. Under 1 000 so'm, or without prices, nothing.
 */
export function shortSum(uzs: number | null): string | null {
  if (uzs === null) return null;
  const abs = Math.abs(uzs);
  if (abs < 1000) return null;
  const thousands = Math.round(abs / 1000);
  const s = uzs > 0 ? "+" : MINUS;
  const lang = currentLanguage();
  if (thousands < 1000) return `${s}${thousands}${lang === "ru" ? " тыс." : lang === "en" ? "k" : " ming"}`;
  const mln = Math.round(abs / 100_000) / 10;
  const n = Number.isInteger(mln) ? mln.toFixed(0) : mln.toFixed(1);
  return lang === "ru" ? `${s}${n.replace(".", ",")} млн` : lang === "en" ? `${s}${n}M` : `${s}${n} mln`;
}

function Delta({ d, id }: { d: PipeDelta; id: string }) {
  const text = shortSum(d.uzs);
  if (!text) return null;
  return (
    <span data-testid={id} className={`text-[11px] ${saves(d) ? "text-[#16A34A]" : "text-[#6B7280]"}`}>
      {text}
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
  // The card the ✕ was pressed on is the one its click closes (phone QA #414 3a): iOS may hand the click over
  // late, after the next pipe's tap has opened a new card, and a late click closed that one. A click with no
  // press before it (a keyboard) closes the card on show.
  const pressedOn = useRef<PipeSel | null>(null);
  const close = () => {
    const target = pressedOn.current ?? sel;
    pressedOn.current = null;
    const closes = usePipeSelection.getState().sel === target;
    tapNote("card-x-click", closes ? "closes the card" : "late: another card is open, kept");
    if (closes) usePipeSelection.getState().select(null);
  };
  useEffect(() => { if (!opts) usePipeSelection.getState().select(null); }, [opts]);
  const swipe = useDismissSwipe(close)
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
  const title = `${t(`${K}.${opts.title}`)}${opts.wide ? " · Ø110" : ""} · ${t(`${K}.length`, { m: formatDecimal(opts.lengthM, 1) })}`;

  return (
    <div className="flex flex-col gap-2 text-left" style={{ whiteSpace: "normal" }}>
      <div {...swipe} className="flex touch-none items-center justify-between gap-2">
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#111827" }}>{title}</p>
        <button type="button" aria-label={t("common.yopish")} onPointerDown={() => { pressedOn.current = sel; tapNote("card-x-press", sel.key); }} onClick={close}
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
        <ChipRow label={t(`${K}.height`)} name="height" items={HEIGHTS.map(([k, key]) => {
            const d = opts.height![k];
            // ...and kept under «Polda» once picked: the pick is when it matters (phone QA 2026-11-29).
            const note = k === "floor" && (floorSavesChase(d) || (d === "current" && ds.pipesInWall !== false)) ? t(`${K}.floor_no_chase`) : undefined;
            return { k, text: t(`${K}.${key}`), d, note };
          })}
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
  items: Array<{ k: string; text: string; d: PipeDelta | "current"; note?: string }>;
  onPick: (k: string, d: PipeDelta) => void;
}) {
  // One even column per choice, its difference under it (phone QA 2026-11-29: wrapped chips sat ragged).
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold text-[#6B7280]">{label}</span>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map(({ k, text, d, note }) => (
          <div key={k} className="flex min-w-0 flex-col items-stretch gap-0.5 text-center">
            <button type="button" aria-pressed={d === "current"} className={pill(d === "current")}
              onClick={() => d !== "current" && onPick(k, d)}>{text}</button>
            {d !== "current" && <Delta d={d} id={`delta-${name}-${k}`} />}
            {note && <span data-testid={`note-${name}-${k}`} className="text-[10px] text-[#6B7280]">{note}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The card as a sheet at the bottom of the 3D (phone QA 2026-11-29): floating at the tapped spot, it covered the
 * very pipe it had lit up, and on a phone the stage list too. Docked, it leaves the pipe and its glow in view
 * and stays put while the camera turns. z 85: over the 3D's floating buttons (drei <Html>, z 83), under the
 * stage list while it is open (z 90).
 */
export const PIPE_SHEET_Z = 85;

export function PipeCardSheet() {
  const rawSel = usePipeSelection((s) => s.sel);
  const layerOn = useRoomStore((s) => plumbingLayerShown(s) && s.showPipeRuns);
  // The card belongs to the pipe layer: with it off the selection goes too.
  useEffect(() => { if (rawSel && !layerOn) usePipeSelection.getState().select(null); }, [rawSel, layerOn]);
  const sel = layerOn ? rawSel : null;
  if (!sel) return null;
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center" style={{ zIndex: PIPE_SHEET_Z }}>
      <MenuBackdrop close={() => usePipeSelection.getState().select(null)} />
      <div
        role="dialog"
        data-tapdebug-zone="pipe-card"
        // The hold-to-delete menu keeps off this card, as off a fixture's.
        data-hold-avoid=""
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto relative z-10 w-full max-w-[380px] overflow-y-auto"
        // touch-action stops at a scroll container, so the body's «manipulation» (#372) does not reach in here: without
        // its own, iOS held every tap in the card for a possible double tap, and the ✕'s click came late or never
        // while the next tap was swallowed (phone QA #414 3a).
        style={{ touchAction: "manipulation", maxHeight: "48vh", background: "white", borderRadius: 14, padding: "10px 12px", boxShadow: "0 6px 20px rgba(0,0,0,.18)" }}
      >
        <PipeCardBody sel={sel} />
      </div>
    </div>
  );
}
