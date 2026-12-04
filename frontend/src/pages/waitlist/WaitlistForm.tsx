import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { currentLanguage } from "@/i18n";
import { postWaitlistSignup } from "@/lib/api";
import { ApiError } from "@/lib/api/client";
import type { Visitor } from "@/lib/waitlist";

type Kind = "phone" | "telegram";
type Apartment = "korobka" | "secondary";
type ErrorKey = "phone" | "telegram" | "rateLimit" | "generic";

// The same rules the server applies (app/services/waitlist.py), checked first so a typo is
// caught without a round trip.
export function validContact(kind: Kind, raw: string): boolean {
  const value = raw.trim();
  if (kind === "phone") {
    let digits = value.replace(/[\s\-().+]/g, "");
    if (!/^\d+$/.test(digits)) return false;
    if (digits.length === 9) digits = "998" + digits;
    return digits.length === 12 && digits.startsWith("998");
  }
  const name = value.replace(/^(https?:\/\/)?(www\.)?t(elegram)?\.me\//i, "").replace(/^@/, "").replace(/\/$/, "").toLowerCase();
  return /^[a-z][a-z0-9_]{4,31}$/.test(name);
}

function Choice<T extends string>({ name, value, current, onPick, label }: {
  name: string; value: T; current: T | null; onPick(v: T): void; label: string;
}) {
  const on = current === value;
  return (
    <label
      className={`flex flex-1 cursor-pointer items-center justify-center rounded-xl px-3 py-2.5 text-center text-sm font-semibold ring-1 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#2563eb] ${
        on ? "bg-neutral-900 text-white ring-neutral-900" : "bg-white text-neutral-700 ring-black/10 hover:bg-neutral-50"
      }`}
    >
      <input type="radio" name={name} value={value} checked={on} onChange={() => onPick(value)} className="sr-only" />
      {label}
    </label>
  );
}

export default function WaitlistForm({ visitor, price }: { visitor: Visitor; price: string }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>("phone");
  const [contact, setContact] = useState("");
  const [apartment, setApartment] = useState<Apartment | null>(null);
  const [abroad, setAbroad] = useState<"yes" | "no" | null>(null);
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<ErrorKey | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!validContact(kind, contact)) {
      setProblem(kind);
      return;
    }
    setProblem(null);
    setSending(true);
    try {
      await postWaitlistSignup({
        contact_kind: kind,
        contact: contact.trim(),
        visitor_id: visitor.id,
        variant: visitor.variant,
        utm_source: visitor.source,
        language: currentLanguage(),
        apartment_state: apartment,
        from_abroad: abroad === null ? null : abroad === "yes",
        website,
      });
      setDone(true);
    } catch (e) {
      setProblem(e instanceof ApiError && e.status === 429 ? "rateLimit" : e instanceof ApiError && e.status === 422 ? kind : "generic");
    } finally {
      setSending(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="rounded-3xl bg-white/90 p-7 text-center ring-1 ring-black/5 shadow-[0_22px_50px_-24px_rgba(30,41,59,0.35)]">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-2xl text-emerald-500" aria-hidden>✓</div>
        <h2 className="mt-4 text-2xl font-extrabold tracking-tight">{t("waitlist.form.done.title")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-neutral-600">{t("waitlist.form.done.text")}</p>
        <Link to="/login" className="mt-6 inline-flex rounded-full bg-neutral-900 px-6 py-3 text-sm font-bold text-white hover:bg-neutral-800">
          {t("waitlist.form.done.tryFree")}
        </Link>
      </div>
    );
  }

  const fieldId = kind === "phone" ? "waitlist-phone" : "waitlist-telegram";

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="rounded-3xl bg-white/90 p-6 ring-1 ring-black/5 shadow-[0_22px_50px_-24px_rgba(30,41,59,0.35)] sm:p-8"
    >
      <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t("waitlist.form.heading")}</h2>
      <p className="mt-1 text-sm text-neutral-600">{t("waitlist.form.subtitle")}</p>

      <fieldset className="mt-5">
        <legend className="sr-only">{t("waitlist.form.kindLabel")}</legend>
        <div className="flex gap-2">
          <Choice<Kind> name="kind" value="phone" current={kind} onPick={(v) => { setKind(v); setProblem(null); }} label={t("waitlist.form.kindPhone")} />
          <Choice<Kind> name="kind" value="telegram" current={kind} onPick={(v) => { setKind(v); setProblem(null); }} label="Telegram" />
        </div>
      </fieldset>

      <label htmlFor={fieldId} className="mt-4 block text-sm font-semibold text-neutral-800">
        {t(kind === "phone" ? "waitlist.form.phoneLabel" : "waitlist.form.telegramLabel")}
      </label>
      <input
        id={fieldId}
        key={fieldId}
        type={kind === "phone" ? "tel" : "text"}
        inputMode={kind === "phone" ? "tel" : "text"}
        autoComplete={kind === "phone" ? "tel" : "off"}
        autoCapitalize="none"
        spellCheck={false}
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        placeholder={t(kind === "phone" ? "waitlist.form.phonePlaceholder" : "waitlist.form.telegramPlaceholder")}
        aria-invalid={problem === kind}
        aria-describedby={problem ? "waitlist-error" : undefined}
        className="mt-1.5 w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-base outline-none focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/20"
      />

      <fieldset className="mt-5">
        <legend className="text-sm font-semibold text-neutral-800">
          {t("waitlist.form.apartmentLabel")} <span className="font-normal text-neutral-400">· {t("waitlist.form.optional")}</span>
        </legend>
        <div className="mt-1.5 flex gap-2">
          <Choice<Apartment> name="apartment" value="korobka" current={apartment} onPick={setApartment} label={t("waitlist.form.apartmentKorobka")} />
          <Choice<Apartment> name="apartment" value="secondary" current={apartment} onPick={setApartment} label={t("waitlist.form.apartmentSecondary")} />
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="text-sm font-semibold text-neutral-800">
          {t("waitlist.form.abroadLabel")} <span className="font-normal text-neutral-400">· {t("waitlist.form.optional")}</span>
        </legend>
        <div className="mt-1.5 flex gap-2">
          <Choice<"yes" | "no"> name="abroad" value="yes" current={abroad} onPick={setAbroad} label={t("waitlist.form.yes")} />
          <Choice<"yes" | "no"> name="abroad" value="no" current={abroad} onPick={setAbroad} label={t("waitlist.form.no")} />
        </div>
      </fieldset>

      {/* Honeypot: off-screen and out of the tab order; people never fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      {problem && (
        <p id="waitlist-error" role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">
          {t(`waitlist.form.errors.${problem}`)}
        </p>
      )}

      <button
        type="submit"
        disabled={sending}
        className="mt-6 w-full rounded-full bg-[#2563eb] px-5 py-3.5 text-sm font-bold text-white shadow-[0_16px_35px_-12px_rgba(37,99,235,0.7)] transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
      >
        {sending ? t("waitlist.form.sending") : t("waitlist.cta")}
      </button>
      <p className="mt-2 text-center text-xs text-neutral-500">
        {price} · {t("waitlist.priceNote")}
      </p>
      <p className="mt-3 text-center text-xs leading-relaxed text-neutral-500">{t("waitlist.form.consent")}</p>
    </form>
  );
}
