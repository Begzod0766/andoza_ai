import { lazy, Suspense, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAppThemeAttribute } from "@/hooks/useAppThemeAttribute";
import { useWorkshopProject } from "@/features/mebel/useWorkshopProject";
import { scannedPart } from "@/features/mebel/export/scannedPart";
import { EdgeGlyph } from "@/features/mebel/ui/EdgeGlyph";
import { PartDrawing } from "@/features/mebel/ui/PartDrawing";
import { HoleTable } from "@/features/mebel/ui/HoleTable";
import { AssemblyDrawing } from "@/features/mebel/ui/AssemblyDrawing";
import { bandedEdges, formatMm, partName } from "@/features/mebel/ui/format";
import { leftEnd } from "@/features/mebel/ui/drillLayout";
import { PAPER } from "@/features/mebel/ui/paper";
import type { FurnitureProject, Part } from "@/features/mebel/engine";

// WebGL and three.js load only when the worker asks for the 3D view.
const CabinetView = lazy(() => import("@/features/mebel/three/CabinetView").then((m) => ({ default: m.CabinetView })));

/** A cabinet's label, or a free part's: what the part's label says it belongs to. */
function labelOf(project: FurnitureProject, cabinetId: string): string {
  return project.cabinets.find((c) => c.id === cabinetId)?.label
    ?? project.freeParts?.find((f) => f.id === cabinetId)?.label
    ?? "";
}

/**
 * /d/:token?p=<part id>&v=<fingerprint>&k=<what the part was> — what a part label's QR opens on the
 * worker's phone, with no account: that part's size, material, bands and holes.
 * Read only: no prices, no sheets, nothing to edit.
 */
