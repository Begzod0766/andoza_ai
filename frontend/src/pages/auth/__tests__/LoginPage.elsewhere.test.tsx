import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "@/i18n";
import { useAuthStore } from "@/store/authStore";
import LoginPage from "../LoginPage";

vi.mock("../RegisterBackground", () => ({ default: () => null }));

// small-3 of the recheck of PR #700. Ali is signed in, and the form is opened to go in as Vali: it asks the
// server whether to go on by itself, and the answer came when Vali had pressed "Kirish". The page left for
// Ali's projects, with Vali's sign-in broken off.
const ali = { id: "u1", name: "Ali", created_at: "" };
const vali = { id: "u2", name: "Vali", created_at: "" };
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const replace = vi.fn();
/** The server's answers, sent when the test says so. */
let session: (r: Response) => void;
let signIn: (r: Response) => void;
let google: { callback(r: { credential: string }): void; click_listener?(): void };
const settle = () => act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
const store = (user: unknown) => JSON.stringify({ state: { user, isAuthenticated: true }, version: 0 });
const inOtherTab = (user: unknown) =>
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "uy-tamir-auth", newValue: store(user) })); });

beforeEach(async () => {
  replace.mockClear();
  vi.stubGlobal("location", { href: "http://localhost/login", pathname: "/login", search: "", hash: "", replace });
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit = {}) => new Promise<Response>((ok, no) => {
    if (String(url).endsWith("/auth/me")) session = ok; else signIn = ok;
    init.signal?.addEventListener("abort", () => no(new TypeError("aborted")));
  })));
  google = { callback: () => {} };
  window.google = { accounts: { id: {
    initialize: (config) => { google.callback = config.callback; },
    renderButton: (_, options) => { google.click_listener = options.click_listener as () => void; },
  } } };
  useAuthStore.setState({ user: null, isAuthenticated: false });
  localStorage.setItem("uy-tamir-auth", store(ali)); // signed in, in another tab
  render(
    <MemoryRouter initialEntries={["/login"]}>
      <Routes><Route path="/login" element={<LoginPage />} /><Route path="/projects" element={<p>projects page</p>} /></Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(session).toBeDefined());
  await settle();
});
afterEach(() => { vi.unstubAllGlobals(); delete window.google; localStorage.clear(); });

const type = (placeholder: string, value: string, nth = 0) =>
  fireEvent.change(screen.getAllByPlaceholderText(placeholder)[nth], { target: { value } });
const press = (key: "auth.kirish" | "auth.royxatdan_otish") => {
  const named = screen.getAllByRole("button", { name: i18n.t(key) });
  fireEvent.click(named[named.length - 1]);
};
const ways: [string, () => void][] = [
  ["«Kirish»", () => { type(i18n.t("auth.username_placeholder"), "vali"); type("••••••••", "maxfiy1"); press("auth.kirish"); }],
  ["a registration", () => {
    press("auth.royxatdan_otish"); // to that form
    type(i18n.t("auth.username_placeholder"), "vali"); type("••••••••", "maxfiy1"); type("••••••••", "maxfiy1", 1);
    press("auth.royxatdan_otish");
  }],
  ["Google", () => { act(() => google.callback({ credential: "t" })); }],
];

describe("the sign-in form that goes on by itself", () => {
  it("does, when nobody has begun to sign in", async () => {
    session(json(200, ali));
    await settle();
    expect(replace).toHaveBeenCalledWith("/projects");
  });

  it.each(ways)("not once %s is under way: that decides who is signed in", async (_, begin) => {
    begin();
    session(json(200, ali));
    await settle();
    inOtherTab(ali);
    expect(replace).not.toHaveBeenCalled();
    signIn(json(200, { user: vali }));
    expect(await screen.findByText("projects page")).toBeInTheDocument();
    expect(useAuthStore.getState().user?.id).toBe("u2");
  });

  it("nor while the person is choosing the account in Google's window", async () => {
    act(() => google.click_listener?.());
    session(json(200, ali));
    await settle();
    expect(replace).not.toHaveBeenCalled();
  });

  it("nor after a refused one, but a sign-in in another tab still takes it along", async () => {
    ways[0][1]();
    signIn(json(401, { detail: "no" }));
    expect(await screen.findByText(i18n.t("auth.xato_login"))).toBeInTheDocument();
    session(json(200, ali));
    await settle();
    expect(replace).not.toHaveBeenCalled();
    inOtherTab(ali);
    expect(replace).toHaveBeenCalledWith("/projects");
  });
});
