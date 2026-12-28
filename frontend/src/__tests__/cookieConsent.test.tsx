import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const analytics = vi.hoisted(() => ({
  initAnalytics: vi.fn(),
  disableAnalytics: vi.fn(),
}));
vi.mock("@/lib/analytics", () => analytics);

import {
  CONSENT_STORAGE_KEY,
  CONSENT_VERSION,
  _reloadConsentForTests,
  openConsentSettings,
  readConsent,
  startAnalyticsIfConsented,
} from "@/lib/consent";
import { CookieConsentBanner } from "@/components/consent/CookieConsentBanner";
import uz from "@/i18n/locales/uz.json";
import ru from "@/i18n/locales/ru.json";
import en from "@/i18n/locales/en.json";

function banner(entry = "/") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <CookieConsentBanner />
    </MemoryRouter>,
  );
}
const store = (choice: string, v = CONSENT_VERSION) =>
  localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ v, choice, at: "2026-12-05T00:00:00Z" }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  _reloadConsentForTests();
});

describe("cookie consent", () => {
  it("starts no analytics before a choice", () => {
    startAnalyticsIfConsented();
    expect(analytics.initAnalytics).not.toHaveBeenCalled();
    banner();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Batafsil" })).toHaveAttribute("href", "/privacy");
  });

  it("«Faqat zarurlari» saves the refusal, starts nothing and hides the banner for good", () => {
    const { unmount } = banner();
    fireEvent.click(screen.getByRole("button", { name: "Faqat zarurlari" }));
    expect(analytics.initAnalytics).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(JSON.parse(localStorage.getItem(CONSENT_STORAGE_KEY)!)).toMatchObject({ v: CONSENT_VERSION, choice: "essential" });

    unmount();
    _reloadConsentForTests(); // a new page load
    startAnalyticsIfConsented();
    expect(analytics.initAnalytics).not.toHaveBeenCalled();
    banner();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("«Qabul qilish» starts analytics at once and on the next load, and is not asked again", () => {
    const { unmount } = banner();
    fireEvent.click(screen.getByRole("button", { name: "Qabul qilish" }));
    expect(analytics.initAnalytics).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();

    unmount();
    _reloadConsentForTests();
    startAnalyticsIfConsented();
    expect(analytics.initAnalytics).toHaveBeenCalledTimes(2);
    banner();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps a previous refusal when adding landing measurement", () => {
    store("essential", 1);
    _reloadConsentForTests();
    expect(readConsent()).toBe("essential");
    startAnalyticsIfConsented();
    expect(analytics.initAnalytics).not.toHaveBeenCalled();
  });

  it("asks again when the policy version changes", () => {
    store("accepted", CONSENT_VERSION - 1);
    _reloadConsentForTests();
    expect(readConsent()).toBeNull();
    startAnalyticsIfConsented();
    expect(analytics.initAnalytics).not.toHaveBeenCalled();
  });

  it("«Cookie sozlamalari» reopens the banner and a refusal stops analytics", () => {
    store("accepted");
    _reloadConsentForTests();
    banner();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => openConsentSettings());
    fireEvent.click(screen.getByRole("button", { name: "Faqat zarurlari" }));
    expect(analytics.disableAnalytics).toHaveBeenCalledTimes(1);
    expect(readConsent()).toBe("essential");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows no banner and starts no analytics inside the native app", () => {
    store("accepted");
    _reloadConsentForTests();
    banner("/?app=1");
    window.history.replaceState(null, "", "/?app=1");
    startAnalyticsIfConsented();
    window.history.replaceState(null, "", "/");
    expect(analytics.initAnalytics).not.toHaveBeenCalled();
    act(() => openConsentSettings());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("has every banner text in all three languages", () => {
    const keys = Object.keys(uz.consent).sort();
    expect(keys).toEqual(["accept", "essential", "more", "settings", "text", "title"]);
    for (const loc of [ru, en]) {
      expect(Object.keys(loc.consent).sort()).toEqual(keys);
      for (const v of Object.values(loc.consent)) expect(v.trim()).not.toBe("");
    }
  });
});
