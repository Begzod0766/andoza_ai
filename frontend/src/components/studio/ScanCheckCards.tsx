import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import { answerScanCheck, type ScanCheck, type ScanCheckAnswer } from "@/lib/api/rooms";
import { applyCheckAnswer, CHECK_ANSWERS, checkKey, openChecks } from "@/lib/scanChecks";
import { wallNumber } from "@/lib/wallLabel";
import { formatDecimal } from "@/lib/utils";

const metres = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? formatDecimal(v, 1) : "?");

/**
 * One doubtful scan result: the owner's own frame of that wall (when the scan kept one), what looks
 * wrong in a line, and three answers. A tap saves the answer and applies it to the room.
 */
function CheckCard({ roomId, check, onAnswered }: { roomId: string; check: ScanCheck; onAnswered: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<ScanCheckAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const isWindow = check.code === "window_floor_to_ceiling";
  // Off the floor, as wide as the wall or up to the ceiling: a curtain over a narrower window?
  const curtain = isWindow && check.hint === "curtain";
  const wall = wallNumber(check.target.wall_id);
  const title = isWindow
    ? t(curtain ? "studio.scan_review.checks.window_curtain_title" : "studio.scan_review.checks.window_title",
      { wall, w: metres(check.values.width_m), h: metres(check.values.height_m) })
    : t("studio.scan_review.checks.tile_title", { wall });
  const question = t(curtain ? "studio.scan_review.checks.window_curtain_question"
    : isWindow ? "studio.scan_review.checks.window_question" : "studio.scan_review.checks.tile_question");

  const answer = async (a: ScanCheckAnswer) => {
    setBusy(a);
    setFailed(false);
    try {
      const res = await answerScanCheck(roomId, {
        code: check.code, wall_id: check.target.wall_id, element_id: check.target.element_id ?? null, answer: a,
      });
      applyCheckAnswer(useRoomStore.getState(), check, a, res.finish_analysis);
      onAnswered();
      void queryClient.invalidateQueries({ queryKey: ["room", roomId] });
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <li data-testid="scan-check" className="py-2.5">
      <div className="flex gap-3">
        {check.frame_url && (
          <img src={check.frame_url} alt={t("studio.scan_review.checks.frame_alt", { wall })}
            className="w-[88px] h-[66px] shrink-0 rounded-lg object-cover bg-[#F3F4F6]" />
        )}
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-semibold text-gray-900">{title}</p>
          <p className="text-[12px] text-gray-500">{question}</p>
        </div>
      </div>
      <div role="group" aria-label={question} className="flex gap-1.5 mt-2">
        {(CHECK_ANSWERS[check.code] ?? []).map((a) => (
          <button
            key={a}
            type="button"
            disabled={busy !== null}
            aria-busy={busy === a}
            onClick={() => void answer(a)}
            className="flex-1 h-11 rounded-lg bg-[#F3F4F6] text-[12px] font-bold text-gray-700 disabled:opacity-50"
          >
            {t(`studio.scan_review.checks.answer.${a}`)}
          </button>
        ))}
      </div>
      {failed && <p role="alert" className="mt-1 text-[12px] text-red-600">{t("studio.scan_review.checks.failed")}</p>}
    </li>
  );
}

/** «Tekshiring» at the top of the scan sheet: every open check of the scan (lib/scanChecks). */
export function ScanCheckCards({ roomId, checks }: { roomId: string; checks: readonly ScanCheck[] | null | undefined }) {
  const { t } = useTranslation();
  // Answered here: gone at once, before the room is read again.
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const open = openChecks(checks).filter((c) => !answered.has(checkKey(c)));
  if (open.length === 0) return null;
  return (
    <section aria-labelledby="scan-review-checks" data-testid="scan-review-checks" className="mb-2 -mx-1 px-3 pt-2 pb-1 rounded-2xl bg-amber-50">
      <h3 id="scan-review-checks" className="text-[13px] font-extrabold text-amber-800 uppercase tracking-wide">
        {t("studio.scan_review.checks.title")}
      </h3>
      <ul className="divide-y divide-amber-100">
        {open.map((c) => (
          <CheckCard key={checkKey(c)} roomId={roomId} check={c}
            onAnswered={() => setAnswered((s) => new Set(s).add(checkKey(c)))} />
        ))}
      </ul>
    </section>
  );
}
