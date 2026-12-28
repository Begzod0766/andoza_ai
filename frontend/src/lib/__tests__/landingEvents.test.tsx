import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE_URL } from "@/lib/api/client";
import { _reloadConsentForTests, CONSENT_STORAGE_KEY, setConsent } from "@/lib/consent";
import { recordLandingAction, recordLandingVisit } from "@/lib/landingEvents";
import { forgetLandingEvents } from "@/lib/landingStorage";
import { useAuthStore } from "@/store/authStore";
import LandingPage from "@/pages/LandingPage";
import DrawRoomPage from "@/pages/scan/DrawRoomPage";

vi.mock("@/lib/analytics", () => ({ initAnalytics: vi.fn(), disableAnalytics: vi.fn() }));
vi.mock("@/pages/landing/heroEngine", () => ({ startHero: () => ({ setLanguage() {}, dispose() {} }) }));
vi.mock("@/pages/landing/studioEngine", () => ({ startStudio: () => ({ setLanguage() {}, dispose() {} }) }));

const request = vi.fn();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const bodies = () => request.mock.calls.map(([, init]) => JSON.parse(init.body));
const events = () => bodies().map(({ event }) => event);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  _reloadConsentForTests();
  vi.stubEnv("MODE", "production");
  vi.stubEnv("VITE_USER_EVENTS", "on");
  vi.stubGlobal("fetch", request.mockReset().mockResolvedValue(new Response()));
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  useAuthStore.setState({ user: null, isAuthenticated: false });
  forgetLandingEvents();
});

function mount(pathname = "/landing", state: unknown = null) {
  const router = createMemoryRouter([
    { path: "/landing", element: <LandingPage /> },
    { path: "/scan/draw", element: <DrawRoomPage /> },
  ], { initialEntries: [{ pathname, state }] });
  const view = render(<StrictMode><RouterProvider router={router} /></StrictMode>);
  return { ...view, router };
}

function draw(startOnly = false) {
  const canvas = screen.getByTestId("draw-canvas");
  const a = { clientX: 100, clientY: 100 };
  const b = { clientX: 250, clientY: 100 };
  fireEvent.pointerDown(canvas, a);
  if (!startOnly) fireEvent.pointerMove(canvas, b);
  fireEvent.pointerUp(canvas, startOnly ? a : b);
}

