import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useRoomStore } from "@/store/roomStore";
import { formatDecimal } from "@/lib/utils";
import { oldWallOf, safeHex, type FinishCeiling, type FinishFloor, type FinishWall } from "@/lib/existingFinish";
import { WallPatternEditor } from "./WallPatternEditor";

const WALL_KINDS: FinishWall["kind"][] = ["paint", "oboy", "tile", "panel", "decor_plaster", "other"];
const FLOOR_KINDS: FinishFloor["type"][] = ["laminate", "parquet", "tile", "linoleum", "carpet", "concrete"];
const CEILING_KINDS: FinishCeiling["kind"][] = ["plain", "grid", "panels", "stretch", "other"];

export const FINISH_CHIP = "h-11 px-3 rounded-full text-xs border transition-colors";
export const finishChipState = (on: boolean) =>
  on ? "border-brand bg-brand/10 text-accent font-semibold" : "border-line text-ink-muted hover:border-brand/50";

/** A pattern is drawn (and edited) only on paint, panel and «other» walls. */
export const takesPattern = (kind: FinishWall["kind"]) => kind === "paint" || kind === "panel" || kind === "other";

/** An old finish in words: the floor type, the ceiling kind, the wall kind (with its pattern,
 *  «Bo'yoq · Chiziqlar»), or «Kafel 1.5 m gacha». */
export function finishLabel(
  t: TFunction, f: { floor: FinishFloor } | { wall: FinishWall } | { ceiling: FinishCeiling },
): string {
  if ("floor" in f) return t(`studio.existing_finish.floor.${f.floor.type}`);
  if ("ceiling" in f) {
    const kind = t(`studio.existing_finish.ceiling.${f.ceiling.kind}`);
    return f.ceiling.tiered ? `${kind} · ${t("studio.existing_finish.tiered")}` : kind;
  }
  const w = f.wall;
  if (w.kind === "tile" && w.tileHeightMm != null) {
    return t("studio.existing_finish.tile_to", { m: formatDecimal(w.tileHeightMm / 1000, 1) });
  }
  const kind = t(`studio.existing_finish.kind.${w.kind}`);
  const parts = [kind];
  if (w.pattern && takesPattern(w.kind)) parts.push(t(`studio.existing_finish.pattern.${w.pattern.type}`));
  if (w.mural) parts.push(t("studio.existing_finish.pattern.mural"));
  return parts.join(" · ");
}

/**
 * «Boshqacha»: corrects the detected old finish of `target` (a wall id, 'ALL', 'floor' or 'ceiling') by hand —
 * kind chips and a colour. A wall's correction goes on its own key, so fixing one wall leaves the
 * room-wide reading alone. Nothing when there is no old finish for the target.
 */
export function ExistingFinishEditor({ target, className = "" }: { target: string; className?: string }) {
  const { t } = useTranslation();
  const ef = useRoomStore((s) => s.designState.existingFinish);
  const setExistingFinish = useRoomStore((s) => s.setExistingFinish);
  const isFloor = target === "floor";
  const isCeiling = target === "ceiling";
  const oldWall = ef && !isFloor && !isCeiling ? oldWallOf(ef, target) : undefined;
  const oldFloor = isFloor ? ef?.floor : undefined;
  const oldCeiling = isCeiling ? ef?.ceiling : undefined;
  if (!ef || (!oldWall && !oldFloor && !oldCeiling)) return null;
  const color = (oldFloor ?? oldCeiling ?? oldWall)!.color;

  function writeWall(patch: Partial<FinishWall>) {
    const next: FinishWall = { ...oldWall!, ...patch };
    if (next.kind !== "tile") delete next.tileHeightMm;
    if (next.kind !== "oboy") delete next.accentColor;
    if (!takesPattern(next.kind) || !next.pattern) delete next.pattern;
    setExistingFinish({ ...ef!, walls: { ...ef!.walls, [target]: next } });
  }
  function writeFloor(patch: Partial<FinishFloor>) {
    setExistingFinish({ ...ef!, floor: { ...oldFloor!, ...patch } });
  }
  function writeCeiling(patch: Partial<FinishCeiling>) {
    setExistingFinish({ ...ef!, ceiling: { ...oldCeiling!, ...patch } });
  }
  const writeColor = (c: string) =>
    isFloor ? writeFloor({ color: c }) : isCeiling ? writeCeiling({ color: c }) : writeWall({ color: c });

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {isFloor
        ? FLOOR_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={oldFloor!.type === k} onClick={() => writeFloor({ type: k })}
              className={`${FINISH_CHIP} ${finishChipState(oldFloor!.type === k)}`}>
              {t(`studio.existing_finish.floor.${k}`)}
            </button>
          ))
        : isCeiling
        ? CEILING_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={oldCeiling!.kind === k} onClick={() => writeCeiling({ kind: k })}
              className={`${FINISH_CHIP} ${finishChipState(oldCeiling!.kind === k)}`}>
              {t(`studio.existing_finish.ceiling.${k}`)}
            </button>
          ))
        : WALL_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={oldWall!.kind === k} onClick={() => writeWall({ kind: k })}
              className={`${FINISH_CHIP} ${finishChipState(oldWall!.kind === k)}`}>
              {t(`studio.existing_finish.kind.${k}`)}
            </button>
          ))}
      <input type="color" aria-label={t("studio.existing_finish.color")} value={safeHex(color)}
        onChange={(e) => writeColor(e.target.value)}
        className="w-11 h-11 rounded-full border border-line cursor-pointer bg-transparent" />
      {oldWall && takesPattern(oldWall.kind) && (
        <WallPatternEditor base={oldWall.color} pattern={oldWall.pattern}
          onChange={(p) => writeWall({ pattern: p })} />
      )}
    </div>
  );
}
