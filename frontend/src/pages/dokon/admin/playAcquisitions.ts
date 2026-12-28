// Google Play Store Performance, traffic_source export
// https://support.google.com/googleplay/android-developer/answer/6135870?hl=en
const columns = [
  "Date", "Package name", "Traffic source", "Search term", "UTM source", "UTM campaign",
  "Store listing acquisitions", "Store listing visitors", "Store listing conversion rate",
];

function invalid(): never {
  // Never include data from the file (such as search terms) in an error.
  throw new Error("Invalid acquisition report");
}

function decode(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  // The English header starts with an ASCII letter or quote, even without a BOM.
  const utf16 = (data[0] === 0xff && data[1] === 0xfe) || data[1] === 0;
  const csv = new TextDecoder(utf16 ? "utf-16le" : "utf-8", { fatal: true }).decode(data);
  if (csv.includes("\0")) invalid();
  return csv;
}

/** Read one record at a time. A line break inside quotes belongs to the field. */
function* records(csv: string, delimiter = ",", width = columns.length): Generator<string[]> {
  let pos = 0;
  while (pos < csv.length) {
    if (csv[pos] === "\r" || csv[pos] === "\n") {
      pos++;
      continue;
    }
    const row: string[] = [];
    while (true) {
      const quoted = csv[pos] === '"';
      if (quoted) pos++;
      const start = pos;
      while (pos < csv.length) {
        const ch = csv[pos];
        if (ch === '"') {
          if (!quoted) invalid();
          if (csv[pos + 1] !== '"') break;
          pos += 2;
        } else if (!quoted && (ch === delimiter || ch === "\r" || ch === "\n")) {
          break;
        } else {
          pos++;
        }
      }
      const field = csv.slice(start, pos);
      if (quoted && csv[pos++] !== '"') invalid();
      row.push(quoted ? field.replace(/""/g, '"') : field);
      if (csv[pos] !== delimiter) break;
      if (row.length >= width) invalid();
      pos++;
    }
    if (pos < csv.length && csv[pos] !== "\r" && csv[pos] !== "\n") invalid();
    if (row.length !== width) invalid();
    yield row;
  }
}

function validDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day;
}

/** Aggregate locally. A day suppressed by Play must stay absent, even between two known days. */
export function parsePlayAcquisitions(bytes: ArrayBuffer, since: string, until: string):
  Array<{ date: string; platform: "android"; downloads: number }> {
  if (!validDay(since) || !validDay(until) || since > until) invalid();
  const rows = records(decode(bytes));
  const header = rows.next();
  if (header.done || header.value.some((name, i) => name.trim().toLowerCase() !== columns[i].toLowerCase())) invalid();

  const seen = new Set<string>();
  const totals = new Map<string, number>();
  for (const [date, app, traffic, search, source, campaign, acquisitions] of rows) {
    if (app !== "andozaai.com" || campaign !== "andoza_landing") continue;
    if (source !== "andozaai.uz" && source !== "Other" && source !== "") continue;
    if (!validDay(date)) invalid();
    if (date < since || date > until) continue;
    if (!traffic.trim() || !/^\d+$/.test(acquisitions)) invalid();

    // Package and campaign are fixed. The other four dimensions identify one breakdown.
    const key = JSON.stringify([date, traffic, search, source]);
    if (seen.has(key)) invalid();
    seen.add(key);
    const count = (totals.get(date) ?? 0) + Number(acquisitions);
    if (!Number.isSafeInteger(count)) invalid();
    totals.set(date, count);
  }

  return [...totals.keys()].sort().map((date) => ({ date, platform: "android", downloads: totals.get(date)! }));
}

// Daily App Store Downloads (Detailed) is the Apple export with a Campaign column.
// https://developer.apple.com/documentation/analytics-reports/app-download
export function parseStoreReport(bytes: ArrayBuffer, since: string, until: string) {
  const text = decode(bytes);
  const header = text.split(/[\r\n]/, 1)[0];
  if (!header.includes("\t")) return parsePlayAcquisitions(bytes, since, until);
  if (!validDay(since) || !validDay(until) || since > until) invalid();
  const names = header.split("\t").map(name => name.trim().replace(/^"|"$/g, "").toLowerCase());
  if (names.length > 100 || new Set(names).size !== names.length) invalid();
  const [day, app, campaign, type, counts] = ["date", "app apple identifier", "campaign", "download type", "counts"]
    .map(field => names.indexOf(field));
  if ([day, app, campaign, type, counts].includes(-1)) invalid();
  const rows = records(text, "\t", names.length);
  rows.next();
  const totals = new Map<string, number>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (row[app] !== "6833439406" || row[campaign] !== "andoza_landing" ||
        row[type].toLowerCase() !== "first-time download") continue;
    const date = row[day];
    if (!validDay(date)) invalid();
    if (date < since || date > until) continue;
    const dimension = JSON.stringify(row.filter((_, i) => i !== counts));
    if (seen.has(dimension) || !/^\d+$/.test(row[counts])) invalid();
    seen.add(dimension);
    const sum = (totals.get(date) ?? 0) + Number(row[counts]);
    if (!Number.isSafeInteger(sum)) invalid();
    totals.set(date, sum);
  }
  return [...totals.keys()].sort().map(date => ({ date, platform: "ios" as const, downloads: totals.get(date)! }));
}
