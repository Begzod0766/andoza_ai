import { refreshCatalog } from "./refreshCatalog";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { pendingTotal, queueKinds } from "./queue";
import { PanelState } from "./PanelState";
import { FilterChip } from "./FilterChip";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import {
  approvePending,
  getPendingQueue,
  rejectPending,
  type ModerationTarget,
  type PendingMaterial,
} from "@/lib/api";
import type { TFunction } from "i18next";
import type { TKey } from "@/i18n";
import { intlLocale } from "@/i18n";
import { categoryLabel } from "./labels";
import { smetaLabel } from "./materialLabels";
import { SMETA_KEYS } from "@/lib/api/adminMaterials";
import { requestError, type FormError } from "@/lib/formError";

const KEY = ["admin", "moderation"] as const;

const USTA_TRADES: Record<string, TKey> = {
  elektrik: "dokon.mod.trade.elektrik",
  elektrik_loyihachi: "dokon.mod.trade.elektrik_loyihachi",
  santexnik: "dokon.mod.trade.santexnik",
  malyar: "dokon.mod.trade.malyar",
  oboy: "dokon.mod.trade.oboy",
  laminat: "dokon.mod.trade.laminat",
  brigada: "dokon.mod.trade.brigada",
};

/** A shop's ceiling materials (seller catalogue step 3). */
const CEILING_KINDS = ["natyajnoy", "gipsokarton", "profil", "led_lenta", "galtel"];
/** A shop's electrical products (seller catalogue step 4). */
const ELECTRICAL_KINDS = ["rozetka", "vyklyuchatel", "kabel", "shchit", "chiroq"];
/** A shop's plumbing parts (seller catalogue step 5). */
const PLUMBING_KINDS = ["smesitel", "sifon", "sochiq_quritgich", "boyler", "installyatsiya", "santex_qism"];
/** A shop's skirting boards and radiators (seller catalogue step 6). */
const PLINTH_RADIATOR_KINDS = ["plintus", "radiator"];
/** A shop's building materials (seller catalogue step 7). */
const BUILDING_KINDS = ["suvoq", "shpatlyovka", "grunt", "plitka_yelimi", "zatirka", "gidro_mastika", "gidro_lenta", "skinali", "styajka", "silikon"];

