import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useRoomStore } from "@/store/roomStore";
import { formatDecimal } from "@/lib/utils";
import { oldWallOf, safeHex, type FinishFloor, type FinishWall } from "@/lib/existingFinish";

const WALL_KINDS: FinishWall["kind"][] = ["paint", "oboy", "tile", "other"];
const FLOOR_KINDS: FinishFloor["type"][] = ["laminate", "parquet", "tile", "linoleum", "concrete"];

export const FINISH_CHIP = "h-11 px-3 rounded-full text-xs border transition-colors";
export const finishChipState = (on: boolean) =>
  on ? "border-brand bg-brand/10 text-accent font-semibold" : "border-line text-ink-muted hover:border-brand/50";

/** An old finish in words: the floor type, the wall kind, or «Kafel 1.5 m gacha». */
export function finishLabel(t: TFunction, f: { floor: FinishFloor } | { wall: FinishWall }): string {
  if ("floor" in f) return t(`studio.existing_finish.floor.${f.floor.type}`);
  const w = f.wall;
  return w.kind === "tile" && w.tileHeightMm != null
    ? t("studio.existing_finish.tile_to", { m: formatDecimal(w.tileHeightMm / 1000, 1) })
    : t(`studio.existing_finish.kind.${w.kind}`);
}

/**
 * «Boshqacha»: corrects the detected old finish of `target` (a wall id, 'ALL' or 'floor') by hand —
 * kind chips and a colour. A wall's correction goes on its own key, so fixing one wall leaves the
 * room-wide reading alone. Nothing when there is no old finish for the target.
 */
export function ExistingFinishEditor({ target, className = "" }: { target: string; className?: string }) {
  const { t } = useTranslation();
  const ef = useRoomStore((s) => s.designState.existingFinish);
  const setExistingFinish = useRoomStore((s) => s.setExistingFinish);
  const isFloor = target === "floor";
  const oldWall = ef && !isFloor ? oldWallOf(ef, target) : undefined;
  const oldFloor = isFloor ? ef?.floor : undefined;
  if (!ef || (!oldWall && !oldFloor)) return null;
  const color = (oldFloor ?? oldWall)!.color;

  function writeWall(patch: Partial<FinishWall>) {
    const next: FinishWall = { ...oldWall!, ...patch };
    if (next.kind !== "tile") delete next.tileHeightMm;
    if (next.kind !== "oboy") delete next.accentColor;
    setExistingFinish({ ...ef!, walls: { ...ef!.walls, [target]: next } });
  }
  function writeFloor(patch: Partial<FinishFloor>) {
    setExistingFinish({ ...ef!, floor: { ...oldFloor!, ...patch } });
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {isFloor
        ? FLOOR_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={oldFloor!.type === k} onClick={() => writeFloor({ type: k })}
              className={`${FINISH_CHIP} ${finishChipState(oldFloor!.type === k)}`}>
              {t(`studio.existing_finish.floor.${k}`)}
            </button>
          ))
        : WALL_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={oldWall!.kind === k} onClick={() => writeWall({ kind: k })}
              className={`${FINISH_CHIP} ${finishChipState(oldWall!.kind === k)}`}>
              {t(`studio.existing_finish.kind.${k}`)}
            </button>
          ))}
      <input type="color" aria-label={t("studio.existing_finish.color")} value={safeHex(color)}
        onChange={(e) => (isFloor ? writeFloor({ color: e.target.value }) : writeWall({ color: e.target.value }))}
        className="w-11 h-11 rounded-full border border-line cursor-pointer bg-transparent" />
    </div>
  );
}
