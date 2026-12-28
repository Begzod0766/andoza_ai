import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { normText } from "./normTranslations";
import { FilterChip } from "./FilterChip";
import { PanelState } from "./PanelState";
import { intlLocale } from "@/i18n";
import { listAdminNormLog, listAdminNorms, resetAdminNorm, setAdminNorm, type AdminNorm } from "@/lib/api/adminNorms";
import { type FormError, requestError } from "@/lib/formError";

const fmt = (v: number) => v.toLocaleString(intlLocale(), { maximumFractionDigits: 4 });

/**
 * The prices in the estimate's three norm files (spec 2026-11-15): each number with its name, unit
 * and the file's own value; a changed one is marked and can be put back. Saved on leaving the field
 * or Enter; it reaches every estimate within a minute.
 */
export function NormsTab({ onError }: { onError: (message: FormError) => void }) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const norms = useQuery({ queryKey: ["admin-norms"], queryFn: listAdminNorms });
  const log = useQuery({ queryKey: ["admin-norms-log"], queryFn: () => listAdminNormLog(50) });

  const done = (n: AdminNorm) => {
    onError(null);
    qc.setQueryData<{ entries: AdminNorm[] }>(["admin-norms"], (old) =>
      old && { entries: old.entries.map((e) => (e.file === n.file && e.path === n.path ? n : e)) });
    void qc.invalidateQueries({ queryKey: ["admin-norms-log"] });
  };
  const save = useMutation({
    mutationFn: ({ e, value }: { e: AdminNorm; value: number }) => setAdminNorm(e.file, e.path, value),
    onSuccess: done,
    onError: (err) => onError(requestError(err, "dokon.admin.norms.save_failed")),
  });
  const reset = useMutation({
    mutationFn: (e: AdminNorm) => resetAdminNorm(e.file, e.path),
    onSuccess: done,
    onError: (err) => onError(requestError(err, "dokon.admin.norms.save_failed")),
  });

  const groups = useMemo(() => {
    const normalize = (value: string) => value.toLowerCase().replace(/[’‘ʻʼ'\x60]/g, "");
    const needle = normalize(q.trim());
    const out = new Map<string, AdminNorm[]>();
    for (const e of norms.data?.entries ?? []) {
      if (changedOnly && !e.overridden) continue;
      // Only localize presentation. Preserve the server's identity and keep
      // Uzbek catalog terms searchable in translated views.
      const label = normText(e.label, language);
      const group = normText(e.group, language);
      if (needle && ![label, group, e.label, e.group].some(term => normalize(term).includes(needle))) continue;
      const rows = out.get(group) ?? [];
      rows.push({ ...e, label, group, unit: normText(e.unit, language) });
      out.set(group, rows);
    }
    return [...out.entries()];
  }, [norms.data, q, changedOnly, language]);

  if (norms.isError) return <PanelState retry={() => void norms.refetch()} message={t("dokon.admin.norms.load_failed")} />;
  if (norms.isPending) return <PanelState />;

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-muted">{t("dokon.admin.norms.intro")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("dokon.admin.norms.search")}
        aria-label={t("dokon.admin.norms.search")}
        className="h-11 min-w-[min(100%,14rem)] flex-1 rounded-xl border border-line bg-card px-3 text-sm text-ink" />
        <FilterChip pressed={changedOnly} onClick={() => setChangedOnly(!changedOnly)}>
          {t("workbench.changed")} · {norms.data.entries.filter(e => e.overridden).length}
        </FilterChip>
        {(q || changedOnly) && <button type="button" className="min-h-11 px-3 text-sm font-semibold"
          onClick={() => { setQ(""); setChangedOnly(false); }}>{t("workbench.clear")}</button>}
      </div>
      {!groups.length && <PanelState message={t("workbench.empty")} />}
      {groups.map(([group, entries]) => (
        <section key={group} className="rounded-2xl border border-line bg-card">
          <h3 className="border-b border-line px-3 py-2 text-xs font-bold uppercase tracking-wide text-ink-muted">{group}</h3>
          <table className="w-full text-sm">
            <tbody>
              {entries.map((e) => (
                <NormRow key={`${e.file}:${e.path}`} e={e} busy={save.isPending || reset.isPending}
                  onSave={(value) => save.mutateAsync({ e, value })} onReset={() => reset.mutate(e)} />
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <section className="rounded-2xl border border-line bg-card p-4">
        {log.isError && <PanelState retry={() => void log.refetch()} />}
        <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-muted">{t("dokon.admin.norms.log")}</h3>
        <ul aria-label={t("dokon.admin.norms.log")} className="space-y-1 text-xs text-ink">
          {(log.data?.items ?? []).map((c, i) => (
            <li key={i} className="flex flex-wrap gap-x-2">
              <span className="text-ink-muted">{new Date(c.created_at).toLocaleString(intlLocale())}</span>
              <span className="font-medium">{normText(c.label, language)}</span>
              <span>
                {c.old_value == null ? t("dokon.admin.norms.default_word") : fmt(c.old_value)}
                {" → "}
                {c.new_value == null ? t("dokon.admin.norms.default_word") : fmt(c.new_value)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function NormRow({ e, busy, onSave, onReset }: { e: AdminNorm; busy: boolean; onSave: (v: number) => Promise<unknown>; onReset: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(String(e.value));
  const [shown, setShown] = useState(e.value);
  // A saved or reset value from the server replaces what is typed.
  if (shown !== e.value) {
    setShown(e.value);
    setText(String(e.value));
  }
  const commit = () => {
    const v = Number(text.replace(",", "."));
    if (text.trim() === "" || !Number.isFinite(v) || v < 0 || v === e.value) {
      setText(String(e.value));
      return;
    }
    // A value the server refuses does not stay in the field (mobile QA 2026-11-16): the saved one comes
    // back, and the reason is shown above (the mutation's onError).
    onSave(v).catch(() => setText(String(e.value)));
  };
  return (
    <tr aria-label={e.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-line last:border-0 sm:table-row">
      <td className="col-span-2 px-3 py-2 text-ink [overflow-wrap:anywhere]">
        {e.overridden && <span aria-hidden className="mr-1 text-accent">●</span>}
        {e.label}
        <span className="block text-[11px] text-ink-muted">{t("dokon.admin.norms.default", { value: fmt(e.default) })}</span>
      </td>
      <td className="min-w-0 px-2 py-2 sm:w-40">
        <input type="number" step="any" min="0" inputMode="decimal" value={text} disabled={busy}
          aria-label={`${e.label}, ${e.unit}`}
          onChange={(ev) => setText(ev.target.value)} onBlur={commit}
          onKeyDown={(ev) => { if (ev.key === "Enter") commit(); if (ev.key === "Escape") setText(String(e.value)); }}
          className="h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 py-1 text-right text-sm text-ink" />
      </td>
      <td className="max-w-28 px-2 py-2 text-[11px] sm:w-24 text-ink-muted [overflow-wrap:anywhere]">{e.unit}</td>
      <td className="col-span-2 px-2 text-right sm:w-28 sm:py-2">
        {e.overridden && (
          <button type="button" onClick={onReset} disabled={busy} className="min-h-11 text-xs font-medium text-accent hover:underline">
            {t("dokon.admin.norms.reset")}
          </button>
        )}
      </td>
    </tr>
  );
}