/** «Shop · Kafel · Glyanets · 60×60 sm · Pol · 150 000 so'm/m²» for a shop's tile or board. */
function materialLine(m: PendingMaterial, t: TFunction): string {
  const kind = ["plitka", "parket", "laminat", "boyoq", "eshik", "deraza", ...CEILING_KINDS, ...ELECTRICAL_KINDS, ...PLUMBING_KINDS, ...PLINTH_RADIATOR_KINDS, ...BUILDING_KINDS].includes(m.category)
    ? t(`dokon.mod.material.${m.category}` as TKey) : m.category;
  const price = m.price_uzs.toLocaleString(intlLocale());
  if (m.category === "eshik" || m.category === "deraza") {
    // A shop's door or window (2026-12-14), sold by the piece:
    // «… · Eshik · Porta · 800×2000 mm · Ko'chma · Kirish · 1 450 000 so'm/dona».
    const size = m.width_mm && m.height_mm ? t("dokon.mod.material.size_mm", { w: m.width_mm, h: m.height_mm }) : null;
    const details = m.category === "eshik"
      ? [m.door_kind ? t(`dokon.mod.material.door_${m.door_kind}` as TKey) : null,
         m.door_use ? t(`dokon.mod.material.use_${m.door_use}` as TKey) : null]
      : [m.window_opening ? t(`dokon.mod.material.window_${m.window_opening}` as TKey) : null,
         m.frame_material ? t(`dokon.mod.material.frame_${m.frame_material}` as TKey) : null,
         m.glazing ? t("dokon.mod.material.glazing", { n: m.glazing }) : null];
    return [m.store_name ?? "—", kind, m.brand, size, ...details, m.color_hex,
      t("dokon.mod.material.price_piece", { price })].filter(Boolean).join(" · ");
  }
  if (ELECTRICAL_KINDS.includes(m.category)) {
    // A shop's electrical product (2026-12-14): the line it prices (its variant), a cable's section
    // per metre, a panel's modules, by the piece.
    const variant = m.smeta_key ? smetaLabel(SMETA_KEYS, m.smeta_key, t) : null;
    const section = m.cable_mm2 != null ? t("dokon.mod.material.cable_mm2", { mm2: m.cable_mm2 }) : null;
    const modules = m.panel_modules != null ? t("dokon.mod.material.modules", { n: m.panel_modules }) : null;
    const priceText = m.category === "kabel" ? t("dokon.mod.material.price_metre", { price })
      : t("dokon.mod.material.price_piece", { price });
    return [m.store_name ?? "—", kind, variant, m.brand, m.color_hex, section, modules, priceText]
      .filter(Boolean).join(" · ");
  }
  if (BUILDING_KINDS.includes(m.category)) {
    // A shop's building material (2026-12-14), by the pack: «… · Suvoq · Knauf · 30 kg · 8.5 kg/m² · 95 000 so'm/qop».
    const pack = m.pack_qty != null && m.pack_unit
      ? `${m.pack_qty} ${t(`dokon.admin.unit.${m.pack_unit}` as TKey)}` : null;
    const consumption = m.consumption_m2 != null && m.pack_unit
      ? t("dokon.mod.material.consumption", { n: m.consumption_m2, unit: t(`dokon.admin.unit.${m.pack_unit}` as TKey) }) : null;
    const unit = t(`dokon.admin.unit.${m.unit ?? "dona"}` as TKey);
    return [m.store_name ?? "—", kind, m.brand, m.color_hex, pack, consumption,
      t("dokon.mod.material.price_unit", { price, unit })].filter(Boolean).join(" · ");
  }
  if (PLINTH_RADIATOR_KINDS.includes(m.category)) {
    // A shop's skirting board or radiator (2026-12-14), by the piece: its body; a plinth's height ×
    // thickness and length, a radiator's sections or panel size and heat output.
    const body = m.body_material ? t(`dokon.mod.material.body_${m.body_material}` as TKey) : null;
    const size = m.width_mm && m.height_mm
      ? (m.category === "plintus" ? t("dokon.mod.material.plinth_size", { h: m.height_mm, w: m.width_mm })
        : t("dokon.mod.material.size_mm", { w: m.width_mm, h: m.height_mm }))
      : null;
    const length = m.pack_unit === "m" && m.pack_qty != null ? `${m.pack_qty} m` : null;
    const sections = m.sections != null ? t("dokon.mod.material.sections", { n: m.sections }) : null;
    const heat = m.heat_w != null ? t("dokon.mod.material.heat_w", { n: m.heat_w }) : null;
    return [m.store_name ?? "—", kind, body, m.brand, m.color_hex, size, length, sections, heat,
      t("dokon.mod.material.price_piece", { price })].filter(Boolean).join(" · ");
  }
  if (PLUMBING_KINDS.includes(m.category)) {
    // A shop's plumbing part (2026-12-14), by the piece: the line it prices (its variant), a rail's
    // size, a heater's tank.
    const variant = m.smeta_key && m.smeta_key !== m.category ? smetaLabel(SMETA_KEYS, m.smeta_key, t) : null;
    const size = m.width_mm && m.height_mm ? t("dokon.mod.material.size_mm", { w: m.width_mm, h: m.height_mm }) : null;
    const tank = m.volume_l != null ? t("dokon.mod.material.volume_l", { n: m.volume_l }) : null;
    return [m.store_name ?? "—", kind, variant, m.brand, m.color_hex, size, tank, t("dokon.mod.material.price_piece", { price })]
      .filter(Boolean).join(" · ");
  }
  if (CEILING_KINDS.includes(m.category)) {
    // A shop's ceiling material (2026-12-14): film per m² with its gloss and colour, a board by the
    // sheet with its size, a profile / strip / cornice by the piece with its length.
    const finish = m.category === "natyajnoy" && (m.finish === "glossy" || m.finish === "matte")
      ? t(`dokon.mod.material.film_${m.finish}` as TKey) : null;
    const size = m.width_mm && m.height_mm ? t("dokon.mod.material.size_mm", { w: m.width_mm, h: m.height_mm }) : null;
    const thickness = m.thickness_mm != null ? t("dokon.mod.material.thickness", { mm: m.thickness_mm }) : null;
    const length = m.pack_unit === "m" && m.pack_qty != null ? `${m.pack_qty} m` : null;
    const priceText = m.category === "natyajnoy" ? t("dokon.mod.material.price_m2", { price })
      : m.category === "gipsokarton" ? t("dokon.mod.material.price_sheet", { price })
      : t("dokon.mod.material.price_piece", { price });
    return [m.store_name ?? "—", kind, m.brand, m.color_hex, finish, size, thickness, length, priceText]
      .filter(Boolean).join(" · ");
  }
  if (m.category === "boyoq") {
    // A shop's paint (2026-12-14), sold by the can: «… · Polisan · #F5F0E8 · Yarim mat · 14 kg · 6 m²/kg · 99 000 so'm/banka».
    const measure = m.pack_unit === "kg" ? "kg" : t("dokon.mod.material.litr");
    return [
      m.store_name ?? "—",
      kind,
      m.brand,
      m.color_hex,
      m.finish ? t(`dokon.mod.material.paint_${m.finish}`) : null,
      m.pack_qty != null ? `${m.pack_qty} ${measure}` : null,
      m.coverage_m2 != null ? `${m.coverage_m2} m²/${measure}` : null,
      t("dokon.mod.material.price_can", { price }),
    ].filter(Boolean).join(" · ");
  }
  return [
    m.store_name ?? "—",
    kind,
    m.finish === "glossy" || m.finish === "matte" ? t(`dokon.mod.material.finish_${m.finish}`) : null,
    m.tile_w_mm && m.tile_h_mm ? t("dokon.mod.material.size", { w: m.tile_w_mm / 10, h: m.tile_h_mm / 10 }) : null,
    m.surface ? t(`dokon.mod.material.surface_${m.surface}`) : null,
    m.thickness_mm != null ? t("dokon.mod.material.thickness", { mm: m.thickness_mm }) : null,
    m.face_w_mm && m.face_h_mm ? t("dokon.mod.material.face", { w: Math.round(m.face_w_mm / 10), h: Math.round(m.face_h_mm / 10) }) : null,
    t("dokon.mod.material.price_m2", { price }),
  ].filter(Boolean).join(" · ");
}

