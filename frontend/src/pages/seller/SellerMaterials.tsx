import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Grid3x3, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { IconBubble, Panel } from "@/components/ui/Panel";
import { deleteMyMaterial, listMyMaterials, type SellerMaterial } from "@/lib/api";
import { intlLocale, type TKey } from "@/i18n";
import { type FormError, formErrorText, requestError } from "@/lib/formError";
import { StatusBadge } from "./StatusBadge";
import { materialKind, materialSummary, pricePer } from "./materialKinds";
import { MATERIALS_KEY, SellerMaterialFormDialog } from "./SellerMaterialFormDialog";

/** Whether a #RRGGBB colour is light (a dark icon reads on it). */
function isLight(hex: string): boolean {
  const n = parseInt(hex.replace("#", ""), 16);
  if (Number.isNaN(n)) return true;
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

/** The shop's materials (finishes, electrical, plumbing parts): list, add, edit, remove. New ones wait for an admin. */
export function SellerMaterials() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<SellerMaterial | null>(null);
  const [error, setError] = useState<FormError>(null);

  const query = useQuery({ queryKey: MATERIALS_KEY, queryFn: listMyMaterials });
  const items = query.data ?? [];

  const remove = useMutation({
    mutationFn: (m: SellerMaterial) => deleteMyMaterial(m.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: MATERIALS_KEY }),
    onError: (err) => setError(requestError(err, "seller.materials.remove_failed")),
  });

  return (
    <section className="space-y-3">
      <Panel className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <IconBubble tone="green" className="h-10 w-10 rounded-2xl"><Grid3x3 size={18} aria-hidden="true" /></IconBubble>
          <h2 className="text-base font-extrabold text-ink">
            {query.data ? t("seller.materials.title_count", { count: items.length }) : t("seller.materials.title")}
          </h2>
        </div>
        <Button size="sm" variant="accent" onClick={() => setAdding(true)}>{t("seller.materials.new")}</Button>
      </Panel>

      {error && <div role="alert" className="rounded-2xl bg-red-500/10 border border-red-500/30 text-red-500 text-sm font-medium px-4 py-2.5">{formErrorText(t, error)}</div>}

      {query.isLoading ? (
        <div className="h-40 rounded-3xl bg-card animate-pulse" />
      ) : items.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {items.map((m) => {
            const kind = materialKind(m.category);
            return (
              <Panel key={m.id} className="space-y-2.5 p-3">
                {m.image_url ? (
                  <img src={m.image_url} alt={m.name} className="w-full aspect-square rounded-2xl object-cover border border-line" />
                ) : m.color_hex ? (
                  // A paint, film or cornice without a photo: its colour; a socket, light, mixer
                  // or rail also its kind's icon (a white socket alone reads as an empty tile).
                  <div role="img" aria-label={m.color_hex} className="w-full aspect-square rounded-2xl border border-line flex items-center justify-center" style={{ backgroundColor: m.color_hex }}>
                    {kind && kind.group !== "finish" && (
                      <kind.icon aria-hidden className="w-12 h-12" strokeWidth={1.5} style={{ color: isLight(m.color_hex) ? "#3F4651" : "#F4F5F7" }} />
                    )}
                  </div>
                ) : kind ? (
                  // A board, profile or LED strip without a photo: its kind's icon.
                  <div aria-hidden className="w-full aspect-square rounded-2xl border border-line bg-card-soft flex items-center justify-center text-ink-muted">
                    <kind.icon className="w-12 h-12" strokeWidth={1.5} />
                  </div>
                ) : null}
                <div className="space-y-1">
                  <h4 className="font-bold text-ink text-sm leading-tight truncate" title={m.name}>{m.name}</h4>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="inline-flex items-center rounded-full border border-line px-2.5 py-0.5 text-[11px] font-bold text-ink-muted">
                      {kind ? t(kind.titleKey) : m.category}
                    </span>
                    <StatusBadge status={m.status} />
                  </div>
                  <p className="text-sm font-bold text-ink">{t(`seller.materials.price_per.${pricePer(m)}` as TKey, { price: m.price_uzs.toLocaleString(intlLocale()) })}</p>
                  <p className="text-xs text-ink-muted">{materialSummary(m, t)}</p>
                  {m.status === "rejected" && m.moderation_note && (
                    <p className="text-xs text-red-500">{t("seller.materials.reason", { note: m.moderation_note })}</p>
                  )}
                </div>
                <div className="flex items-center gap-1 pt-1">
                  {kind && (
                    <button onClick={() => setEditing(m)} disabled={remove.isPending} title={t("dokon.admin.tahrirlash")} aria-label={t("dokon.admin.tahrirlash")}
                      className="h-8 w-8 rounded-full border border-line bg-card-soft flex items-center justify-center text-ink-muted hover:text-accent disabled:opacity-50">
                      <Pencil size={14} />
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      setError(null);
                      if (await confirm({ title: t("seller.materials.delete_title", { name: m.name }), description: t("seller.materials.delete_desc"), destructive: true })) remove.mutate(m);
                    }}
                    disabled={remove.isPending} title={t("common.ochirish")} aria-label={t("common.ochirish")}
                    className="ml-auto h-8 w-8 rounded-full border border-line bg-card-soft flex items-center justify-center text-ink-muted hover:text-red-500 disabled:opacity-50">
                    <Trash2 size={14} />
                  </button>
                </div>
              </Panel>
            );
          })}
        </div>
      ) : (
        <Panel className="text-center py-8 px-4 space-y-2">
          <p className="text-sm font-bold text-ink">{t("seller.materials.none")}</p>
          <p className="text-xs text-ink-muted">{t("seller.materials.none_hint")}</p>
        </Panel>
      )}

      {adding && <SellerMaterialFormDialog open onOpenChange={setAdding} />}
      {editing && <SellerMaterialFormDialog key={editing.id} open material={editing} onOpenChange={(o) => { if (!o) setEditing(null); }} />}
    </section>
  );
}
