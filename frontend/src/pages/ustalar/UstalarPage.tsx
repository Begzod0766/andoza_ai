import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { getUstalar, createLead } from "@/lib/api";
import { isUzPhone } from "@/lib/phone";
import { useTranslation } from "react-i18next";
import { intlLocale } from "@/i18n";
import { ArrowUpRight, BadgeCheck, ChevronDown, Star } from "lucide-react";
import type { Usta, UstalarParams } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import "@/styles/accountDirectory.css";
import { useGuestGate } from "@/lib/guestGate";

function StarRating({ rating }: { rating: number }) {
  return (
    <span className="directory-rating">
      <Star size={14} strokeWidth={1.5} aria-hidden="true" />
      {rating.toFixed(1)}
    </span>
  );
}

function UstaCard({
  usta,
  onContact,
}: {
  usta: Usta;
  onContact: (usta: Usta) => void;
}) {
  const { t } = useTranslation()
  return (
    <article className="quiet-panel directory-card">
      <div className="directory-card-header">
        <div className="quiet-avatar" aria-hidden="true">
          {usta.avatar_url
            ? <img src={usta.avatar_url} alt="" loading="lazy" />
            : usta.name?.[0]?.toLocaleUpperCase(intlLocale()) ?? "U"}
        </div>
        <div className="min-w-0">
          <h2>{usta.name}</h2>
          <div className="directory-reputation">
            <StarRating rating={usta.rating} />
            {usta.verified && (
              <span className="directory-verified">
                <BadgeCheck size={15} strokeWidth={1.6} aria-hidden="true" />
                {t("ustalar.verified")}
              </span>
            )}
          </div>
        </div>
      </div>

      <dl className="directory-facts">
        <div>
          <dt>{t("ustalar.tajriba")}</dt>
          <dd>{usta.jobs_count}</dd>
        </div>
        <div>
          <dt>{t("ustalar.narx")}</dt>
          <dd>{usta.price_min.toLocaleString(intlLocale())} – {usta.price_max.toLocaleString(intlLocale())}</dd>
          <dd className="directory-unit">{t("ustalar.soum_m2")}</dd>
        </div>
      </dl>

      <button type="button" className="quiet-action quiet-action-primary directory-contact" onClick={() => onContact(usta)}>
        {t("ustalar.usta_chaqirish")}
        <ArrowUpRight size={16} strokeWidth={1.6} aria-hidden="true" />
      </button>
    </article>
  );
}

interface ContactModalProps {
  usta: Usta;
  /** The room the request is about (opened from its smeta), so the usta gets the room and its estimate. */
  roomId?: string;
  onClose: () => void;
}

