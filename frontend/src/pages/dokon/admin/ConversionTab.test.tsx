import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api/client";
import uz from "@/i18n/locales/uz.json";
import { ConversionTab } from "./ConversionTab";
import { downloadsApi, landingApi, type StoreRow } from "./landingStats";

vi.mock("@/lib/api/client", () => ({ apiClient: vi.fn() }));
const c = uz.conversion;
const api = vi.mocked(apiClient);
const interval = { days: 7, since: "2026-12-01", until: "2026-12-07" };
const empty = { ...interval, daily: [], enabled: true, visitors: 0, draw_open: 0, draw_start: 0, store: 0, ios: 0, android: 0 };

function mount(test = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><ConversionTab test={test} /></QueryClientProvider></MemoryRouter>);
}
const metric = async (label: string) => (await screen.findByText(label, { selector: "dt" })).parentElement!;

beforeEach(() => { api.mockReset(); });

describe("landing conversion panel", () => {
  it("distinguishes zero reported installs from missing days and avoids dividing by zero", async () => {
    api.mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...interval, rows: [{ platform: "android", date: interval.until, downloads: 0 }] });
    mount();
    const downloads = await metric(c.downloads);
    expect(downloads).toHaveTextContent(c.partial);
    expect(within(downloads).getByText("0")).toBeInTheDocument();
    expect(await metric(c.draw_start)).not.toHaveTextContent(/NaN|Infinity|0%/);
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
