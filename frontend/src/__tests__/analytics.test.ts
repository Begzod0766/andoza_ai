import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  opt_out_capturing: vi.fn(),
  opt_in_capturing: vi.fn(),
}));
vi.mock("posthog-js", () => ({ default: posthog }));

import {
  _resetAnalyticsForTests,
  disableAnalytics,
  identifyUser,
  initAnalytics,
  resetUser,
  sanitizeUrl,
  trackPageview,
  YM_SCRIPT_SRC,
} from "@/lib/analytics";

const PROD = { PROD: true, MODE: "production" };
const flush = () => new Promise((r) => setTimeout(r, 0));
const ymScript = () => document.querySelector(`script[src="${YM_SCRIPT_SRC}"]`);

beforeEach(() => {
  _resetAnalyticsForTests();
  document.head.innerHTML = "";
  vi.clearAllMocks();
});
afterEach(() => _resetAnalyticsForTests());

describe("analytics off", () => {
  it("loads nothing when no key is set", async () => {
    initAnalytics({ ...PROD });
    trackPageview("https://andozaai.uz/dokon");
    identifyUser("u1");
    await flush();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(ymScript()).toBeNull();
    expect(window.ym).toBeUndefined();
  });

  it("stays off in dev and test even with keys", async () => {
    for (const env of [
      { PROD: false, MODE: "development" },
      { PROD: true, MODE: "test" },
    ]) {
      initAnalytics({ ...env, VITE_POSTHOG_KEY: "phc_x", VITE_YM_ID: "123" });
    }
    await flush();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(ymScript()).toBeNull();
  });

  it("ignores a Yandex id that is not a number", () => {
    initAnalytics({ ...PROD, VITE_YM_ID: "abc" });
    expect(ymScript()).toBeNull();
  });
});

describe("PostHog", () => {
  it("inits with the key, the US host by default, recording off and inputs masked", async () => {
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test" });
    await flush();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    const [key, config] = posthog.init.mock.calls[0];
    expect(key).toBe("phc_test");
    expect(config).toMatchObject({
      api_host: "https://us.i.posthog.com",
      capture_pageview: false,
      disable_session_recording: true,
      session_recording: { maskAllInputs: true },
    });
  });

  it("uses VITE_POSTHOG_HOST when given", async () => {
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test", VITE_POSTHOG_HOST: "https://eu.i.posthog.com" });
    await flush();
    expect(posthog.init.mock.calls[0][1].api_host).toBe("https://eu.i.posthog.com");
  });

  it("sends a $pageview per route, cleaned, and not twice for the same URL", async () => {
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test" });
    trackPageview("https://andozaai.uz/share/SECRET123?utm_source=tg&ai_pin=9");
    trackPageview("https://andozaai.uz/share/SECRET123?utm_source=tg&ai_pin=9");
    trackPageview("https://andozaai.uz/dokon");
    await flush();
    expect(posthog.capture.mock.calls).toEqual([
      ["$pageview", { $current_url: "https://andozaai.uz/share/:token?utm_source=tg" }],
      ["$pageview", { $current_url: "https://andozaai.uz/dokon" }],
    ]);
  });

  it("identifies with the internal id only and resets on sign-out", async () => {
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test" });
    identifyUser("user-uuid");
    identifyUser("user-uuid");
    resetUser();
    await flush();
    expect(posthog.identify.mock.calls).toEqual([["user-uuid"]]);
    expect(posthog.reset).toHaveBeenCalledTimes(1);
  });

  it("cleans URLs in every event before it is sent", async () => {
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test" });
    await flush();
    const beforeSend = posthog.init.mock.calls[0][1].before_send;
    const out = beforeSend({
      event: "$autocapture",
      properties: { $current_url: "https://andozaai.uz/d/abc?x=1", $pathname: "/d/abc" },
    });
    expect(out.properties).toMatchObject({ $current_url: "https://andozaai.uz/d/:token", $pathname: "/d/:token" });
  });
});

describe("Yandex Metrika", () => {
  it("adds the tag once and inits without webvisor", () => {
    initAnalytics({ ...PROD, VITE_YM_ID: "987654" });
    initAnalytics({ ...PROD, VITE_YM_ID: "987654" });
    expect(document.querySelectorAll(`script[src="${YM_SCRIPT_SRC}"]`)).toHaveLength(1);
    expect(window.ym?.a?.[0]).toEqual([
      987654,
      "init",
      expect.objectContaining({ webvisor: false, clickmap: true, trackLinks: true, defer: true }),
    ]);
  });

  it("sends a hit per route with the previous page as referer", () => {
    initAnalytics({ ...PROD, VITE_YM_ID: "987654" });
    trackPageview("https://andozaai.uz/");
    trackPageview("https://andozaai.uz/ustalar");
    const hits = (window.ym?.a ?? []).filter((c) => c[1] === "hit");
    expect(hits[1]).toEqual([987654, "hit", "https://andozaai.uz/ustalar", { referer: "https://andozaai.uz/" }]);
  });
});

describe("consent withdrawn", () => {
  it("stops PostHog, switches the Yandex counter off and sends nothing more", async () => {
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test", VITE_YM_ID: "987654" });
    trackPageview("https://andozaai.uz/");
    disableAnalytics();
    trackPageview("https://andozaai.uz/dokon");
    identifyUser("u1");
    await flush();
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);
    expect(window.disableYaCounter987654).toBe(true);
    expect(posthog.capture).toHaveBeenCalledTimes(1);
    expect(posthog.identify).not.toHaveBeenCalled();
  });

  it("accepting again in the same page switches both back on", async () => {
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test", VITE_YM_ID: "987654" });
    disableAnalytics();
    initAnalytics({ ...PROD, VITE_POSTHOG_KEY: "phc_test", VITE_YM_ID: "987654" });
    trackPageview("https://andozaai.uz/ustalar");
    await flush();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.opt_in_capturing).toHaveBeenCalledTimes(1);
    expect(window.disableYaCounter987654).toBe(false);
    expect(posthog.capture).toHaveBeenCalledWith("$pageview", { $current_url: "https://andozaai.uz/ustalar" });
  });
});

describe("sanitizeUrl", () => {
  it("keeps ordinary paths, utm and lang, drops other params and the hash", () => {
    expect(sanitizeUrl("https://andozaai.uz/studio/r1/ichkarida?focus=1&lang=ru#x")).toBe(
      "https://andozaai.uz/studio/r1/ichkarida?lang=ru",
    );
  });
});