function ContactModal({ usta, roomId, onClose }: ContactModalProps) {
  const { t } = useTranslation()
  const [message, setMessage] = useState("");
  const [phone, setPhone] = useState("");
  const [success, setSuccess] = useState(false);
  const [phoneError, setPhoneError] = useState(false);
  const { promptIfRequired } = useGuestGate();

  const mutation = useMutation({
    mutationFn: () =>
      createLead({ usta_id: usta.id, room_id: roomId, message, contact_phone: phone }),
    onSuccess: () => setSuccess(true),
    // A guest of the app (seen only now, e.g. a stale session) gets the sign-up prompt.
    onError: (err) => {
      if (promptIfRequired(err)) {
        mutation.reset();
        onClose();
      }
    },
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="quiet-panel w-full max-w-md p-5">
        {success ? (
          <div className="text-center py-6">
            <p className="text-4xl mb-4">✓</p>
            <h3 className="text-lg font-bold text-success mb-2">
              {t("ustalar.muvaffaqiyat")}
            </h3>
            <Button className="mt-4" onClick={onClose}>{t("common.yopish")}</Button>
          </div>
        ) : (
          <>
            <h2 className="mb-4 text-lg font-semibold text-ink">
              {t("ustalar.boglaning_ism", { name: usta.name })}
            </h2>
            <div className="space-y-3">
              <label className="block">
                <span className="text-sm font-medium text-ink-muted">
                  {t("auth.telefon")}
                </span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => { setPhone(e.target.value); setPhoneError(false); }}
                  placeholder={t("auth.telefon_placeholder")}
                  className="mt-1 block w-full rounded-lg border border-line bg-card-soft px-3 py-2.5 text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium text-ink-muted">
                  {t("ustalar.izoh")}
                </span>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={3}
                  className="mt-1 block w-full resize-none rounded-lg border border-line bg-card-soft px-3 py-2.5 text-ink focus:outline-none focus:ring-2 focus:ring-brand"
                  placeholder={t("ustalar.izoh_placeholder")}
                />
              </label>
            </div>
            {phoneError ? (
              <p role="alert" className="mt-3 text-sm text-red-600">{t("common.telefon_xato")}</p>
            ) : mutation.isError && (
              <p role="alert" className="mt-3 text-sm text-red-600">{t("errors.nomalum_xato")}</p>
            )}
            <div className="mt-5 flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={onClose}>{t("common.bekor")}</Button>
              <Button
                className="flex-1"
                onClick={() => (isUzPhone(phone) ? mutation.mutate() : setPhoneError(true))}
                disabled={mutation.isPending || !phone}
              >
                {mutation.isPending ? t("common.yuklanmoqda") : t("ustalar.yuborish")}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const SORT_OPTIONS: { key: UstalarParams["sort"]; label: "ustalar.hammasi" | "ustalar.eng_yaxshi" | "ustalar.narxi_arzon" | "ustalar.narxi_qimmat" }[] = [
  { key: undefined, label: "ustalar.hammasi" },
  { key: "rating", label: "ustalar.eng_yaxshi" },
  { key: "price_asc", label: "ustalar.narxi_arzon" },
  { key: "price_desc", label: "ustalar.narxi_qimmat" },
];

export default function UstalarPage() {
  const { t } = useTranslation()
  const [sort, setSort] = useState<UstalarParams["sort"]>(undefined);
  const [selectedUsta, setSelectedUsta] = useState<Usta | null>(null);
  const roomId = useSearchParams()[0].get("room") ?? undefined;
  // Contacting an usta needs a phone and an account: a guest of the app signs up first.
  const { gate } = useGuestGate();
  const contact = (usta: Usta) => {
    if (!gate("contact")) setSelectedUsta(usta);
  };

  const { data: ustalar = [], isLoading, isError } = useQuery({
    queryKey: ["ustalar", sort],
    queryFn: () => getUstalar({ sort }),
  });

  return (
    <div className="quiet-workspace" data-page="directory">
      <header className="quiet-page-header">
        <div>
          <h1>{t("ustalar.sarlavha")}</h1>
          <p>{t("ustalar.tavsif")}</p>
        </div>
        <label className="directory-sort" role="group" aria-label={t("ustalar.saralash")}>
          <span>{t("ustalar.saralash")}</span>
          <select value={sort ?? ""} aria-label={t("ustalar.saralash")}
            onChange={event => setSort(SORT_OPTIONS.find(option => (option.key ?? "") === event.target.value)?.key)}>
            {SORT_OPTIONS.map(option => <option key={option.key ?? ""} value={option.key ?? ""}>{t(option.label)}</option>)}
          </select>
          <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
        </label>
      </header>

      {isLoading && (
        <div className="directory-grid" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="quiet-panel directory-loading" />)}
        </div>
      )}
      {isError && <p role="alert" className="quiet-panel quiet-empty text-red-500">{t("errors.tarmoq_xatosi")}</p>}
      {!isLoading && !isError && ustalar.length === 0 && (
        <p className="quiet-panel quiet-empty" role="status">{t("empty.ustalar_yoq")}</p>
      )}
      {ustalar.length > 0 && !isError && (
        <div className="directory-grid">
          {ustalar.map(usta => <UstaCard key={usta.id} usta={usta} onContact={contact} />)}
        </div>
      )}

      {selectedUsta && (
        <ContactModal
          usta={selectedUsta}
          roomId={roomId}
          onClose={() => setSelectedUsta(null)}
        />
      )}
    </div>
  );
}
