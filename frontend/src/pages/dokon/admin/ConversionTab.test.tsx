import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api/client";
import uz from "@/i18n/locales/uz.json";
import { ConversionTab } from "./ConversionTab";
import { downloadsApi, landingApi, type StoreReport, type StoreRow } from "./landingStats";

vi.mock("@/lib/api/client", () => ({ apiClient: vi.fn() }));
const c = uz.conversion;
const api = vi.mocked(apiClient);
const interval = { days: 7, since: "2026-12-01", until: "2026-12-07" };
const empty = { ...interval, daily: [], enabled: true, visitors: 0, draw_open: 0, draw_start: 0, store: 0, ios: 0, android: 0 };
const synced: StoreReport = {
  ...interval,
  rows: [{ date: interval.until, platform: "android", downloads: 5 }],
  imported: [{ date: interval.until, platform: "android" }],
  overall: [
    { date: interval.since, platform: "ios", downloads: 10 },
    { date: interval.until, platform: "ios", downloads: 21 },
    { date: interval.until, platform: "android", downloads: 0, from_console: true },
  ],
  sync: [
    { platform: "ios", status: "ok", reason: null, checked_at: "2026-12-07T21:13:00Z", synced_at: "2026-12-07T21:10:00+00:00" },
    { platform: "android", status: "partial", reason: "access", checked_at: "2026-12-06T16:00:00Z", synced_at: null },
  ],
};

function mount(test = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const panel = (qa: boolean) => <MemoryRouter><QueryClientProvider client={client}><ConversionTab test={qa} /></QueryClientProvider></MemoryRouter>;
  const view = render(panel(test));
  return { showTest: () => view.rerender(panel(true)) };
}
const metric = async (label: string) => (await screen.findByText(label, { selector: "dt" })).parentElement!;
const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { api.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("landing conversion panel", () => {
  it("distinguishes zero reported installs from missing days and avoids dividing by zero", async () => {
    api.mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...interval, rows: [{ platform: "android", date: interval.until, downloads: 0 }] });
    mount();
    const downloads = await metric(c.downloads);
    expect(downloads).toHaveTextContent(c.partial);
    expect(within(downloads).getByText("0")).toBeInTheDocument();
    expect(await metric(c.draw_start)).not.toHaveTextContent(/NaN|Infinity|0%/);
    expect(await metric(c.draw_start)).toHaveTextContent(c.noVisitors);
    expect(screen.getByText(c.missing)).toBeInTheDocument();
    expect(screen.getByText(/01\.12\.2026/)).toBeInTheDocument();
  });

  it("keeps website counts available when a store report cannot load", async () => {
    api.mockResolvedValueOnce({ ...empty, visitors: 30, draw_start: 15 }).mockRejectedValueOnce(new Error());
    mount();
    expect(await screen.findByText(c.loadError)).toBeInTheDocument();
    expect(await metric(c.draw_start)).toHaveTextContent("50%");
    expect(await metric(c.downloads)).toHaveTextContent("—");
  });

  it("does not fetch real downloads in the automated-test view", async () => {
    api.mockResolvedValueOnce({ ...empty, enabled: false });
    mount(true);
    expect(await screen.findByText(c.off)).toBeInTheDocument();
    expect(api).toHaveBeenCalledOnce();
    expect(api).toHaveBeenCalledWith(landingApi + "?days=7&test=true");
    expect(screen.queryByText(c.import)).toBeNull();
    expect(screen.queryByText(c.sync.refresh)).toBeNull();
    expect(screen.queryByText(c.sync.overall)).toBeNull();
  });

  it("allows corrections only after preview and preserves a reported zero", async () => {
    let rows: StoreRow[] = [];
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "PUT") {
        rows = JSON.parse(String(opts.body)).rows;
        return { saved: 1 };
      }
      return url.startsWith(downloadsApi) ? { ...interval, rows } : empty;
    });
    mount();
    fireEvent.click(await screen.findByText(c.import));
    fireEvent.change(screen.getByRole("textbox", { name: c.downloads }), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: c.preview }));
    expect(rows).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: uz.common.saqlash }));
    expect(await screen.findByText(c.partial)).toBeInTheDocument();
    expect(rows).toEqual([{ platform: "android", date: interval.until, downloads: 0 }]);
  });
});

