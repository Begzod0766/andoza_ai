import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getMaterials } from "@/lib/api";
import type { Material } from "@/lib/api";
import { intlLocale } from "@/i18n";
import { useRoomStore } from "@/store/roomStore";
import type { WallElement } from "@/store/types";
import { clearShopPick, shopOpeningCategory, shopOpeningChoices, shopOpeningPhoto, shopPickPatch } from "@/lib/shopOpenings";
import { textureThumbProps } from "@/lib/sharedWallTexture";

/**
 * «Do'kondan tanlang» in a held door's or window's sheet (seller catalogue step 2, 2026-12-14):
 * the shops' approved doors (windows for a window or a balcony door) whose size fits the opening
 * (lib/shopOpenings), each with its photo, shop, size and price per piece. A pick puts the product
 * on the opening — the 3D lays its photo on the leaf or in the window, the estimate prices it — and
 * «Olib tashlash» takes it off, back to the built-in style.
 */
export function ShopOpeningPicker({ wallId, el, hideEmpty }: { wallId: string; el: WallElement; hideEmpty?: boolean }) {
  const { t } = useTranslation();
  const updateElement = useRoomStore((s) => s.updateElement);
  const category = shopOpeningCategory(el.type);
  const { data: products = [], isSuccess } = useQuery({
    queryKey: ["materials", category, "openings"],
    queryFn: () => getMaterials({ category, per_page: 100 }),
    staleTime: 10 * 60 * 1000,
  });
  const choices = shopOpeningChoices(products, el);
  if (hideEmpty && !choices.length && !el.shopMaterialId) return null
  const kind = category === "eshik" ? t("studio.opening.shop_kind_door") : t("studio.opening.shop_kind_window");

  function pick(m: Material) {
    updateElement(wallId, el.id, { ...shopPickPatch(m), ...(el.styleId?.startsWith("glb:") ? { styleId: undefined } : {}) });
  }

  return (
    // The opening sheet is always light (OpeningSheet's own white and grey), so this list keeps fixed
    // light-sheet colours, not the theme's ink: at night ink is near-white and the picked card's name
    // read white on lavender (seller E2E, 2026-12-14). Name gray-900 / details gray-600 on brand-tint.
    <div className="mt-3" data-testid="shop-opening-picker">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{t("studio.dokondan_tanlang")}</h3>
        {el.shopMaterialId && (
          <button
            onClick={() => updateElement(wallId, el.id, clearShopPick())}
            className="text-[12px] font-bold text-[#E5484D] px-2 min-h-11 rounded-lg"
          >
            {t("studio.opening.shop_clear")}
          </button>
        )}
      </div>
      {isSuccess && choices.length === 0 ? (
        <p className="text-xs text-gray-600">{t("studio.opening.shop_none", { kind })}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2" role="listbox" aria-label={t("studio.dokondan_tanlang")}>
            {choices.map((m) => {
              const active = el.shopMaterialId === m.id;
              const photo = shopOpeningPhoto(m);
              return (
                <button
                  key={m.id}
                  onClick={() => pick(m)}
                  role="option"
                  aria-selected={active}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-card text-left border-2 transition-colors ${
                    active ? "border-brand bg-brand-tint" : "border-gray-200 bg-white hover:border-brand/40"
                  }`}
                >
                  {photo ? (
                    <img {...textureThumbProps(photo)} alt="" loading="lazy" draggable={false}
                      className="w-9 h-12 rounded-md flex-shrink-0 object-cover border border-gray-200" />
                  ) : (
                    <div className="w-9 h-12 rounded-md flex-shrink-0 bg-[#D8D3C8]" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{m.name_uz}</p>
                    <p className="text-xs text-gray-600 truncate">
                      {[m.store_name, t("studio.opening.shop_size", { w: m.width_mm, h: m.height_mm })].filter(Boolean).join(" · ")}
                    </p>
                    <p className="text-xs font-semibold text-gray-900">
                      {t("studio.opening.shop_price", { price: m.price_uzs.toLocaleString(intlLocale()) })}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          {choices.length > 0 && <p className="text-[11px] text-gray-600 mt-1.5">{t("studio.opening.shop_note")}</p>}
        </>
      )}
    </div>
  );
}
