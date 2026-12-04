import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SmetaWaitlistPage from "./SmetaWaitlistPage";
import { applyLanguage } from "@/i18n";
import uz from "@/i18n/locales/uz.json";
import ru from "@/i18n/locales/ru.json";
import en from "@/i18n/locales/en.json";
import { ApiError } from "@/lib/api/client";
import { VISITOR_KEY } from "@/lib/waitlist";

const api = vi.hoisted(() => ({ postWaitlistVisit: vi.fn(), postWaitlistSignup: vi.fn() }));
vi.mock("@/lib/api", () => Object.fromEntries(Object.entries(api).map(([k, v]) => [k, (...a: unknown[]) => v(...a)])));

const VID = "11111111-2222-4333-8444-555555555555";

function visitorAs(variant: "a" | "b", source: string | null = null) {
  localStorage.setItem(VISITOR_KEY, JSON.stringify({ id: VID, variant, source }));
}

function open(url = "/smeta") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <SmetaWaitlistPage />
    </MemoryRouter>,
  );
}

const phoneInput = () => screen.getByPlaceholderText("+998 90 123 45 67");
const submit = () => fireEvent.click(screen.getAllByRole("button", { name: uz.waitlist.cta }).at(-1)!);

beforeEach(() => {
  localStorage.clear();
  api.postWaitlistVisit.mockReset().mockResolvedValue(undefined);
  api.postWaitlistSignup.mockReset().mockResolvedValue({ ok: true });
});

describe("price variant", () => {
  it("shows 39 000 to variant a", () => {
    visitorAs("a");
    open();
    expect(screen.getAllByText(/39\s000/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/59\s000/)).toBeNull();
  });

  it("shows 59 000 to variant b", () => {
    visitorAs("b");
    open();
    expect(screen.getAllByText(/59\s000/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/39\s000/)).toBeNull();
  });

  it("counts the visit once, anonymously, with the link's source", async () => {
    open("/smeta?utm_source=zhk-chat");
    await waitFor(() => expect(api.postWaitlistVisit).toHaveBeenCalledTimes(1));
    const sent = api.postWaitlistVisit.mock.calls[0][0];
    expect(Object.keys(sent).sort()).toEqual(["language", "utm_source", "variant", "visitor_id"]);
    expect(sent.utm_source).toBe("zhk-chat");
    expect(sent.language).toBe("uz");
  });

  it("the button says no money is taken now", () => {
    open();
    expect(screen.getAllByRole("button", { name: "Navbatga yozilish — ishga tushganda to'laysiz" }).length).toBeGreaterThan(0);
  });
});

describe("honest copy", () => {
  const all = (o: unknown): string[] =>
    typeof o === "string" ? [o] : o && typeof o === "object" ? Object.values(o).flatMap(all) : [];

  it.each([["uz", uz], ["ru", ru], ["en", en]])("%s has no exact-estimate or 100+ shops claim", (_, file) => {
    const texts = all((file as typeof uz).waitlist).join("\n");
    expect(texts).not.toMatch(/aniq smeta|точн\w* смет|exact estimate|100\+/i);
    expect(texts).not.toMatch(/eski narx|старая цена|old price/i);
  });

  it("says prices are approximate", () => {
    open();
    expect(screen.getAllByText(/taxminiy/i).length).toBeGreaterThan(0);
  });
});

describe("signup form", () => {
  it("sends the phone, the variant and the answers", async () => {
    visitorAs("b", "diaspora");
    open();
    fireEvent.change(phoneInput(), { target: { value: "+998 90 000 00 00" } });
    fireEvent.click(screen.getByRole("radio", { name: uz.waitlist.form.apartmentKorobka }));
    fireEvent.click(screen.getByRole("radio", { name: uz.waitlist.form.yes }));
    submit();
    await waitFor(() => expect(api.postWaitlistSignup).toHaveBeenCalled());
    expect(api.postWaitlistSignup.mock.calls[0][0]).toEqual({
      contact_kind: "phone",
      contact: "+998 90 000 00 00",
      visitor_id: VID,
      variant: "b",
      utm_source: "diaspora",
      language: "uz",
      apartment_state: "korobka",
      from_abroad: true,
      website: "",
    });
    expect(await screen.findByText(uz.waitlist.form.done.title)).toBeInTheDocument();
  });

  it("takes a Telegram username instead", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Telegram" }));
    fireEvent.change(screen.getByPlaceholderText("@username"), { target: { value: "@test_user" } });
    submit();
    await waitFor(() => expect(api.postWaitlistSignup).toHaveBeenCalled());
    const sent = api.postWaitlistSignup.mock.calls[0][0];
    expect(sent.contact_kind).toBe("telegram");
    expect(sent.contact).toBe("@test_user");
    expect(sent.apartment_state).toBeNull();
    expect(sent.from_abroad).toBeNull();
  });

  it("stops a bad phone before sending", async () => {
    open();
    fireEvent.change(phoneInput(), { target: { value: "12345" } });
    submit();
    expect(await screen.findByText(uz.waitlist.form.errors.phone)).toBeInTheDocument();
    expect(api.postWaitlistSignup).not.toHaveBeenCalled();
  });

  it("explains a rate limit", async () => {
    api.postWaitlistSignup.mockRejectedValue(new ApiError("{}", 429));
    open();
    fireEvent.change(phoneInput(), { target: { value: "90 000 00 00" } });
    submit();
    expect(await screen.findByText(uz.waitlist.form.errors.rateLimit)).toBeInTheDocument();
  });

  it("shows a general error when sending fails", async () => {
    api.postWaitlistSignup.mockRejectedValue(new Error("offline"));
    open();
    fireEvent.change(phoneInput(), { target: { value: "90 000 00 00" } });
    submit();
    expect(await screen.findByText(uz.waitlist.form.errors.generic)).toBeInTheDocument();
  });
});

describe("in Russian", () => {
  beforeEach(() => applyLanguage("ru"));
  afterEach(() => applyLanguage("uz"));

  it("takes its texts from ru.json and sends ru", async () => {
    open();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(ru.waitlist.title);
    await waitFor(() => expect(api.postWaitlistVisit).toHaveBeenCalled());
    expect(api.postWaitlistVisit.mock.calls[0][0].language).toBe("ru");
  });
});
