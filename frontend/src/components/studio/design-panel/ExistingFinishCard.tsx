import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import { floorTouched, isWallUntouched, oldWallOf, wallTouched } from "@/lib/existingFinish";
import { patternSwatch } from "@/lib/wallPattern";
import { ExistingFinishEditor, FINISH_CHIP, finishChipState, finishLabel, takesPattern } from "./ExistingFinishEditor";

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
  const swatch = oldWall?.pattern && takesPattern(oldWall.kind) ? patternSwatch(oldWall.color, oldWall.pattern) : undefined;
  const label = oldFloor ? finishLabel(t, { floor: oldFloor }) : finishLabel(t, { wall: oldWall! });

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={untouched} onClick={() => restore(target)}
          className={`${FINISH_CHIP} ${finishChipState(untouched)}`}>
          {t("studio.existing_finish.current_state")}
        </button>
        <span className="flex items-center gap-1.5 text-xs text-ink-muted min-w-0">
          <span aria-hidden className="w-4 h-4 rounded-full border border-line shrink-0" style={{ backgroundColor: color, backgroundImage: swatch }} />
          <span className="truncate">{label}</span>
        </span>
        <button type="button" aria-expanded={editing} onClick={() => setEditing((v) => !v)}
          className="h-11 px-2 text-xs text-accent hover:underline">
          {t("studio.existing_finish.other")}
        </button>
      </div>
      {editing && <ExistingFinishEditor target={target} className="mt-2" />}
    </div>
  );
}
