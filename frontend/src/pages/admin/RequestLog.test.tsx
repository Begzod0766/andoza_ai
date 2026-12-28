import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RequestLogTab, statusTone, topRoutes } from "./RequestLog";
import type { RequestLogRow, RouteStats } from "@/lib/api/requestLogs";
import uz from "@/i18n/locales/uz.json";

const api = vi.hoisted(() => ({ listRequestLogs: vi.fn(), getRequestLogSummary: vi.fn() }));
vi.mock("@/lib/api/requestLogs", () => api);

const r = uz.dokon.admin.requests;

function row(over: Partial<RequestLogRow> = {}): RequestLogRow {
  return {
    id: 1, created_at: new Date().toISOString(), method: "GET", route: "/api/v1/rooms/{room_id}", status: 200,
    duration_ms: 42, user_id: null, request_id: "a".repeat(32), response_bytes: 120, platform: "web",
    client: "Chrome·macOS", app_version: null, ip_hash: null, error_type: null, error_message: null, sentry_url: null,
    ...over,
  };
}

function stats(over: Partial<RouteStats>): RouteStats {
  return { route: "/r", method: "GET", count: 10, errors_4xx: 0, errors_5xx: 0, error_rate: 0, p50_ms: 10, p95_ms: 20, ...over };
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><RequestLogTab /></QueryClientProvider>);
}

beforeEach(() => {
  api.listRequestLogs.mockReset();
  api.getRequestLogSummary.mockReset();
  api.getRequestLogSummary.mockResolvedValue({
    since: new Date().toISOString(), total: 1234, errors_4xx: 20, errors_5xx: 3, p50_ms: 30, p95_ms: 480,
    routes: [
      stats({ route: "/api/v1/ai/design", method: "POST", errors_5xx: 3, p95_ms: 9000 }),
      stats({ route: "/api/v1/rooms/{room_id}", errors_4xx: 5, p95_ms: 100 }),
    ],
  });
});

describe("RequestLogTab", () => {
  it("shows the 24h summary, the rows, and a row's details with the Sentry link", async () => {
    const uid = "11111111-2222-3333-4444-555555555555";
    api.listRequestLogs.mockResolvedValue({
      items: [row({ id: 7, status: 500, duration_ms: 2300, user_id: uid, error_type: "KeyError", error_message: "room", sentry_url: "https://s.io/?query=x" })],
      page: 1, per_page: 50, has_more: false,
    });
    renderTab();
    expect(await screen.findByText("1234")).toBeTruthy();
    expect(screen.getByText(r.top_failing)).toBeTruthy();
    const tr = await screen.findByRole("row", { name: /500/ });
    expect(within(tr).getByText("2300")).toBeTruthy();
    expect(within(tr).getByText("11111111")).toBeTruthy();
    fireEvent.click(tr);
    expect(screen.getByText("KeyError")).toBeTruthy();
    expect(screen.getByRole("link", { name: r.detail.sentry })).toHaveAttribute("href", "https://s.io/?query=x");
    // The user link filters the log by that user.
    fireEvent.click(screen.getByRole("button", { name: new RegExp(r.detail.user_requests) }));
    await waitFor(() => expect(api.listRequestLogs).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: uid, page: 1 })));
  });

  it("sends the filters and resets to page 1", async () => {
    api.listRequestLogs.mockResolvedValue({ items: [row()], page: 1, per_page: 50, has_more: true });
    renderTab();
    await screen.findByRole("row", { name: /200/ });
    fireEvent.click(screen.getByRole("button", { name: r.next }));
    await waitFor(() => expect(api.listRequestLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    fireEvent.click(screen.getByRole("button", { name: "5xx" }));
    fireEvent.click(screen.getByRole("button", { name: r.errors_only }));
    fireEvent.change(screen.getByRole("combobox", { name: r.method }), { target: { value: "POST" } });
    fireEvent.change(screen.getByRole("combobox", { name: r.slow }), { target: { value: "1000" } });
    await waitFor(() => expect(api.listRequestLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      status_class: "5xx", errors_only: true, method: "POST", min_ms: 1000, page: 1,
    })));
  });

  it("clicking a top route filters by it", async () => {
    api.listRequestLogs.mockResolvedValue({ items: [], page: 1, per_page: 50, has_more: false });
    renderTab();
    expect(await screen.findByText(r.empty)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /\/api\/v1\/ai\/design/ })[0]);
    await waitFor(() => expect(api.listRequestLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      route: "/api/v1/ai/design", method: "POST",
    })));
  });
});

describe("helpers", () => {
  it("colours statuses by class", () => {
    expect(statusTone(201)).toContain("text-ok");
    expect(statusTone(302)).toContain("text-accent");
    expect(statusTone(404)).toContain("text-warn");
    expect(statusTone(503)).toContain("text-bad");
  });

  it("ranks failing and slow routes", () => {
    const { failing, slowest } = topRoutes([
      stats({ route: "/a", errors_4xx: 9 }),
      stats({ route: "/b", errors_5xx: 1 }),
      stats({ route: "/c" }),
      stats({ route: "/d", count: 2, p95_ms: 99_999 }),
      stats({ route: "/e", p95_ms: 500 }),
    ]);
    expect(failing.map((x) => x.route)).toEqual(["/b", "/a"]);
    expect(slowest[0].route).toBe("/e");
    expect(slowest.some((x) => x.route === "/d")).toBe(false);
  });
});

it("does not show unfiltered requests under a partial user ID", async () => {
  api.listRequestLogs.mockResolvedValue({ items: [row({status:200})], page:1, per_page:50, has_more:false })
  renderTab()
  await screen.findByRole("row", {name:/200/})
  fireEvent.change(screen.getByRole("textbox", {name:r.user}), {target:{value:"1234"}})
  expect(screen.getByRole("alert")).toHaveTextContent("UUID")
  expect(screen.queryByRole("row", {name:/200/})).toBeNull()
  expect(api.listRequestLogs).toHaveBeenCalledTimes(1)
})
