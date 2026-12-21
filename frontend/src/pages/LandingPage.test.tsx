import { afterEach, describe, expect, it, vi } from "vitest";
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

  it("opens the sample room's wallpaper step from «Demoni ko'rish»", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: page.demo }));
    expect(jumpToDemo).toHaveBeenCalled();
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
