import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { floorMaterialParams } from "@/lib/floorMaterials";
import { getMaterials } from "@/lib/api";
import type { Material } from "@/lib/api";
import { intlLocale } from "@/i18n";
import { useRoomStore } from "@/store/roomStore";
import { useDebounce } from "@/hooks/useDebounce";
import { applyShopFloorProduct } from "@/features/studio/applyShopFloorProduct";
import { shopTextureUrl } from "@/lib/shopSurfaceTexture";
import { textureThumbProps } from "@/lib/sharedWallTexture";

/**
 * «Do'kondan tanlang» for the floor: the shops' products of the floor's type (parket, laminat,
 * plitka), a seller's tile and parquet among them. Picking one links it for the estimate and lays
 * its photo on the 3D floor (applyShopFloorProduct). Shown by the wall panel's «Pol» target and by
 * the «Pol» stage panel (FloorSection): on a phone the stage panel had none (2026-12-13).
 */
export function ShopFloorPicker({ compact = false }: { compact?: boolean } = {}) {
  const { t } = useTranslation();
  const floorType = useRoomStore((s) => s.designState.floorType);
  const surfaces = useRoomStore((s) => s.surfaces);
  const [floorQuery, setFloorQuery] = React.useState("");
  const debouncedFloorQuery = useDebounce(floorQuery, 300);

  // Real do'kon-managed floor covering, filtered to the category matching
  // the currently-selected floor type. "concrete" has no do'kon category —
  // a bare screed has no covering to price, so no query/picker for it.
  const FLOOR_TYPE_TO_MATERIAL_CATEGORY: Record<string, string> = {
    parquet: "parket",
    laminate: "laminat",
    tile: "plitka",
  };
  const floorMaterialCategory = FLOOR_TYPE_TO_MATERIAL_CATEGORY[floorType];
  const { data: floorProducts = [], isPending, isError, refetch } = useQuery({
    queryKey: ["materials", floorMaterialCategory, debouncedFloorQuery],
    queryFn: () => getMaterials(floorMaterialParams(floorMaterialCategory!, debouncedFloorQuery)),
    enabled: !!floorMaterialCategory,
    staleTime: 10 * 60 * 1000,
  });

  const activeFloorProductId = floorProducts.some((p) => p.id === surfaces.floor)
    ? surfaces.floor
    : null;

  /** A real, priced do'kon floor product — links `surfaces.floor` so the
   * smeta prices this floor exactly instead of skipping it entirely, and lays
   * the shop's own photo on the 3D floor at its real size when it has one. */
  function handleSetFloorProduct(product: Material) {
    void applyShopFloorProduct(product);
  }

  if (!floorMaterialCategory) return null;
  return (
    <div className={compact ? undefined : "mt-4"}>
      {!compact && <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-2">{t("studio.dokondan_tanlang")}</h3>}
      <input
        type="text"
        aria-label={t("studio.shared.qidirish")}
        value={floorQuery}
        onChange={(e) => setFloorQuery(e.target.value)}
        placeholder={t("studio.shared.qidirish")}
        className="w-full min-h-11 px-3 py-2 mb-2 text-base border border-line rounded-card focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 transition-colors"
      />
      {floorProducts.length === 0 ? (
        <div className="text-sm text-ink-muted" role="status">
          {isPending ? t("common.yuklanmoqda") : isError ? t("floorPanel.shopLoadFailed")
            : floorQuery ? t("studio.shared.topilmadi") : t("studio.dp.floor_shop_none")}
          {isError && (
            <button type="button" className="block min-h-11 font-semibold text-accent" onClick={() => void refetch()}>
              {t("common.qayta_urinish")}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2" role="listbox" aria-label={t("studio.dp.floor_material")}>
            {floorProducts.map((product: Material) => {
              const isActive = activeFloorProductId === product.id;
              return (
                <button
                  key={product.id}
                  onClick={() => handleSetFloorProduct(product)}
                  role="option"
                  aria-selected={isActive}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-card text-left border-2 transition-colors ${
                    isActive ? "border-brand bg-brand/10" : "border-line hover:border-brand/40"
                  }`}
                >
                  {shopTextureUrl(product) ? (
                    // The face the floor will wear, fetched the way the 3D fetches it.
                    <img {...textureThumbProps(shopTextureUrl(product)!)} alt="" loading="lazy" draggable={false}
                      className="w-9 h-9 rounded-lg flex-shrink-0 object-cover border border-line" />
                  ) : (
                    <div
                      className="w-9 h-9 rounded-lg flex-shrink-0"
                      style={{ backgroundColor: product.color_hex ?? "#D8D3C8" }}
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{product.name_uz}</p>
                    <p className="text-xs text-ink-muted">
                      {product.tile_w_mm && product.tile_h_mm ? `${product.tile_w_mm}×${product.tile_h_mm} ${t("studio.dp.unit_mm")} · ` : ""}
                      {t("common.price_per_unit", { price: product.price_uzs.toLocaleString(intlLocale()), unit: product.unit })}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-ink-muted mt-1.5">
            {t("studio.pol_dokon_izoh")}
          </p>
        </>
      )}
    </div>
  );
}
