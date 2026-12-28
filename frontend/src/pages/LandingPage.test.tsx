import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { applyLanguage } from "@/i18n";
import uz from "@/i18n/locales/uz.json";
import ru from "@/i18n/locales/ru.json";

// The canvases and the scroll demo need a real browser (e2e/landing.spec.ts); here only the markup.
const setLanguage = vi.fn();
const jumpToDemo = vi.fn();
vi.mock("./landing/heroEngine", () => ({ startHero: () => ({ setLanguage, dispose() {} }) }));
vi.mock("./landing/studioEngine", () => ({ startStudio: () => ({ setLanguage, jumpToDemo, dispose() {} }) }));

import LandingPage from "./LandingPage";

// jsdom has no matchMedia; the page asks it for the reduced-motion preference.
vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));

afterEach(() => applyLanguage("uz"));

const page = uz.landing.page;
const renderPage = () => render(<MemoryRouter><LandingPage /></MemoryRouter>);
const hrefs = (name: string) => screen.getAllByRole("link", { name }).map((a) => a.getAttribute("href"));

describe("landing links", () => {
  it("signs in at /login and starts a room at /scan/draw (the account comes only when it is saved)", () => {
    renderPage();
    expect(new Set(hrefs(page.login))).toEqual(new Set(["/login"]));
    expect(new Set(hrefs(page.start))).toEqual(new Set(["/scan/draw"]));
    expect(new Set(hrefs(page.createRoom))).toEqual(new Set(["/scan/draw"]));
  });

  it("sends Do'kon and Ustalar to their sections and keeps the legal pages and cookie settings", () => {
    renderPage();
    const footer = within(screen.getByRole("contentinfo"));
    expect(footer.getByRole("link", { name: page.shop })).toHaveAttribute("href", "/dokon");
    expect(footer.getByRole("link", { name: page.workers })).toHaveAttribute("href", "/ustalar");
    expect(footer.getByRole("link", { name: uz.landing.footer.privacy })).toHaveAttribute("href", "/privacy");
    expect(footer.getByRole("link", { name: uz.landing.footer.credits })).toHaveAttribute("href", "/mualliflar");
    expect(footer.getByRole("link", { name: uz.landing.footer.deleteAccount })).toHaveAttribute("href", "/delete-account");
    expect(footer.getByRole("button", { name: uz.consent.settings })).toBeInTheDocument();
  });

  it("opens the sample room's wallpaper step from the interactive demo", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: page.demo }));
    expect(jumpToDemo).toHaveBeenCalled();
  });

  it("offers both phone stores and the device-aware QR destination, even when arriving via a shared link", () => {
    renderPage();
    const app = within(screen.getByRole("region", { name: page.appTitle }));
    expect(new Set(hrefs(page.appLink))).toEqual(new Set(["#app"]));
    expect(hrefs(page.appNav)).toEqual(["#app"]);
    expect(app.getByRole("link", { name: page.qrHint })).toHaveAttribute("href", "/app/landing");
    const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8");
    for (const store of [/App Store/, /Google Play/]) {
      const url = app.getByRole("link", { name: store }).getAttribute("href")!;
      expect(url).toMatch(/^https:\/\/(apps\.apple|play\.google)\.com\//);
      const { pathname, searchParams: params } = new URL(url);
      if (url.includes("play.google.com")) {
        expect(read("public/app.html")).toContain(url.split("&utm_source=")[0]);
        expect(params.get("utm_campaign")).toBe("andoza_landing");
        expect(new URLSearchParams(params.get("referrer")!).get("utm_source")).toBe("andozaai.uz");
      } else {
        expect(pathname).toMatch(/\/id6833439406$/);
        expect(read("public/app.html")).toContain("id6833439406");
        expect(params.get("ct")).toBe("andoza_landing");
        expect(params.get("pt")).toBe("129781623");
        expect(params.get("mt")).toBe("8");
      }
      expect(read("nginx.conf")).toContain(url);
      expect(read("public/app.html")).not.toContain("andoza_landing");
    }
  });

  it("does not offer the native app for download inside its own WebView", () => {
    try {
      const { container } = render(<MemoryRouter initialEntries={["/landing?app=1"]}><LandingPage /></MemoryRouter>);
      expect(container.querySelector('#app, a[href="#app"]')).toBeNull();
      expect(container.querySelector(".hero .cta a")).toHaveAttribute("href", "/scan/draw");
    } finally {
      sessionStorage.removeItem("andoza.embeddedApp");
    }
  });

  it("points nowhere at the old login placeholder of the prototype", () => {
    const { container } = renderPage();
    expect(container.querySelector('a[href^="https://andozaai.uz"]')).toBeNull();
  });
});

describe("landing language", () => {
  it("follows the site's language picker and tells the engines to redraw", () => {
    renderPage();
    setLanguage.mockClear();
    fireEvent.change(screen.getByRole("combobox", { name: page.language }), { target: { value: "ru" } });
    expect(document.documentElement.lang).toBe("ru");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(ru.landing.page.blue);
    expect(setLanguage).toHaveBeenCalled();
    expect(document.title).toBe(ru.landing.page.metaTitle);
  });
});

describe("landing copy", () => {
  it("makes no ±1 cm or «verified craftsmen» claims and does not push PRO as recommended", () => {
    const { container } = renderPage();
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/±\s*1\s*sm|tekshirilgan ustalar|tavsiya/i);
  });
});
