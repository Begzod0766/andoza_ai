import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import { getMaterials, type Material } from "@/lib/api/materials";
import { intlLocale } from "@/i18n";
import type { LightTypeId } from "@/lib/lightCatalog";
import type { PlumbingSmetaKey } from "@/lib/plumbingParts";

/** The estimate lines the studio lets the user price with a shop product of their own
 *  choosing: the pick is kept in surfaces["smeta:<key>"], which the smeta engine reads
 *  (app.services.smeta.PICKED_PRODUCT_PREFIX) in place of the shop's cheapest product. */
export type PickableSmetaKey = "gipsokarton" | "profil" | "led_lenta" | "galtel" | "sochiq_quritgich" | "sochiq_quritgich_el" | "suvoq" | "natyajnoy"
  // A skirting board and a radiator (seller catalogue step 6, 2026-12-14).
  | "plintus" | "radiator"
  // The building materials (seller catalogue step 7, 2026-12-14).
  | BuildingSmetaKey
  | ElectricalSmetaKey | PlumbingSmetaKey;

/** The wall devices, cables and light fixtures (seller catalogue step 4, 2026-12-14); a light's
 *  pick prices every light of its type in the room. */
export type ElectricalSmetaKey = "rozetka" | "rozetka_2" | "rozetka_media" | "rozetka_kuch" | "vyklyuchatel"
  | "vyklyuchatel_2" | "shchit" | "kabel" | "kabel_kuch" | `light:${LightTypeId}`;

/** Plaster, putty, primer, tile adhesive, grout, waterproofing, glass backsplash, screed mix, silicone:
 *  a pick prices the estimate's line of that key wherever it is used (smeta BUILDING_PICKABLE_KEYS). */
export type BuildingSmetaKey = "suvoq" | "shpatlyovka" | "grunt" | "plitka_yelimi" | "zatirka" | "gidro_mastika"
  | "gidro_lenta" | "skinali" | "styajka" | "silikon";

export const pickedSurfaceKey = (key: PickableSmetaKey) => `smeta:${key}`;

/**
 * The shop products for one estimate line. Optional rows disappear with no offers. A dedicated
 * panel can request a fallback message so the user still understands the cost. Picking the
 * active product again clears the pick, and the line goes back to the cheapest product.
 *
 * Each product says what one unit of it is (a sheet's size, a piece's length, 2026-12-14 seller
 * ceiling materials) and shows its colour when it has one. `onPick` hears the product picked,
 * or null when the pick is cleared.
 */
export function ShopPickList({ smetaKey, title, onPick, emptyMessage }: {
  emptyMessage?: string;
  smetaKey: PickableSmetaKey;
  title: string;
  onPick?: (product: Material | null) => void;
}) {
  const { t } = useTranslation();
  const surfaceKey = pickedSurfaceKey(smetaKey);
  const picked = useRoomStore((s) => s.surfaces[surfaceKey]);
  const applySurface = useRoomStore((s) => s.applySurface);

  const { data: products = [], isPending, isError, refetch } = useQuery({
    queryKey: ["materials", "smeta_key", smetaKey],
    queryFn: () => getMaterials({ smeta_key: smetaKey, per_page: 20 }),
    staleTime: 10 * 60 * 1000,
  });

  if (!products.length) {
    if (!emptyMessage) return null;
    return (
      <div className="space-y-1 text-sm text-ink-muted">
        <p className="font-medium text-ink">{title}</p>
        <p role="status">{isPending ? t("common.yuklanmoqda") : isError ? t("floorPanel.shopLoadFailed") : emptyMessage}</p>
        {isError && (
          <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => void refetch()}>
            {t("common.qayta_urinish")}
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <span className="text-xs text-ink-muted font-medium block mb-1.5">{title}</span>
      <div className="flex flex-col gap-2" role="listbox" aria-label={title}>
        {products.map((product: Material) => {
          const isActive = picked === product.id;
          return (
            <button
              key={product.id}
              onClick={() => {
                applySurface(surfaceKey, isActive ? "" : product.id);
                onPick?.(isActive ? null : product);
              }}
              role="option"
              aria-selected={isActive}
              className={`w-full flex items-center gap-3 p-2.5 rounded-card text-left border-2 transition-colors ${
                isActive ? "border-brand bg-brand/10" : "border-line hover:border-brand/40"
              }`}
            >
              {product.color_hex && (
                <span
                  aria-hidden
                  data-swatch={product.color_hex}
                  style={{ background: product.color_hex }}
                  className="w-6 h-6 flex-shrink-0 rounded-full border border-line"
                />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">{product.name_uz}</p>
                <p className="text-xs text-ink-muted">
                  {t("common.price_per_unit", { price: product.price_uzs.toLocaleString(intlLocale()), unit: product.unit })}
                  {unitSize(product) ? ` · ${unitSize(product)}` : ""}
                  {product.panel_modules ? ` · ${t("studio.dp.shop_modules", { n: product.panel_modules })}` : ""}
                  {product.sections ? ` · ${t("studio.dp.shop_sections", { n: product.sections })}` : ""}
                  {product.heat_w ? ` · ${t("dokon.mod.material.heat_w", { n: product.heat_w })}` : ""}
                  {product.store_name ? ` · ${product.store_name}` : ""}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** What one selling unit is, when the product says: a sheet's size, else a piece's length or area. */
export function unitSize(m: Material): string | null {
  if (m.cable_mm2) return `3×${m.cable_mm2} mm²`;
  // A water heater's tank, a towel rail's size (2026-12-14).
  if (m.volume_l) return `${m.volume_l} L`;
  if (m.width_mm && m.height_mm && !m.pack_unit) return `${m.width_mm}×${m.height_mm} mm`;
  if (m.width_mm && m.height_mm && m.pack_unit === "m2") return `${m.width_mm}×${m.height_mm} mm`;
  // A skirting board (2026-12-14): a piece's length, then its height × thickness.
  if (m.width_mm && m.height_mm && m.pack_qty && m.pack_unit === "m") return `${m.pack_qty} m · ${m.height_mm}×${m.width_mm} mm`;
  if (m.pack_qty && m.pack_unit === "m") return `${m.pack_qty} m`;
  if (m.pack_qty && m.pack_unit === "m2") return `${m.pack_qty} m²`;
  // A mix by the pack (2026-12-14): «25 kg», «10 l», and what one m² takes when the shop says.
  if (m.pack_qty && (m.pack_unit === "kg" || m.pack_unit === "litr")) {
    const unit = m.pack_unit === "kg" ? "kg" : "l";
    return `${m.pack_qty} ${unit}` + (m.consumption_m2 ? ` · ${m.consumption_m2} ${unit}/m²` : "");
  }
  return null;
}
