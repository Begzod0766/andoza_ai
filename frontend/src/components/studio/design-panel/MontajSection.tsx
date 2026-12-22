import { useRoomStore } from "@/store/roomStore";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { ElectricalType, PlacedElectrical } from "@/store/roomStore";
import { wallNumber } from "@/lib/wallLabel";
import { KITCHEN_HOOD_MM } from "@/pages/studio/placement/constants";
import { ShopPickList, type ElectricalSmetaKey } from "./ShopPickList";

/** What each electrical point is called, in the order they are listed. */
const ELECTRICAL_LABELS = {
  socket1: "studio.dp.el_socket1",
  socket2: "studio.dp.el_socket2",
  socket_media: "studio.dp.el_socket_media",
  socket_power: "studio.dp.el_socket_power",
  switch1: "studio.dp.el_switch1",
  switch2: "studio.dp.el_switch2",
  ac: "studio.dp.el_ac",
  panel: "studio.dp.el_panel",
} as const satisfies Record<ElectricalType, string>;
const ORDER = Object.keys(ELECTRICAL_LABELS) as ElectricalType[];

/** The estimate line each device is priced on (backend smeta._ELECTRICAL_DEVICES); a shop's product
 *  picked for it prices every device of that type in the room. The air conditioner has none. */
const SHOP_KEYS: Partial<Record<ElectricalType, ElectricalSmetaKey>> = {
  socket1: "rozetka",
  socket2: "rozetka_2",
  socket_media: "rozetka_media",
  socket_power: "rozetka_kuch",
  switch1: "vyklyuchatel",
  switch2: "vyklyuchatel_2",
  panel: "shchit",
};

/** Where on the wall, in the units a person measures with: "Devor A · 30 sm balandlikda". */
function describe(t: TFunction, e: PlacedElectrical): string {
  const where = t("studio.dp.el_where", { wall: wallNumber(e.wallId), cm: Math.round(e.heightMm / 10) });
  // A hood's socket is a plain socket hung high (lib placement CATALOG): said so (kitchen re-check R5).
  return e.type === "socket1" && e.heightMm >= KITCHEN_HOOD_MM ? `${where} · ${t("studio.placement.dev.socket_hood")}` : where;
}

/**
 * "Montaj" phase — the electrical points placed on the walls: sockets, switches,
 * the air conditioner and the panel. They are put there from the 3D view (tap a
 * wall, pick one), and each one is wiring the estimate counts, so this is where
 * to see what is in the room and take one off.
 */
export function MontajSection({ compact = false }: {
  /** Below the radiators (no points yet): the empty note is a short line, not a centred block. */
  compact?: boolean;
} = {}) {
  const { t } = useTranslation();
  const electricals = useRoomStore((s) => s.electricals);
  const removeElectrical = useRoomStore((s) => s.removeElectrical);

  if (electricals.length === 0 && compact) {
    return (
      <section data-testid="montaj-empty" className="mt-4 pt-3 border-t border-line space-y-1">
        <h3 className="text-sm font-semibold text-ink">{t("studio.dp.el_none")}</h3>
        <p className="text-[13px] leading-snug text-ink-muted">{t("studio.dp.el_none_text")}</p>
      </section>
    );
  }
  if (electricals.length === 0) {
    return (
      <section data-testid="montaj-empty" className="space-y-2 py-6 text-center">
        <p className="text-sm font-semibold text-ink">{t("studio.dp.el_none")}</p>
        <p className="text-[11px] leading-snug text-ink-muted">
          {t("studio.dp.el_none_text")}
        </p>
      </section>
    );
  }

  const groups = ORDER.map((type) => ({ type, items: electricals.filter((e) => e.type === type) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <section className="space-y-4">
      <div>
        <h3 className="mb-1 text-sm font-semibold text-ink">{t("studio.dp.el_title", { n: electricals.length })}</h3>
        <p className="text-[11px] leading-snug text-ink-muted">
          {t("studio.dp.el_hint")}
        </p>
      </div>

      {groups.map(({ type, items }) => (
        <div key={type}>
          <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-ink-muted">
            {t(ELECTRICAL_LABELS[type])} · {items.length}
          </span>
          <ul className="space-y-1">
            {items.map((e) => (
              <li
                key={e.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2"
              >
                <span className="text-[12px] text-ink">{describe(t, e)}</span>
                <button
                  type="button"
                  onClick={() => removeElectrical(e.id)}
                  aria-label={t("studio.dp.el_remove_aria", { name: t(ELECTRICAL_LABELS[type]), where: describe(t, e) })}
                  className="min-h-11 px-2 text-xs font-medium text-red-500 hover:text-red-600"
                >
                  {t("studio.dp.el_remove")}
                </button>
              </li>
            ))}
          </ul>
          {SHOP_KEYS[type] && (
            <div className="mt-2">
              <ShopPickList smetaKey={SHOP_KEYS[type]!} title={t("studio.dokondan_tanlang")} />
            </div>
          )}
        </div>
      ))}

      {/* The cable for those points, and the cooker's own 3×6 line when there is a cooker socket. */}
      <ShopPickList smetaKey="kabel" title={t("studio.dp.shop_cable")} />
      {electricals.some((e) => e.type === "socket_power") && (
        <ShopPickList smetaKey="kabel_kuch" title={t("studio.dp.shop_cable_power")} />
      )}
    </section>
  );
}
