import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { savePriceBook } from "@/lib/api";
import { EMPTY_PRICE_BOOK } from "@/features/mebel/engine";
import type { CatalogPrices, PriceBook } from "@/features/mebel/engine";
import { PriceInput } from "@/components/ui/PriceInput";
import { formatUZS } from "@/lib/utils";
import { formatBand } from "./format";

const MAX_MARKUP = 300; // percent, as the server allows
const EMPTY_SHEETS = EMPTY_PRICE_BOOK.sheets!;
const EMPTY_BANDS = EMPTY_PRICE_BOOK.bandPerMeter!;
const BANDS = ["0.4", "0.8", "1", "2"] as const;

/** The workshop's own prices, used in all its projects. A blank price falls back to the catalogue. */
export function PriceBookDialog({
  open, onOpenChange, priceBook, ready, usedMaterials, doorMdf = null, catalog,
}: {
  open: boolean
  /** The saved price book has loaded; until then saving would overwrite it with blanks. */
  ready: boolean
  onOpenChange(open: boolean): void
  priceBook: PriceBook
  /** The sheets and bands this project uses, each once, so their price can be set here. */
  usedMaterials: string[]
  /** The MDF its doors are ordered from: priced by the finished door's m², not by the sheet. */
  doorMdf?: string | null
  catalog: CatalogPrices
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PriceBook>(priceBook);
  // As typed: "12." is on its way to 12.5, and is no number yet.
  const [markup, setMarkup] = useState(String(priceBook.markupPercent));
  const save = useMutation({
    mutationFn: savePriceBook,
    onSuccess: (pb) => {
      queryClient.setQueryData(["mebel", "price-book"], pb);
      onOpenChange(false);
    },
  });
  // Each opening starts from the saved prices: not the ones from when the page
  // loaded, nor an edit that was cancelled; nor with the last one's failure on show.
  const { reset } = save;
  useEffect(() => {
    if (!open) return;
    setDraft(priceBook);
    setMarkup(String(priceBook.markupPercent));
    reset();
  }, [open, priceBook, reset]);

  const row = (label: string, value: number | null, onChange: (v: number | null) => void, hint?: string) => (
    <label key={label} className="flex items-center justify-between gap-3 text-sm">
      {/* whole, on two lines if need be: its end is what tells the price of what it is */}
      <span className="min-w-0 flex-1 break-words leading-snug text-balance">{label}</span>
      {/* text, not a number field: that one reads "650.000" as 650 */}
      <span className="w-32 shrink-0">
        <PriceInput themed inputSize="sm" className="rounded-xl bg-card text-right focus:bg-card" value={value == null ? "" : String(value)} placeholder={hint}
          onValueChange={(v) => onChange(v === "" ? null : Number(v))} />
      </span>
    </label>
  );

  const materialRow = (id: string, label: string, hint?: string) =>
    row(label, draft.materials[id] ?? null, (v) =>
      setDraft((d) => {
        const materials = { ...d.materials };
        if (v == null) delete materials[id]; else materials[id] = v;
        return { ...d, materials };
      }), hint);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-[80] max-h-[90vh] overflow-y-auto rounded-t-3xl bg-card p-6 text-ink sm:inset-0 sm:m-auto sm:h-fit sm:w-[min(92vw,520px)] sm:rounded-3xl">
          <Dialog.Title className="text-lg font-bold">{t("mebel.price_book")}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-ink-muted">{t("mebel.price_book_hint")}</Dialog.Description>

          <div className="mt-5 flex flex-col gap-2">
            {usedMaterials.length > 0 && <h3 className="text-xs font-semibold text-ink-muted">{t("mebel.pb.materials")}</h3>}
            {usedMaterials.map((id) => materialRow(id, catalog[id]?.name ?? id, catalog[id] ? formatUZS(catalog[id].price) : undefined))}
            {/* the catalogue's price is a sheet's: no hint of what a door's m² costs */}
            {doorMdf && (
              <>
                <h3 className="mt-3 text-xs font-semibold text-ink-muted">{t("mebel.pb.doors")}</h3>
                {materialRow(doorMdf, t("mebel.pb.door_m2", { name: catalog[doorMdf]?.name ?? doorMdf }))}
              </>
            )}

            {/* Used when no catalogue material is chosen, or it has no price. */}
            <h3 className="mt-3 text-xs font-semibold text-ink-muted">{t("mebel.pb.sheets")}</h3>
            {([["board16", t("mebel.pb.board", { t: 16 })], ["board18", t("mebel.pb.board", { t: 18 })],
              ["back", t("mebel.pb.back")], ["mdfM2", t("mebel.pb.mdf_m2")]] as const).map(([k, label]) =>
              row(label, draft.sheets?.[k] ?? null, (v) =>
                setDraft((d) => ({ ...d, sheets: { ...(d.sheets ?? EMPTY_SHEETS), [k]: v } }))))}

            <h3 className="mt-3 text-xs font-semibold text-ink-muted">{t("mebel.pb.bands")}</h3>
            {BANDS.map((k) =>
              row(t("mebel.pb.band", { t: formatBand(Number(k)) }), draft.bandPerMeter?.[k] ?? null, (v) =>
                setDraft((d) => ({ ...d, bandPerMeter: { ...(d.bandPerMeter ?? EMPTY_BANDS), [k]: v } }))))}

            <h3 className="mt-3 text-xs font-semibold text-ink-muted">{t("mebel.pb.work")}</h3>
            {row(t("mebel.pb.cut_per_sheet"), draft.cutPerSheet, (v) => setDraft((d) => ({ ...d, cutPerSheet: v })))}
            {BANDS.map((k) =>
              row(t("mebel.pb.banding", { t: formatBand(Number(k)) }), draft.bandingPerMeter[k] ?? null, (v) =>
                setDraft((d) => ({ ...d, bandingPerMeter: { ...d.bandingPerMeter, [k]: v } }))))}

            <h3 className="mt-3 text-xs font-semibold text-ink-muted">{t("mebel.pb.hardware")}</h3>
            {(["leg", "confirmat", "shelfPin", "nail", "hinge", "handle", "hanger"] as const).map((k) =>
              row(t(`mebel.bom.${k}`), draft.hardware[k], (v) => setDraft((d) => ({ ...d, hardware: { ...d.hardware, [k]: v } }))))}
            {row(t("mebel.pb.slide"), draft.hardware.slide ?? null, (v) => setDraft((d) => ({ ...d, hardware: { ...d.hardware, slide: v } })))}

            <div className="mt-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{t("mebel.pb.markup")}</span>
                <span className="w-32 shrink-0">
                  <PriceInput themed allowDecimal inputSize="sm" className="rounded-xl bg-card text-right focus:bg-card" value={markup}
                    onValueChange={(v) => {
                      const percent = Math.min(MAX_MARKUP, Number(v) || 0);
                      setMarkup(Number(v) > MAX_MARKUP ? String(MAX_MARKUP) : v);
                      setDraft((d) => ({ ...d, markupPercent: percent }));
                    }} />
                </span>
              </label>
            </div>
          </div>

          {save.isError && (
            <p role="alert" className="mt-4 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-500">{t("mebel.sync.price_save_failed")}</p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Dialog.Close className="rounded-full px-4 py-2 text-sm font-semibold text-ink-muted">{t("mebel.cancel")}</Dialog.Close>
            <button type="button" onClick={() => save.mutate(draft)} disabled={save.isPending || !ready}
              className="rounded-full bg-blue-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {t("mebel.save")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
