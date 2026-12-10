import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import { formatDecimal } from "@/lib/utils";
import {
  floorTouched, isWallUntouched, oldWallOf, safeHex, wallTouched,
  type FinishFloor, type FinishWall,
} from "@/lib/existingFinish";

const WALL_KINDS: FinishWall["kind"][] = ["paint", "oboy", "tile", "other"];
const FLOOR_KINDS: FinishFloor["type"][] = ["laminate", "parquet", "tile", "linoleum", "concrete"];

const CHIP = "h-11 px-3 rounded-full text-xs border transition-colors";
const chipState = (on: boolean) =>
  on ? "border-brand bg-brand/10 text-accent font-semibold" : "border-line text-ink-muted hover:border-brand/50";

/**
 * «Hozirgi holat» for one target of a picker (spec 2026-12-10): `target` is a wall id, 'ALL' or
 * 'floor'. When the room's old finish is known there, a chip brings it back (selected while no new
 * finish is picked), next to what the old finish is (swatch + kind) and «Boshqacha», which corrects
 * the detection by hand. Nothing when there is no old finish for the target.
 */
export function ExistingFinishCard({ target, className = "" }: { target: string; className?: string }) {
  const { t } = useTranslation();
  const ds = useRoomStore((s) => s.designState);
  const wallIds = useRoomStore((s) => s.geometry.walls);
  const setExistingFinish = useRoomStore((s) => s.setExistingFinish);
  const restore = useRoomStore((s) => s.restoreExistingFinish);
  const [editing, setEditing] = useState(false);
  // Another wall (or the floor) picked: its editor starts closed.
  useEffect(() => setEditing(false), [target]);

  const ef = ds.existingFinish;
  const isFloor = target === "floor";
  const oldWall = ef && !isFloor ? oldWallOf(ef, target) : undefined;
  const oldFloor = isFloor ? ef?.floor : undefined;
  if (!ef || (!oldWall && !oldFloor)) return null;

  const untouched = isFloor
    ? !floorTouched(ds)
    : target === "ALL"
      ? isWallUntouched(ds.wallCoverings.ALL) && wallIds.every((w) => !wallTouched(ds, w.id))
      : !wallTouched(ds, target);

  const color = (oldFloor ?? oldWall)!.color;
  const label = oldFloor
    ? t(`studio.existing_finish.floor.${oldFloor.type}`)
    : oldWall!.kind === "tile" && oldWall!.tileHeightMm != null
      ? t("studio.existing_finish.tile_to", { m: formatDecimal(oldWall!.tileHeightMm / 1000, 1) })
      : t(`studio.existing_finish.kind.${oldWall!.kind}`);

  /** A correction goes on this target's own key: fixing one wall leaves the room-wide reading alone. */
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
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={untouched} onClick={() => restore(target)}
          className={`${CHIP} ${chipState(untouched)}`}>
          {t("studio.existing_finish.current_state")}
        </button>
        <span className="flex items-center gap-1.5 text-xs text-ink-muted min-w-0">
          <span aria-hidden className="w-4 h-4 rounded-full border border-line shrink-0" style={{ backgroundColor: color }} />
          <span className="truncate">{label}</span>
        </span>
        <button type="button" aria-expanded={editing} onClick={() => setEditing((v) => !v)}
          className="h-11 px-2 text-xs text-accent hover:underline">
          {t("studio.existing_finish.other")}
        </button>
      </div>
      {editing && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {isFloor
            ? FLOOR_KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={oldFloor!.type === k} onClick={() => writeFloor({ type: k })}
                  className={`${CHIP} ${chipState(oldFloor!.type === k)}`}>
                  {t(`studio.existing_finish.floor.${k}`)}
                </button>
              ))
            : WALL_KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={oldWall!.kind === k} onClick={() => writeWall({ kind: k })}
                  className={`${CHIP} ${chipState(oldWall!.kind === k)}`}>
                  {t(`studio.existing_finish.kind.${k}`)}
                </button>
              ))}
          <input type="color" aria-label={t("studio.existing_finish.color")} value={safeHex(color)}
            onChange={(e) => (isFloor ? writeFloor({ color: e.target.value }) : writeWall({ color: e.target.value }))}
            className="w-11 h-11 rounded-full border border-line cursor-pointer bg-transparent" />
        </div>
      )}
    </div>
  );
}
