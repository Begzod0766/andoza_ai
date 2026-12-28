import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, FileSpreadsheet } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { downloadsApi, type StoreReport, type StoreRow } from "./landingStats";
import { parseStoreReport } from "./playAcquisitions";

type Change = Omit<StoreRow, "downloads"> & { downloads: number | null };
const field = "min-h-11 min-w-0 max-w-full rounded-xl border border-line bg-card p-2 text-sm text-ink";
const secondary = "min-h-11 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-card-soft";

export function StoreReports({ report }: { report: StoreReport }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [rows, setRows] = useState<Change[]>([]);
  const [reading, setReading] = useState(false);
  const [issue, setIssue] = useState<"invalid" | "noMatch" | null>(null);
  const [date, setDate] = useState(report.until);
  const [platform, setPlatform] = useState<StoreRow["platform"]>("android");
  const [value, setValue] = useState("");
  const existing = (cell: Pick<Change, "date" | "platform">) =>
    report.rows.find(r => r.date === cell.date && r.platform === cell.platform)?.downloads;
  const current = existing({ date, platform });
  const synced = (cell: Pick<Change, "date" | "platform">) =>
    report.imported?.some(r => r.date === cell.date && r.platform === cell.platform);
  const locked = synced({ date, platform });
  // A sync can finish while a file is open. Recheck the preview against the latest report.
  const editable = rows.filter(r => !synced(r));
  const skipped = rows.length - editable.length;
  const save = useMutation({
    mutationFn: (changes: Change[]) => apiClient<{ saved: number }>(downloadsApi, {
      method: "PUT", body: JSON.stringify({ rows: changes }),
    }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["admin", "downloads"] });
      setRows([]);
      setValue("");
    },
    onError: async error => {
      if ((error as { status?: number }).status !== 409) return;
      setRows([]);
      setValue("");
      await client.invalidateQueries({ queryKey: ["admin", "downloads"] });
    },
  });
  function preview(changes: Change[]) {
    save.reset();
    setIssue(null);
    setRows(changes);
  }
  async function readFile(file: File) {
    preview([]);
    setReading(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error();
      const result = parseStoreReport(await file.arrayBuffer(), report.since, report.until);
      if (result.some(r => r.downloads > 10_000_000)) throw new Error();
      if (!result.length) setIssue("noMatch");
      else setRows(result);
    } catch {
      setIssue("invalid");
    } finally {
      setReading(false);
    }
  }

  return (
    <details className="group border-t border-line pt-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-bold">
        <FileSpreadsheet aria-hidden size={17} />{t("conversion.import")}
        <ChevronDown aria-hidden size={16} className="ml-auto group-open:rotate-180" />
      </summary>
      <div className="space-y-3 text-sm">
        <p className="text-xs leading-relaxed text-ink-muted">{t("conversion.importHelp")}{" "}
          {t("conversion.format")} ·{" "}
          <a className="font-semibold underline" rel="noreferrer" target="_blank" href="https://support.google.com/googleplay/android-developer/answer/6135870?hl=en">{t("landing.page.googlePlay")}</a>
          {" · "}<a className="font-semibold underline" rel="noreferrer" target="_blank" href="https://developer.apple.com/documentation/analytics-reports/app-download">{t("landing.page.appStore")}</a>
        </p>
        {skipped > 0 && <p role="status" className="text-xs text-ink-muted">{t("conversion.sync.skipped", { n: skipped })}</p>}
        {!editable.length && <>
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" className={field} disabled={reading} aria-label={t("conversion.file")}
            onChange={e => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void readFile(file);
            }} />
          <p className="text-xs text-ink-muted">{t("conversion.manual")}</p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
            e.preventDefault();
            if (!locked && /^\d+$/.test(value) && Number(value) <= 10_000_000) preview([{ date, platform, downloads: Number(value) }]);
          }}>
            <label className="grid min-w-0 gap-1">{t("conversion.date")}
              <input type="date" required className={field} value={date} min={report.since} max={report.until}
                onChange={e => { setDate(e.target.value); setValue(""); }} />
            </label>
            <label className="grid min-w-0 gap-1">{t("conversion.platform")}
              <select className={field} value={platform} onChange={e => { setPlatform(e.target.value === "ios" ? "ios" : "android"); setValue(""); }}>
                <option value="android">{t("landing.page.googlePlay")}</option>
                <option value="ios">{t("landing.page.appStore")}</option>
              </select>
            </label>
            <label className="grid min-w-0 gap-1">{t("conversion.downloads")}
              <input className={field + " w-36"} type="text" inputMode="numeric" pattern="[0-9]+" required maxLength={8}
                disabled={locked} placeholder={current?.toString() ?? "—"} value={locked ? "" : value} onChange={e => setValue(e.target.value)} />
            </label>
            <button className={secondary} disabled={reading || locked || !/^\d+$/.test(value) || Number(value) > 10_000_000}>{t("conversion.preview")}</button>
            {!locked && current !== undefined && <button className={secondary} type="button" disabled={reading}
              onClick={() => preview([{ date, platform, downloads: null }])}>{t("conversion.clear")}</button>}
          </form>
          {locked && <p role="status" className="text-xs text-ink-muted">{t("conversion.sync.locked")}</p>}
        </>}
        {issue && <p role="alert" className="text-bad">{t(`conversion.${issue}`)}</p>}
        {editable.length > 0 && <>
          <p className="font-semibold">{t("conversion.replace")}</p>
          <ul className="max-h-52 overflow-auto rounded-xl bg-card-soft p-3">
            {editable.map(r => <li key={r.platform + r.date} className="flex flex-wrap justify-between gap-2 py-1 tabular-nums">
              <span>{r.date} · {t(r.platform === "android" ? "landing.page.googlePlay" : "landing.page.appStore")}</span>
              <b>{existing(r) ?? "—"} → {r.downloads ?? t("conversion.missing")}</b>
            </li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={save.isPending} className={secondary} onClick={() => preview([])}>{t("common.bekor")}</button>
            <button type="button" disabled={save.isPending} className="min-h-11 rounded-xl bg-[#3156ce] px-5 font-semibold text-white"
              onClick={() => save.mutate(editable)}>{t(save.isPending ? "common.yuklanmoqda" : "common.saqlash")}</button>
          </div>
        </>}
        {save.isError && <p role="alert" className="text-bad">{t((save.error as { status?: number })?.status === 409
          ? "conversion.sync.conflict" : "conversion.saveError")}</p>}
        {save.isSuccess && <p role="status">{t("conversion.saved", { n: save.data.saved })}</p>}
      </div>
    </details>
  );
}