/** What sellers have submitted and is waiting for a decision: shop applications,
 *  craftsman (usta) applications and uploaded 3D models and shops' wallpapers. Approving makes it live; rejecting needs a reason the
 *  seller will see. */
export function ModerationQueue({ onError }: { onError: (msg: FormError) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queue = useQuery({ queryKey: KEY, queryFn: getPendingQueue, staleTime: 15_000 });
  const [rejecting, setRejecting] = useState<{ target: ModerationTarget; id: string; label: string } | null>(null);
  const [note, setNote] = useState("");

  const done = () => {
    onError(null);
    // Everything under ["admin"]: this queue (KEY) and the shop / model lists
    // whose active flags the decision just changed. Once is enough; listing
    // KEY separately as well fetched the queue twice.
    queryClient.invalidateQueries({ queryKey: ["admin"] });
    // The admin wallpaper library (WallpaperSection) lists every status.
    queryClient.invalidateQueries({ queryKey: ["wallpapers"] });
    refreshCatalog(queryClient, "review");
  };

  const approve = useMutation({
    mutationFn: (v: { target: ModerationTarget; id: string }) => approvePending(v.target, v.id),
    onSuccess: done,
    onError: (err) => onError(requestError(err, "dokon.mod.approve_failed")),
  });
  const reject = useMutation({
    mutationFn: () => rejectPending(rejecting!.target, rejecting!.id, note.trim()),
    onSuccess: () => {
      setRejecting(null);
      setNote("");
      done();
    },
    onError: (err) => onError(requestError(err, "dokon.mod.reject_failed")),
  });

  const [kind, setKind] = useState<ModerationTarget | "all">("all");
  const [search, setSearch] = useState("");
  const needle = search.trim().toLocaleLowerCase();
  const match = (target: ModerationTarget, ...fields: (string | null | undefined)[]) =>
    (kind === "all" || kind === target) && fields.join(" ").toLocaleLowerCase().includes(needle);
  const stores = queue.data?.stores.filter(s => match("stores", s.name, s.district, s.phone, s.telegram)) ?? [];
  const models = queue.data?.furniture.filter(m => match("furniture", m.name_uz, m.store_name, m.category)) ?? [];
  const ustalar = queue.data?.ustalar?.filter(u => match("ustalar", u.name, u.phone, u.district, u.telegram, u.category)) ?? [];
  const wallpapers = queue.data?.wallpapers?.filter(w => match("wallpapers", w.name, w.store_name)) ?? [];
  const materials = queue.data?.materials?.filter(m => match("materials", m.name, m.store_name, m.brand)) ?? [];
  const shown = stores.length + models.length + ustalar.length + wallpapers.length + materials.length;
  const total = pendingTotal(queue.data);
  if (queue.isLoading) return <PanelState />;
  if (queue.isError) return <PanelState retry={() => void queue.refetch()} />;
  if (total === 0) return <PanelState message={t("workbench.queueEmpty")} />;

  return (
    <section className="space-y-3" aria-label={t("dokon.mod.aria")}>
      <h2 className="text-base font-semibold text-on-app">
        {t("dokon.mod.title")} <span className="ml-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-500">{total}</span>
      </h2>

      <div className="space-y-3 rounded-2xl border border-line bg-card p-3">
        <input type="search" aria-label={t("workbench.queueSearch")} placeholder={t("workbench.queueSearch")}
          className="h-11 w-full rounded-xl border border-line bg-card-soft px-3 text-sm text-ink placeholder:text-ink-muted"
          value={search} onChange={event => setSearch(event.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          <FilterChip pressed={kind === "all"} onClick={() => setKind("all")}>{t("workbench.all")} · {total}</FilterChip>
          {queueKinds.map(target => (
            <FilterChip key={target} pressed={kind === target} onClick={() => setKind(target)}>
              {t(`workbench.${target}`)} · {queue.data?.[target]?.length ?? 0}
            </FilterChip>
          ))}
          {(search || kind !== "all") && <button type="button" className="min-h-11 px-3 text-xs font-bold text-ink"
            onClick={() => { setKind("all"); setSearch(""); }}>{t("workbench.clear")}</button>}
        </div>
      </div>
      {shown === 0 && <PanelState message={t("workbench.empty")} />}

      {stores.map((s) => (
        <Card key={s.id} size="sm" className="flex flex-wrap items-center gap-2 sm:gap-3 [&>button]:min-h-11">
          <div className="min-w-0 basis-[calc(100%-4rem)] [overflow-wrap:anywhere] sm:flex-1">
            <p className="text-sm font-semibold text-ink">{s.name}</p>
            <p className="text-xs text-ink-muted">
              {t("dokon.mod.store_application")} · {[s.district, s.phone, s.telegram].filter(Boolean).join(" · ") || t("dokon.mod.no_info")}
            </p>
          </div>
          <Button size="sm" onClick={() => approve.mutate({ target: "stores", id: s.id })} disabled={approve.isPending}>{t("common.tasdiqlash")}</Button>
          <Button size="sm" variant="soft" disabled={approve.isPending} onClick={() => setRejecting({ target: "stores", id: s.id, label: s.name })}>{t("dokon.mod.reject")}</Button>
        </Card>
      ))}

      {ustalar.map((u) => (
        <Card key={u.id} size="sm" className="flex flex-wrap items-center gap-2 sm:gap-3 [&>button]:min-h-11">
          <div className="min-w-0 basis-[calc(100%-4rem)] [overflow-wrap:anywhere] sm:flex-1">
            <p className="text-sm font-semibold text-ink">{u.name}</p>
            <p className="text-xs text-ink-muted">
              {t("dokon.mod.usta_application")} · {[
                u.category in USTA_TRADES ? t(USTA_TRADES[u.category]) : u.category,
                u.district,
                u.phone,
                u.telegram,
                u.price_min != null || u.price_max != null
                  ? t("dokon.mod.price_range", { from: (u.price_min ?? 0).toLocaleString(intlLocale()), to: (u.price_max ?? 0).toLocaleString(intlLocale()) })
                  : null,
              ].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Button size="sm" onClick={() => approve.mutate({ target: "ustalar", id: u.id })} disabled={approve.isPending}>{t("common.tasdiqlash")}</Button>
          <Button size="sm" variant="soft" disabled={approve.isPending} onClick={() => setRejecting({ target: "ustalar", id: u.id, label: u.name })}>{t("dokon.mod.reject")}</Button>
        </Card>
      ))}

      {models.map((m) => (
        <Card key={m.id} size="sm" className="flex flex-wrap items-center gap-2 sm:gap-3 [&>button]:min-h-11">
          {m.thumbnail_url ? (
            <img loading="lazy" src={m.thumbnail_url} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover border border-line" />
          ) : (
            <div className="h-12 w-12 shrink-0 rounded-lg bg-card-soft flex items-center justify-center text-xs text-ink-muted">3D</div>
          )}
          <div className="min-w-0 basis-[calc(100%-4rem)] [overflow-wrap:anywhere] sm:flex-1">
            <p className="text-sm font-semibold text-ink">{m.name_uz}</p>
            <p className="text-xs text-ink-muted">
              {m.store_name ?? "—"} · {categoryLabel(m.category, t)}
              {m.price_uzs != null ? ` · ${t("common.price_som", { price: m.price_uzs.toLocaleString(intlLocale()) })}` : ""}
            </p>
            {m.glb_url && (
              <a href={m.glb_url} target="_blank" rel="noreferrer" className="text-xs text-brand underline">{t("dokon.mod.download")}</a>
            )}
          </div>
          <Button size="sm" onClick={() => approve.mutate({ target: "furniture", id: m.id })} disabled={approve.isPending}>{t("common.tasdiqlash")}</Button>
          <Button size="sm" variant="soft" disabled={approve.isPending} onClick={() => setRejecting({ target: "furniture", id: m.id, label: m.name_uz })}>{t("dokon.mod.reject")}</Button>
        </Card>
      ))}

      {wallpapers.map((w) => (
        <Card key={w.id} size="sm" className="flex flex-wrap items-center gap-2 sm:gap-3 [&>button]:min-h-11">
          <img loading="lazy" src={w.url} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover border border-line" />
          <div className="min-w-0 basis-[calc(100%-4rem)] [overflow-wrap:anywhere] sm:flex-1">
            <p className="text-sm font-semibold text-ink">{w.name}</p>
            <p className="text-xs text-ink-muted">
              {w.store_name ?? "—"}
              {w.price_uzs != null ? ` · ${t("seller.wallpapers.price_roll", { price: w.price_uzs.toLocaleString(intlLocale()) })}` : ""}
              {w.width_cm != null && w.total_length_m != null ? ` · ${t("seller.wallpapers.size", { w: w.width_cm, l: w.total_length_m })}` : ""}
            </p>
          </div>
          <Button size="sm" onClick={() => approve.mutate({ target: "wallpapers", id: w.id })} disabled={approve.isPending}>{t("common.tasdiqlash")}</Button>
          <Button size="sm" variant="soft" disabled={approve.isPending} onClick={() => setRejecting({ target: "wallpapers", id: w.id, label: w.name })}>{t("dokon.mod.reject")}</Button>
        </Card>
      ))}

      {materials.map((m) => (
        <Card key={m.id} size="sm" className="flex flex-wrap items-center gap-2 sm:gap-3 [&>button]:min-h-11">
          {m.image_url ? (
            <img loading="lazy" src={m.image_url} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover border border-line" />
          ) : (
            <div className="h-12 w-12 shrink-0 rounded-lg bg-card-soft" />
          )}
          <div className="min-w-0 basis-[calc(100%-4rem)] [overflow-wrap:anywhere] sm:flex-1">
            <p className="text-sm font-semibold text-ink">{m.name}</p>
            <p className="text-xs text-ink-muted">{materialLine(m, t)}</p>
          </div>
          <Button size="sm" onClick={() => approve.mutate({ target: "materials", id: m.id })} disabled={approve.isPending}>{t("common.tasdiqlash")}</Button>
          <Button size="sm" variant="soft" disabled={approve.isPending} onClick={() => setRejecting({ target: "materials", id: m.id, label: m.name })}>{t("dokon.mod.reject")}</Button>
        </Card>
      ))}

      <Dialog
        open={rejecting !== null}
        onOpenChange={(open) => { if (!open) { setRejecting(null); setNote(""); } }}
        title={t("dokon.mod.reason_title")}
        description={rejecting ? t("dokon.mod.reason_desc", { label: rejecting.label }) : undefined}
      >
        <form
          onSubmit={(e) => { e.preventDefault(); if (note.trim()) reject.mutate(); }}
          className="space-y-4"
        >
          <textarea
            aria-label={t("dokon.mod.reason_title")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            rows={3}
            autoFocus
            placeholder={t("dokon.mod.reason_ph")}
            className="w-full rounded-xl border border-line bg-card-soft px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-[#5B84F5]/70"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="soft" onClick={() => { setRejecting(null); setNote(""); }}>{t("common.bekor")}</Button>
            <Button type="submit" variant="danger" disabled={!note.trim()} loading={reject.isPending}>{t("dokon.mod.reject")}</Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
