import { useTranslation } from "react-i18next";
import { useFurnitureFitWarnings } from "@/features/studio/fixtureClearance";
import { fitWords } from "@/features/studio/fitWords";
import { useFixtureName } from "@/hooks/useFixtureName";

/**
 * The placed pieces that do not fit where they stand (prod e2e 2026-11-18: a kitchen set 1 m through
 * the wall, no word said): out of the room, in a door's swing, a tall one before a window, or a made one as high as the room. A
 * warning only, nothing is moved.
 */
export function FurnitureFitWarnings() {
  const { t } = useTranslation();
  const named = useFixtureName();
  const warnings = useFurnitureFitWarnings();
  if (warnings.length === 0) return null;
  return (
    <div className="mb-2 space-y-1" data-testid="furniture-fit-warnings">
      {warnings.map((w) => (
        <p key={`${w.id} ${w.kind}`} role="alert" className="text-[11px] text-red-500">
          {fitWords(w, w.made ? w.name : named(w.name), t)}
        </p>
      ))}
    </div>
  );
}