export default function WorkshopPartPage() {
  const { t } = useTranslation();
  const { token = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const [show3d, setShow3d] = useState(false);
  // Outside the app shell: the page puts the chosen theme on <html> itself.
  useAppThemeAttribute();
  const w = useWorkshopProject(token);
  const partId = search.get("p");

  if (w.status === "loading") {
    return (
      <Shell>
        <div className="h-8 w-2/3 animate-pulse rounded-lg bg-card" />
        <div className="h-40 animate-pulse rounded-2xl bg-card" />
        <div className="h-56 animate-pulse rounded-2xl bg-card" />
      </Shell>
    );
  }
  if (w.status === "gone") {
    return <Shell><p role="alert" className="rounded-2xl border border-line bg-card p-4 text-sm text-ink">{t("mebel.workshop.gone")}</p></Shell>;
  }
  if (w.status === "broken") {
    return <Shell><p role="alert" className="rounded-2xl border border-line bg-card p-4 text-sm text-ink">{t("mebel.workshop.broken")}</p></Shell>;
  }
  if (w.status === "error" || !w.project || !w.result) {
    return (
      <Shell>
        <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-card p-4">
          <p className="text-sm text-ink">{t("mebel.workshop.load_failed")}</p>
          <button type="button" onClick={w.retry}
            className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white">
            {t("mebel.workshop.retry")}
          </button>
        </div>
      </Shell>
    );
  }

  const { project, result } = w;
  const { part, changed, taken, gone } = scannedPart(result.parts, { id: partId, print: search.get("v"), key: search.get("k") });
  // Picking another part replaces ?p (no history entry per tap) and drops ?v and ?k:
  // what they say is about the scanned label only.
  const select = (id: string) => setSearch({ p: id }, { replace: true });
  const cabinetParts = part ? result.parts.filter((p) => p.cabinetId === part.cabinetId) : [];
  const isCabinet = (id: string) => project.cabinets.some((c) => c.id === id);

  return (
    <Shell>
      <header className="flex min-w-0 items-center gap-2">
        <h1 data-testid="workshop-name" className="min-w-0 flex-1 truncate text-lg font-bold text-ink">{w.name}</h1>
        <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-xs font-semibold text-ink-muted">
          {t("mebel.workshop.read_only")}
        </span>
      </header>

      {partId && !part && !taken && (
        <p role="status" className="rounded-2xl border border-line bg-card p-4 text-sm text-ink">{t("mebel.workshop.part_missing")}</p>
      )}
      {/* The label's number went to another part: never that part's sizes as if they were the label's. */}
      {partId && (taken || (part && part.id !== partId)) && (
        <div role="status" className="flex flex-col items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink">
          {taken && <p className="font-semibold">{t("mebel.workshop.number_taken", { id: partId })}</p>}
          <p>
            {part
              ? t("mebel.workshop.label_part_now", { name: partName(part.role, part.name), id: part.id })
              : gone && t("mebel.workshop.label_part_gone", { name: partName(gone) })}
          </p>
          {taken && (
            <button type="button" onClick={() => select(partId)}
              className="min-h-10 rounded-full border border-line bg-card px-4 text-sm font-semibold text-ink hover:bg-ink/10">
              {t("mebel.workshop.show_number", { id: partId })}
            </button>
          )}
        </div>
      )}
      {!partId && <p className="text-sm text-ink-muted">{t("mebel.workshop.pick_part")}</p>}

      {part && (
        <>
          {changed && (
            <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink">
              {t("mebel.workshop.changed")}
            </p>
          )}
          <PartCard part={part} cabinet={labelOf(project, part.cabinetId)} material={w.materialName(part)} />
          <section className="rounded-2xl border border-line bg-card p-3">
            <h2 className="mb-2 text-sm font-semibold text-ink">{t("mebel.workshop.holes")}</h2>
            {(part.holes?.length ?? 0) > 0 ? (
              <>
                <div className={`${PAPER} overflow-x-auto`}><PartDrawing part={part} /></div>
                <div className="mt-2 overflow-x-auto"><HoleTable part={part} /></div>
              </>
            ) : (
              <p className="text-sm text-ink-muted">{t("mebel.workshop.no_holes")}</p>
            )}
          </section>
          {isCabinet(part.cabinetId) && (show3d ? (
            <div className="h-72 overflow-hidden rounded-2xl border border-line">
              <Suspense fallback={<div className="h-full w-full animate-pulse bg-card" />}>
                <CabinetView parts={cabinetParts} selectedPartId={part.id} onSelect={select} />
              </Suspense>
            </div>
          ) : (
            <button type="button" onClick={() => setShow3d(true)}
              className="self-start rounded-full border border-line bg-card px-4 py-2 text-sm font-semibold text-ink hover:bg-ink/10">
              {t("mebel.workshop.view_3d")}
            </button>
          ))}
        </>
      )}

      <PartsList project={project} parts={result.parts} selectedId={part?.id ?? null} onSelect={select} />
    </Shell>
  );
}

/** The order's parts, grouped by cabinet (then free parts), each cabinet with its assembly drawing on demand. */
function PartsList({ project, parts, selectedId, onSelect }: {
  project: FurnitureProject; parts: Part[]; selectedId: string | null; onSelect(id: string): void;
}) {
  const { t } = useTranslation();
  const [assembly, setAssembly] = useState<Set<string>>(() => new Set());
  const groups = [
    ...project.cabinets.map((c) => ({ id: c.id, label: c.label, cabinet: true })),
    ...(project.freeParts ?? []).map((f) => ({ id: f.id, label: f.label, cabinet: false })),
  ].map((g) => ({ ...g, parts: parts.filter((p) => p.cabinetId === g.id) })).filter((g) => g.parts.length > 0);
  const toggle = (id: string) => setAssembly((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return (
    <section aria-label={t("mebel.workshop.other_parts")} className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-ink">{t("mebel.workshop.other_parts")}</h2>
      {groups.map((g) => (
        <div key={g.id} className="rounded-2xl border border-line bg-card p-3">
          <div className="mb-1 flex min-w-0 items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate text-sm font-bold text-ink">{g.label}</h3>
            {g.cabinet && (
              <button type="button" onClick={() => toggle(g.id)} aria-expanded={assembly.has(g.id)}
                className="shrink-0 rounded-full border border-line px-3 py-1 text-xs font-semibold text-ink hover:bg-ink/10">
                {t("mebel.workshop.assembly")}
              </button>
            )}
          </div>
          {assembly.has(g.id) && <div className={`${PAPER} mb-2`}><AssemblyDrawing label={g.label} parts={g.parts} /></div>}
          <ul className="flex flex-col">
            {g.parts.map((p) => (
              <li key={p.id}>
                <button type="button" data-testid="workshop-row" onClick={() => onSelect(p.id)}
                  aria-current={p.id === selectedId ? "true" : undefined}
                  className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-2 text-left text-sm ${p.id === selectedId ? "bg-accent/10 text-ink" : "text-ink hover:bg-ink/5"}`}>
                  <span className="w-14 shrink-0 truncate text-xs text-ink-muted">{p.id}</span>
                  <span className="min-w-0 flex-1 truncate">{partName(p.role, p.name)}</span>
                  <span className="shrink-0 tabular-nums text-ink-muted">{`${formatMm(p.finished.length)} × ${formatMm(p.finished.width)}`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-card-soft text-ink">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 py-4">{children}</div>
    </main>
  );
}

function PartCard({ part, cabinet, material }: { part: Part; cabinet: string; material: string }) {
  const { t } = useTranslation();
  return (
    <section data-testid="workshop-part" className="rounded-2xl border border-line bg-card p-4">
      <div className="flex min-w-0 items-baseline gap-2">
        <h2 className="min-w-0 flex-1 truncate text-base font-bold text-ink">{partName(part.role, part.name)}</h2>
        <span className="shrink-0 text-sm font-semibold text-ink-muted">{cabinet}</span>
      </div>
      <p className="mt-1 text-xs text-ink-muted">{part.id}</p>
      <p className="mt-2 text-2xl font-bold tabular-nums text-ink">
        {`${formatMm(part.finished.length)} × ${formatMm(part.finished.width)} × ${formatMm(part.thickness)}`}
        <span className="ml-1 text-sm font-normal text-ink-muted">{t("mebel.mm")}</span>
      </p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-ink-muted">{t("mebel.col.material")}</dt>
        <dd className="min-w-0 truncate text-ink">{material}</dd>
        <dt className="text-ink-muted">{t("mebel.col.grain")}</dt>
        <dd className="text-ink">{t(`mebel.grain.${part.grain}`)}</dd>
        <dt className="text-ink-muted">{t("mebel.col.band")}</dt>
        <dd className="flex items-center gap-2 text-ink">
          <EdgeGlyph edges={part.edges} left={leftEnd(part.role)} />
          <span className="tabular-nums">{bandedEdges(part.role, part.edges)}</span>
        </dd>
      </dl>
    </section>
  );
}