function enableCanvas() {
  vi.stubGlobal("PointerEvent", class extends MouseEvent {
    pointerId = 1;
    pointerType = "touch";
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(() => new DOMRect(0, 0, 375, 500));
}

describe("landing privacy", () => {
  it("starts only on acceptance while mounted and forgets both IDs on withdrawal", () => {
    const makeId = vi.spyOn(crypto, "randomUUID");
    mount();
    act(() => setConsent("essential"));
    expect(makeId).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    act(() => setConsent("accepted"));
    expect(events()).toEqual(["visit"]);
    expect(bodies()[0]).toEqual({ event: "visit", browser_id: expect.stringMatching(uuid), visit_id: expect.stringMatching(uuid) });
    expect(bodies()[0].browser_id).not.toBe(bodies()[0].visit_id);
    expect(request).toHaveBeenCalledWith(`${BASE_URL}/events/landing`, {
      method: "POST", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" }, body: expect.any(String),
    });
    act(() => setConsent("essential"));
    expect(localStorage.getItem("andoza.landing.browser")).toBeNull();
    expect(sessionStorage.getItem("andoza.landing.visit")).toBeNull();
    act(() => setConsent("accepted"));
    expect(events()).toEqual(["visit", "visit"]);
    expect(bodies()[1].browser_id).not.toBe(bodies()[0].browser_id);
    expect(bodies()[1].visit_id).not.toBe(bodies()[0].visit_id);
  });

  it("does not attribute a drawing retroactively when consent comes after navigation", () => {
    enableCanvas();
    const { container } = mount();
    fireEvent.click(container.querySelector('.hero a[href="/scan/draw"]')!);
    act(() => setConsent("accepted"));
    draw();
    expect(screen.getByTestId("wall-label-0")).toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(["DNT", "window DNT", "GPC", "embedded", "disabled", "test", "admin"])("creates no IDs for %s", (reason) => {
    setConsent("accepted");
    if (reason === "DNT") vi.stubGlobal("navigator", { doNotTrack: "1" });
    if (reason === "window DNT") vi.stubGlobal("doNotTrack", "yes");
    if (reason === "GPC") vi.stubGlobal("navigator", { globalPrivacyControl: true });
    if (reason === "embedded") sessionStorage.setItem("andoza.embeddedApp", "1");
    if (reason === "disabled") vi.stubEnv("VITE_USER_EVENTS", "off");
    if (reason === "test") vi.stubEnv("MODE", "test");
    if (reason === "admin") useAuthStore.setState({
      isAuthenticated: true,
      user: { id: "1", username: null, phone: null, name: null, created_at: "", is_admin: true },
    });
    expect(recordLandingVisit()).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(localStorage.getItem("andoza.landing.browser")).toBeNull();
    expect(sessionStorage.getItem("andoza.landing.visit")).toBeNull();
  });

  it("stops even an open drawing when another tab withdraws consent", () => {
    setConsent("accepted");
    const at = recordLandingVisit();
    recordLandingAction("draw_open", at);
    localStorage.removeItem(CONSENT_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_STORAGE_KEY }));
    recordLandingAction("draw_start", at);
    expect(recordLandingVisit()).toBeNull();
    expect(events()).toEqual(["visit", "draw_open"]);
    expect(sessionStorage.getItem("andoza.landing.visit")).toBeNull();
  });

  it("marks every automated browser event as test traffic", () => {
    vi.stubGlobal("navigator", { webdriver: true });
    setConsent("accepted");
    const at = recordLandingVisit();
    recordLandingAction("draw_open", at);
    recordLandingAction("draw_start", at);
    expect(bodies().map(({ test }) => test)).toEqual([true, true, true]);
  });
});

describe("landing conversions", () => {
  beforeEach(() => setConsent("accepted"));

  it("counts store links once each immediately and leaves navigation alone", () => {
    mount();
    for (const name of [/App Store/, /Google Play/, /Google Play/]) {
      const link = screen.getByRole("link", { name });
      const intercept = vi.fn((e: MouseEvent) => {
        expect(e.defaultPrevented).toBe(false);
        e.preventDefault(); // jsdom has no external navigation
      });
      document.addEventListener("click", intercept, { once: true });
      fireEvent.click(link);
      expect(intercept).toHaveBeenCalledOnce();
    }
    expect(events()).toEqual(["visit", "ios_click", "android_click"]);
    expect(new Set(bodies().map(({ visit_id }) => visit_id)).size).toBe(1);
  });

  it("attributes only the first committed wall, even after refresh, undo, and browser back", async () => {
    enableCanvas();
    const first = mount();
    fireEvent.click(first.container.querySelector('.hero a[href="/scan/draw"]')!);
    expect(events()).toEqual(["visit", "draw_open"]);
    const { pathname, state } = first.router.state.location;
    expect(state).toEqual({ landingAt: expect.any(Number) });
    draw(true);
    expect(events()).toEqual(["visit", "draw_open"]);
    first.unmount();
    const refreshed = mount(pathname, state);
    draw();
    expect(screen.getByTestId("wall-label-0")).toBeInTheDocument();
    expect(events()).toEqual(["visit", "draw_open", "draw_start"]);
    fireEvent.click(screen.getByRole("button", { name: "Orqaga" }));
    draw();
    await act(async () => { await refreshed.router.navigate("/landing"); });
    await act(async () => { await refreshed.router.navigate(-1); });
    draw();
    expect(events()).toEqual(["visit", "draw_open", "draw_start"]);
    expect(new Set(bodies().map(({ visit_id }) => visit_id)).size).toBe(1);
  });

  it("ignores direct draw links, panorama and state copied without the tab's visit", () => {
    enableCanvas();
    const landingAt = recordLandingVisit();
    const direct = mount("/scan/draw");
    draw();
    expect(screen.getByTestId("wall-label-0")).toBeInTheDocument();
    direct.unmount();
    mount("/scan/draw", { landingAt, panoramaPlan: [] }).unmount();
    sessionStorage.clear();
    mount("/scan/draw", { landingAt });
    draw();
    expect(events()).toEqual(["visit"]);
  });

  it("expires attribution after 30 minutes and the browser after 90 days, without sliding", () => {
    vi.useFakeTimers();
    const now = Date.now();
    const at = recordLandingVisit();
    vi.setSystemTime(now + 29 * 60_000);
    recordLandingAction("draw_open", at);
    vi.setSystemTime(now + 30 * 60_000);
    recordLandingAction("draw_start", at);
    recordLandingVisit();
    recordLandingAction("draw_open", at);
    vi.setSystemTime(now + 90 * 86_400_000);
    recordLandingVisit();
    expect(events()).toEqual(["visit", "draw_open", "visit", "visit"]);
    expect(bodies()[2].browser_id).toBe(bodies()[0].browser_id);
    expect(bodies()[2].visit_id).not.toBe(bodies()[0].visit_id);
    expect(bodies()[3].browser_id).not.toBe(bodies()[0].browser_id);
  });

  it("uses memory when writes are blocked and drops failed sends without retrying", () => {
    const fail = () => { throw new Error("blocked"); };
    vi.spyOn(localStorage, "setItem").mockImplementation(fail);
    vi.spyOn(sessionStorage, "setItem").mockImplementation(fail);
    request.mockRejectedValueOnce(new Error("offline")).mockImplementationOnce(fail);
    const at = recordLandingVisit();
    expect(recordLandingVisit()).toBe(at);
    recordLandingAction("ios_click", at);
    recordLandingAction("ios_click", at);
    expect(events()).toEqual(["visit", "ios_click"]);
    expect(bodies()[1].visit_id).toBe(bodies()[0].visit_id);
  });

  it("never transmits malformed identifiers from storage", () => {
    const at = Date.now();
    localStorage.setItem("andoza.landing.browser", JSON.stringify({ at, id: "invalid" }));
    sessionStorage.setItem("andoza.landing.visit", JSON.stringify({ at, browserAt: at, id: "invalid", sent: [] }));
    recordLandingAction("ios_click", at);
    recordLandingVisit();
    expect(bodies()).toEqual([{ event: "visit", browser_id: expect.stringMatching(uuid), visit_id: expect.stringMatching(uuid) }]);
  });
});