describe("automatic store reports", () => {
  it("separates landing downloads and the daily table from all-channel store totals", async () => {
    api.mockResolvedValueOnce({ ...empty, visitors: 70, store: 18, daily: [{ ...empty, date: interval.until }] })
      .mockResolvedValueOnce(synced);
    mount();
    const overview = within(await screen.findByRole("region", { name: c.sync.overall }));
    expect(overview.getByText(c.sync.schedule, { exact: false })).toBeInTheDocument();
    const apple = within(overview.getByRole("article", { name: "App Store" }));
    expect(apple.getByText("31")).toBeInTheDocument();
    expect(apple.getByText(c.sync.ios)).toBeInTheDocument();
    expect(apple.getByText("08.12.2026, 02:13")).toBeInTheDocument();
    expect(apple.getByText("08.12.2026, 02:10")).toBeInTheDocument();
    const google = within(overview.getByRole("article", { name: "Google Play" }));
    expect(google.getByText("0")).toBeInTheDocument();
    expect(google.getByText(c.sync.android)).toBeInTheDocument();
    expect(google.getByText(c.sync.console)).toBeInTheDocument();
    expect(apple.queryByText(c.sync.console)).toBeNull();
    expect(google.getByText(c.sync.state.partial)).toBeInTheDocument();
    expect(google.getByText(c.sync.reason.access)).toBeInTheDocument();
    expect(within(await metric(c.downloads)).getByText("5")).toBeInTheDocument();
    expect(within(await metric(c.store)).getByText("18")).toBeInTheDocument();
    const campaign = within(screen.getByRole("table", { name: c.daily }));
    expect(campaign.getByText("5")).toBeInTheDocument();
    expect(campaign.queryByText("31")).toBeNull();
    fireEvent.click(overview.getByText(c.sync.daily));
    const allDays = within(overview.getByRole("table", { name: c.sync.daily }));
    expect(allDays.getAllByRole("cell").map(cell => cell.textContent)).toEqual(["21", "0", "10", "—"]);
  });

  it("shows unconfigured and pending states without claiming absent data is zero", async () => {
    api.mockResolvedValueOnce(empty).mockResolvedValueOnce({
      ...synced, overall: [], sync: [
        { platform: "ios", status: "unconfigured", reason: "missing_credentials", checked_at: null, synced_at: null },
        { platform: "android", status: "pending", reason: "pending", checked_at: null, synced_at: null },
      ],
    });
    mount();
    const overview = within(await screen.findByRole("region", { name: c.sync.overall }));
    expect(overview.queryByText("0")).toBeNull();
    expect(overview.getAllByText(c.sync.noData)).toHaveLength(2);
    expect(overview.getByText(c.sync.state.unconfigured)).toBeInTheDocument();
    expect(overview.getByText(c.sync.reason.missing_credentials)).toBeInTheDocument();
    expect(overview.getByText(c.sync.state.pending)).toBeInTheDocument();
    expect(overview.getByText(c.sync.reason.pending)).toBeInTheDocument();
  });

  it("posts without a body, waits for both checks, then stops polling", async () => {
    let reads = 0;
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "POST") return { queued: true };
      if (!url.startsWith(downloadsApi)) return empty;
      reads++;
      const sync = synced.sync.map((s, i) => reads > i + 1 ? { ...s, checked_at: "2026-12-08T01:00:00Z" } : s);
      return { ...synced, sync };
    });
    mount();
    const button = await screen.findByRole("button", { name: c.sync.refresh });
    vi.useFakeTimers();
    fireEvent.click(button);
    await advance(10);
    expect(api).toHaveBeenCalledWith(downloadsApi + "/sync", { method: "POST" });
    expect(screen.getByText(c.sync.queued)).toBeInTheDocument();
    expect(button).toBeDisabled();
    await advance(3100);
    expect(screen.getAllByText("08.12.2026, 06:00")).toHaveLength(1);
    expect(button).toBeDisabled();
    await advance(3100);
    expect(screen.getByText(c.sync.checked)).toBeInTheDocument();
    expect(button).toBeEnabled();
    await advance(9000);
    expect(reads).toBe(3);
  });

  it("uses brief bounded polling for a busy server and does not repeat the POST", async () => {
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "POST") throw Object.assign(new Error(), { status: 429 });
      return url.startsWith(downloadsApi) ? synced : empty;
    });
    mount();
    const button = await screen.findByRole("button", { name: c.sync.refresh });
    vi.useFakeTimers();
    fireEvent.click(button);
    await advance(20);
    expect(screen.getByText(c.sync.busy)).toBeInTheDocument();
    await advance(31_000);
    expect(screen.getByText(c.sync.delayed)).toBeInTheDocument();
    expect(button).toBeEnabled();
    const checks = api.mock.calls.length;
    await advance(9000);
    expect(api).toHaveBeenCalledTimes(checks);
    expect(api.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  });

  it("cancels live polling when switching to the test view", async () => {
    api.mockImplementation(async (url, options) => options?.method === "POST"
      ? { queued: true } : url.startsWith(downloadsApi) ? synced : empty);
    const { showTest } = mount();
    fireEvent.click(await screen.findByRole("button", { name: c.sync.refresh }));
    await screen.findByText(c.sync.queued);
    vi.useFakeTimers();
    showTest();
    await advance(15_000);
    expect(api.mock.calls.filter(([url]) => url.startsWith(downloadsApi))).toHaveLength(2);
    expect(screen.queryByText(c.sync.overall)).toBeNull();
  });

  it("keeps the previous data available when a manual check fails", async () => {
    api.mockResolvedValueOnce(empty).mockResolvedValueOnce(synced).mockRejectedValueOnce(new Error());
    mount();
    fireEvent.click(await screen.findByRole("button", { name: c.sync.refresh }));
    expect(await screen.findByText(c.sync.failed)).toBeInTheDocument();
    expect(screen.getByText("31")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: c.sync.refresh })).toBeEnabled();
  });
});

