import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WaitlistTab } from "./WaitlistTab";
import uz from "@/i18n/locales/uz.json";

const api = vi.hoisted(() => ({ getWaitlistStats: vi.fn() }));
// A failing load goes through a plain function: a vi.fn() that returns a rejected promise
// trips vitest's unhandled-rejection check even though react-query handles it.
const failing = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/api/waitlist", () => ({
  getWaitlistStats: () => (failing.on ? Promise.reject(new Error("down")) : api.getWaitlistStats()),
}));

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><WaitlistTab /></QueryClientProvider>);
}

beforeEach(() => {
  api.getWaitlistStats.mockReset();
  failing.on = false;
});

describe("WaitlistTab", () => {
  it("shows visits, signups and % per price and per source", async () => {
    api.getWaitlistStats.mockResolvedValue({
      variants: [
        { variant: "a", price_uzs: 39000, visits: 160, signups: 18, rate: 11.3 },
        { variant: "b", price_uzs: 59000, visits: 150, signups: 9, rate: 6.0 },
      ],
      sources: [
        { utm_source: "zhk-chat", variant: "a", visits: 90, signups: 12, rate: 13.3 },
        { utm_source: null, variant: "b", visits: 20, signups: 1, rate: 5.0 },
      ],
      total: { visits: 310, signups: 27, rate: 8.7 },
    });
    renderTab();
    const a = await screen.findByRole("row", { name: /39\s000/ });
    expect(within(a).getAllByRole("cell").map((c) => c.textContent)).toEqual(["A", expect.stringMatching(/39\s000/), "160", "18", "11.3%"]);
    expect(screen.getByRole("row", { name: /59\s000/ })).toHaveTextContent("6%");
    expect(screen.getByRole("row", { name: new RegExp(uz.dokon.admin.waitlist.total) })).toHaveTextContent("310");
    expect(screen.getByRole("row", { name: /zhk-chat/ })).toHaveTextContent("13.3%");
    expect(screen.getByRole("row", { name: new RegExp(uz.dokon.admin.waitlist.noSource.replace(/[()]/g, "\\$&")) })).toBeTruthy();
    expect(screen.getByText(uz.dokon.admin.waitlist.goal)).toBeTruthy();
  });

  it("says when nobody has come yet", async () => {
    api.getWaitlistStats.mockResolvedValue({
      variants: [
        { variant: "a", price_uzs: 39000, visits: 0, signups: 0, rate: 0 },
        { variant: "b", price_uzs: 59000, visits: 0, signups: 0, rate: 0 },
      ],
      sources: [],
      total: { visits: 0, signups: 0, rate: 0 },
    });
    renderTab();
    expect(await screen.findByText(uz.dokon.admin.waitlist.empty)).toBeTruthy();
  });

  it("says when the numbers fail to load", async () => {
    failing.on = true;
    renderTab();
    expect(await screen.findByText(uz.dokon.admin.waitlist.loadFailed)).toBeTruthy();
  });
});
