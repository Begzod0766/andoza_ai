import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { PanoramaViewer } from "@/components/studio/PanoramaViewer";
import type { Lens } from "@/lib/renderMedia";
import { floorCorner, levelPlan, validPlan } from "@/features/roomDraw/panorama";
import { areaMm2, dist, MIN_WALL_MM, type Pt } from "@/features/roomDraw/geometry";

const primary = "min-h-11 rounded-2xl bg-brand px-4 py-3 text-center font-semibold text-white disabled:opacity-50";

export default function Photo360Page() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lens = useRef<Lens | null>(null);
  const [file, setFile] = useState<File>();
  const [src, setSrc] = useState("");
  const [height, setHeight] = useState("150");
  const [points, setPoints] = useState<Pt[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!file) return;
    let live = true;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      if (Math.abs(img.width / img.height - 2) > 0.01 || img.width > 8192) setError(t("scan.photo360.invalid"));
      else setSrc(url);
    };
    img.onerror = () => { if (live) setError(t("scan.photo360.invalid")); };
    img.src = url;
    return () => { live = false; URL.revokeObjectURL(url); };
  }, [file, t]);

  const plan = levelPlan(points);
  const valid = validPlan(plan);
  function mark() {
    const view = lens.current?.view();
    const point = view && floorCorner(view.yaw, view.pitch, Number(height));
    if (!point || points.some(p => dist(p, point) < MIN_WALL_MM)) {
      setError(t("scan.photo360.aim"));
      return;
    }
    lens.current?.point(view);
    setPoints([...points, point]);
    setError("");
  }

  return (
    <main className="min-h-dvh bg-paper p-4 text-ink">
      <div className="mx-auto max-w-xl space-y-4 rounded-3xl bg-card p-4 shadow-panel">
        <h1 className="text-xl font-extrabold">{t("scan.photo360.title")}</h1>
        <p className="text-sm text-ink-muted">{t("scan.photo360.intro")}</p>
        <label className={primary + " relative block overflow-hidden focus-within:ring-2"}>
          {t("scan.photo360.choose")}
          <input type="file" accept="image/jpeg,image/png,image/webp"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={e => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setError(""); setSrc(""); setPoints([]);
              if (f.size > 20 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
                setFile(undefined); setError(t("scan.photo360.invalid")); return;
              }
              setFile(f);
            }} />
        </label>
        {src && <>
          <label className="flex items-center justify-between gap-2 text-sm">
            {t("scan.photo360.height")}
            <input type="number" inputMode="numeric" min={30} max={300} disabled={points.length > 0}
              className="w-24 rounded-xl border border-line bg-card-soft p-3" value={height}
              onChange={e => setHeight(e.target.value)} />
          </label>
          <p className="text-sm">{t("scan.photo360.guide")}</p>
          <div className="relative overflow-hidden rounded-2xl">
            <PanoramaViewer key={src} src={src} lens={lens} alt={t("scan.photo360.title")}
              className="h-[36dvh] min-h-52"
              pins={points.map(({ x, z }, i) => ({ id: String(i), name: String(i+1), position: [x, -Number(height)*10, z] }))}
              pick={id => {
                const p = points[Number(id)];
                if (p && lens.current) lens.current.point({ ...lens.current.view(), yaw: Math.atan2(-p.x, -p.z),
                  pitch: -Math.atan2(Number(height)*10, Math.hypot(p.x, p.z)) });
              }} />
            <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/60 px-2 text-xl text-white">+</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={primary + " flex-1"} disabled={points.length >= 16} onClick={mark}>
              {t("scan.photo360.mark")} ({points.length})
            </button>
            <button className="min-h-11 rounded-2xl bg-card-soft px-3 disabled:opacity-50" disabled={!points.length}
              onClick={() => { setPoints(points.slice(0,-1)); setError(""); }}>{t("scan.photo360.undo")}</button>
          </div>
          {points.length >= 3 && (valid ?
            <button className={primary + " w-full"} onClick={() => navigate("/scan/draw", { state: { panoramaPlan: plan }, replace: true })}>
              {t("scan.photo360.review")} · ≈ {(areaMm2(plan)/1e6).toFixed(1)} m²
            </button> : <p role="alert">{t("scan.photo360.planError")}</p>)}
        </>}
        {error && <p className="text-sm text-red-500" role="alert">{error}</p>}
        <Link className="block py-3 text-center font-semibold text-accent" to="/scan/draw" replace>
          {t("scan.photo360.draw")}
        </Link>
      </div>
    </main>
  );
}
