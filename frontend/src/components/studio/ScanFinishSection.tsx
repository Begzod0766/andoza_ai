import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import { ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/render";
import { uploadFinishPhotos, type FinishAnalysis, type RoomScan } from "@/lib/api/rooms";
import { downscaleToJpeg } from "@/lib/downscaleImage";
import { fromAnalysis, type ExistingFinish, type FinishCeiling, type FinishFloor, type FinishWall } from "@/lib/existingFinish";
import { wallNumber } from "@/lib/wallLabel";
import { ExistingFinishEditor, finishLabel, takesPattern } from "./design-panel/ExistingFinishEditor";
import { patternSwatch } from "@/lib/wallPattern";
import { scanLights } from "@/lib/scanLights";
import { nanoid } from "nanoid";

const MIN_PHOTOS = 3;
const MAX_PHOTOS = 6;
/** A «pending» analysis older than this is taken as lost: the photo step is offered again. */
const PENDING_WAIT_MS = 3 * 60_000;
const POLL_MS = 4000;

/** The analysis of a scan's frames is still running, started less than 3 min ago. */
function pendingSince(status: RoomScan["finish_status"], at: string | undefined): number | null {
  if (status !== "pending" || !at) return null;
  const t0 = Date.parse(at);
  return Number.isFinite(t0) && Date.now() - t0 < PENDING_WAIT_MS ? t0 : null;
}

/**
 * Auto-apply (spec 2026-12-10, "no extra step"): once the room is loaded, a finish analysis the
 * design has not taken yet (another `analyzed_at`) writes its confident items to existingFinish.
 * Keyed on `analyzed_at`, so the user's unticks and corrections are never undone by a reload or a
 * save, and a new analysis replaces the old reading.
 */
export function useApplyFinishAnalysis(scan: RoomScan | null | undefined, roomReady: boolean): void {
  const analysis = scan?.finish_analysis ?? null;
  const appliedAt = useRoomStore((s) => s.designState.existingFinish?.analyzedAt);
  useEffect(() => {
    if (!roomReady || !analysis || appliedAt === analysis.analyzed_at) return;
    const st = useRoomStore.getState();
    st.setExistingFinish(fromAnalysis(analysis));
    // The chandelier and spots the scan counted (spec 2026-12-19-scan-studio), in a room with no lights yet.
    if (st.lights.length === 0) {
      const lights = scanLights(analysis.lights, st.geometry, nanoid);
      if (lights.length) st.setScanLights(lights);
    }
  }, [roomReady, analysis, appliedAt]);
}

/** While the scan frames' analysis runs (pending, under 3 min old), the room is read again every 4 s. */
export function usePendingFinishPoll(roomId: string, scan: RoomScan | null | undefined): void {
  const queryClient = useQueryClient();
  const at = scan?.finish_status === "pending" ? scan.finish_status_at : undefined;
  useEffect(() => {
    const t0 = pendingSince("pending", at);
    if (t0 === null) return;
    const id = window.setInterval(() => {
      if (Date.now() - t0 >= PENDING_WAIT_MS) { window.clearInterval(id); return; }
      void queryClient.invalidateQueries({ queryKey: ["room", roomId] });
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [roomId, at, queryClient]);
}

function Swatch({ color, background }: { color: string; background?: string }) {
  return <span aria-hidden className="w-6 h-6 rounded-full border border-line shrink-0" style={{ backgroundColor: color, backgroundImage: background }} />;
}

/** One wall (or «Hamma devorlar»), the floor or the ceiling: ticked while it is in existingFinish. */
function FinishRow({ name, color, background, label, checked, onToggle, target }: {
  name: string; color: string; background?: string; label: string; checked: boolean; onToggle: (on: boolean) => void; target: string;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  return (
    <li className={`py-2 ${checked ? "" : "opacity-60"}`}>
      <div className="flex items-center gap-3">
        {/* The whole row (checkbox, swatch, name) is the 44 px tap target. */}
        <label className="flex-1 min-w-0 min-h-11 flex items-center gap-3 cursor-pointer">
          <input type="checkbox" aria-label={name} checked={checked} onChange={(e) => onToggle(e.target.checked)}
            className="w-5 h-5 shrink-0 accent-[#2E5BFF]" />
          <Swatch color={color} background={background} />
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-semibold text-ink truncate">{name}</span>
            <span className="block text-[12px] text-ink-muted truncate">{label}</span>
          </span>
        </label>
        <button type="button" aria-expanded={editing}
          onClick={() => { if (!checked) onToggle(true); setEditing((v) => !v); }}
          className="h-11 px-2 text-xs text-accent hover:underline">
          {t("studio.existing_finish.other")}
        </button>
      </div>
      {editing && checked && <ExistingFinishEditor target={target} className="mt-2 pl-8" />}
    </li>
  );
}

/** «Chiroqlar»: the chandeliers and spots the scan counted, ticked while they are in the room. */
function LightsRow({ analysis }: { analysis: FinishAnalysis }) {
  const { t } = useTranslation();
  const placed = useRoomStore((s) => s.lights.some((l) => l.fromScan));
  const chandeliers = Math.max(0, Math.round(analysis.lights?.chandeliers ?? 0));
  const spots = Math.max(0, Math.round(analysis.lights?.spots ?? 0));
  if (chandeliers + spots === 0) return null;
  const name = t("studio.scan_review.finish.lights");
  const parts = [
    ...(chandeliers ? [t("studio.scan_review.finish.chandeliers", { count: chandeliers })] : []),
    ...(spots ? [t("studio.scan_review.finish.spots", { count: spots })] : []),
  ];
  const toggle = (on: boolean) => {
    const st = useRoomStore.getState();
    st.setScanLights(on ? scanLights(analysis.lights, st.geometry, nanoid) : []);
  };
  return (
    <li data-testid="scan-finish-lights" className={`py-2 ${placed ? "" : "opacity-60"}`}>
      <label className="min-h-11 flex items-center gap-3 cursor-pointer">
        <input type="checkbox" aria-label={name} checked={placed} onChange={(e) => toggle(e.target.checked)}
          className="w-5 h-5 shrink-0 accent-[#2E5BFF]" />
        <span aria-hidden className="w-6 h-6 rounded-full border border-line shrink-0 flex items-center justify-center text-amber-500">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.4 1 2.5h6c0-1.1.4-1.9 1-2.5A6 6 0 0 0 12 3z" />
          </svg>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-semibold text-ink truncate">{name}</span>
          <span className="block text-[12px] text-ink-muted truncate">{parts.join(" · ")}</span>
        </span>
      </label>
    </li>
  );
}

function AnalysisRows({ analysis }: { analysis: FinishAnalysis }) {
  const { t } = useTranslation();
  const ef = useRoomStore((s) => s.designState.existingFinish);
  const setExistingFinish = useRoomStore((s) => s.setExistingFinish);

  const toggle = (key: string, on: boolean) => {
    const cur = useRoomStore.getState().designState.existingFinish;
    // Never null: an empty reading still records that this analysis was taken (auto-apply stays off).
    const next: ExistingFinish = cur ? { ...cur, walls: { ...cur.walls } } : { analyzedAt: analysis.analyzed_at, walls: {} };
    const surface = key === "floor" || key === "ceiling";
    const fresh = fromAnalysis(analysis, { walls: surface ? [] : [key], floor: key === "floor", ceiling: key === "ceiling" });
    if (key === "floor") {
      if (on && fresh.floor) next.floor = fresh.floor;
      else delete next.floor;
    } else if (key === "ceiling") {
      if (on && fresh.ceiling) next.ceiling = fresh.ceiling;
      else delete next.ceiling;
    } else if (on && fresh.walls[key]) next.walls[key] = fresh.walls[key];
    else delete next.walls[key];
    setExistingFinish(next);
  };

  const wallKeys = Object.keys(analysis.walls ?? {}).sort((a, b) => (a === "ALL" ? -1 : b === "ALL" ? 1 : 0));
  return (
    <ul className="divide-y divide-line">
      {wallKeys.map((key) => {
        const own = ef?.walls[key];
        const w: FinishWall = own ?? fromAnalysis(analysis, { walls: [key], floor: false }).walls[key];
        const name = key === "ALL"
          ? t("studio.scan_review.finish.all_walls")
          : t("studio.shared.wall_n", { id: wallNumber(key) });
        return (
          <FinishRow key={key} target={key} name={name} color={w.color} label={finishLabel(t, { wall: w })}
            background={w.pattern && takesPattern(w.kind) ? patternSwatch(w.color, w.pattern) : undefined}
            checked={!!own} onToggle={(on) => toggle(key, on)} />
        );
      })}
      {analysis.floor && (() => {
        const f: FinishFloor = ef?.floor ?? { type: analysis.floor.type, color: analysis.floor.color };
        return (
          <FinishRow target="floor" name={t("studio.scan_review.finish.floor")} color={f.color}
            label={finishLabel(t, { floor: f })} checked={!!ef?.floor} onToggle={(on) => toggle("floor", on)} />
        );
      })()}
      {analysis.ceiling && (() => {
        const c: FinishCeiling = ef?.ceiling
          ?? { kind: analysis.ceiling.kind, color: analysis.ceiling.color, ...(analysis.ceiling.tiered ? { tiered: true } : {}) };
        return (
          <FinishRow target="ceiling" name={t("studio.scan_review.finish.ceiling")} color={c.color}
            label={finishLabel(t, { ceiling: c })} checked={!!ef?.ceiling} onToggle={(on) => toggle("ceiling", on)} />
        );
      })()}
      <LightsRow analysis={analysis} />
    </ul>
  );
}

type Photo = { id: number; file: File; url: string | null };

const objectUrl = (f: File): string | null =>
  typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : null;
const revoke = (url: string | null) => { if (url && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url); };

/** No analysis yet: 3–6 photos of the room, picked one at a time or several at once. */
function PhotoStep({ roomId, onDone }: { roomId: string; onDone?: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextId = useRef(0);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => revoke(p.url)), []);

  const add = (files: FileList | null) => {
    if (!files?.length) return;
    const added = Array.from(files).map((file) => ({ id: nextId.current++, file, url: objectUrl(file) }));
    setPhotos((prev) => [...prev, ...added]);
    setError(null);
  };
  const remove = (id: number) => setPhotos((prev) => {
    revoke(prev.find((p) => p.id === id)?.url ?? null);
    return prev.filter((p) => p.id !== id);
  });

  const analyze = async () => {
    setBusy(true);
    setError(null);
    try {
      const blobs = await Promise.all(photos.map((p) => downscaleToJpeg(p.file)));
      await uploadFinishPhotos(roomId, blobs);
      await queryClient.invalidateQueries({ queryKey: ["room", roomId] });
      photos.forEach((p) => revoke(p.url));
      setPhotos([]);
      onDone?.();
    } catch (e) {
      setError(e instanceof ApiError && e.status === 429 ? errorMessage(e) : t("studio.scan_review.finish.failed"));
    } finally {
      setBusy(false);
    }
  };

  if (busy) return <p role="status" className="py-3 text-[13px] text-ink-muted">{t("studio.scan_review.finish.analyzing")}</p>;

  const n = photos.length;
  return (
    <div className="py-2">
      <p className="text-[13px] text-ink-muted">{t("studio.scan_review.finish.add_photos")}</p>
      {n > 0 && (
        <ul className="flex flex-wrap gap-2 mt-2">
          {photos.map((p) => (
            <li key={p.id} className="relative w-14 h-14 rounded-xl overflow-hidden bg-[#F3F4F6]">
              {p.url && <img src={p.url} alt="" className="w-full h-full object-cover" />}
              <button type="button" aria-label={t("studio.scan_review.finish.remove_photo")} onClick={() => remove(p.id)}
                className="absolute -top-0 -right-0 w-11 h-11 flex items-start justify-end p-1">
                <span aria-hidden className="w-5 h-5 rounded-full bg-black/60 text-white text-[12px] leading-5 text-center">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[12px] text-ink-muted">{t("studio.scan_review.finish.count", { n })}</p>
      {error && <p role="alert" className="mt-1 text-[13px] text-[#E5484D]">{error}</p>}
      <div className="flex gap-2 mt-2">
        <label className="flex-1 h-11 rounded-xl bg-[#F3F4F6] text-[14px] font-bold text-accent flex items-center justify-center cursor-pointer">
          {t("studio.scan_review.finish.pick")}
          <input type="file" accept="image/*" multiple className="sr-only"
            onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </label>
        <button type="button" onClick={analyze} disabled={n < MIN_PHOTOS || n > MAX_PHOTOS}
          className="flex-1 h-11 rounded-xl bg-[#2E5BFF] text-[14px] font-bold text-white disabled:opacity-40">
          {t("studio.scan_review.finish.analyze")}
        </button>
      </div>
    </div>
  );
}

/**
 * «Devor va pol» in the scan sheet (spec 2026-12-10): with an analysis, each wall (or «Hamma devorlar»)
 * and the floor, ticked while in existingFinish, «Boshqacha» to correct; while the scan frames are
 * being read, «Tahlil qilinmoqda…»; otherwise the 3–6 photo fallback.
 */
export function ScanFinishSection({ roomId, scan }: { roomId: string; scan: RoomScan }) {
  const { t } = useTranslation();
  const analysis = scan.finish_analysis ?? null;
  const t0 = analysis ? null : pendingSince(scan.finish_status, scan.finish_status_at);
  // Redo (spec: "a user can redo the analysis within the daily limit"): the same photo step.
  const [redo, setRedo] = useState(false);
  // Re-render when a pending analysis gets too old, so the photo step comes back.
  const [, setExpired] = useState(0);
  useEffect(() => {
    if (t0 === null) return;
    const id = window.setTimeout(() => setExpired((v) => v + 1), Math.max(0, t0 + PENDING_WAIT_MS - Date.now()) + 50);
    return () => window.clearTimeout(id);
  }, [t0]);

  return (
    <section aria-labelledby="scan-review-finish" className="mt-3">
      <h3 id="scan-review-finish" className="text-[13px] font-extrabold text-ink-muted uppercase tracking-wide">
        {t("studio.scan_review.finish.title")}
      </h3>
      {analysis
        ? <>
            <AnalysisRows analysis={analysis} />
            {redo
              ? <PhotoStep roomId={roomId} onDone={() => setRedo(false)} />
              : <button type="button" onClick={() => setRedo(true)}
                  className="mt-1 h-11 px-1 text-[14px] font-bold text-accent">
                  {t("studio.scan_review.finish.redo")}
                </button>}
          </>
        : t0 !== null
          ? <p role="status" className="py-3 text-[13px] text-ink-muted">{t("studio.scan_review.finish.analyzing")}</p>
          : <PhotoStep roomId={roomId} />}
    </section>
  );
}