describe("campaign reports protected by store imports", () => {
  it("locks only the imported store and date and skips protected rows in a CSV", async () => {
    api.mockImplementation(async (url, opts) => opts?.method === "PUT"
      ? { saved: 1 } : url.startsWith(downloadsApi) ? synced : empty);
    mount();
    fireEvent.click(await screen.findByText(c.import));
    const input = screen.getByRole("textbox", { name: c.downloads });
    expect(input).toBeDisabled();
    expect(screen.getByRole("button", { name: c.preview })).toBeDisabled();
    expect(screen.queryByText(c.clear)).toBeNull();
    expect(screen.getByText(c.sync.locked)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: c.platform }), { target: { value: "ios" } });
    expect(input).toBeEnabled();
    const csv = "Date,Package name,Traffic source,Search term,UTM source,UTM campaign,Store listing acquisitions,Store listing visitors,Store listing conversion rate\n" +
      [interval.since, interval.until].map(date => date + ",andozaai.com,Other,,Other,andoza_landing,9,10,0.9").join("\n");
    const file = Object.assign(new File([csv], "traffic_source.csv"), { arrayBuffer: async () => new TextEncoder().encode(csv).buffer });
    fireEvent.change(screen.getByLabelText(c.file), { target: { files: [file] } });
    expect(await screen.findByText(c.sync.skipped.replace("{{n}}", "1"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: uz.common.saqlash }));
    await screen.findByText(c.saved.replace("{{n}}", "1"));
    expect(api).toHaveBeenCalledWith(downloadsApi, {
      method: "PUT", body: JSON.stringify({ rows: [{ date: interval.since, platform: "android", downloads: 9 }] }),
    });
  });

  it("refreshes and explains a 409 if a store imported the date during editing", async () => {
    let locked = false;
    api.mockImplementation(async (url, opts) => {
      if (opts?.method === "PUT") {
        locked = true;
        throw Object.assign(new Error(), { status: 409 });
      }
      return url.startsWith(downloadsApi) ? { ...synced, imported: locked ? synced.imported : [] } : empty;
    });
    mount();
    fireEvent.click(await screen.findByText(c.import));
    fireEvent.click(screen.getByRole("button", { name: c.clear }));
    fireEvent.click(screen.getByRole("button", { name: uz.common.saqlash }));
    expect(await screen.findByText(c.sync.conflict)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: c.downloads })).toBeDisabled();
    expect(screen.queryByText(c.clear)).toBeNull();
  });
});
