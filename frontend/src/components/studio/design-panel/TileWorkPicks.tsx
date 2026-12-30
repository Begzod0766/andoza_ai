import { useTranslation } from "react-i18next";
import { ShopPickList } from "./ShopPickList";

/**
 * The shops' tile adhesive and grout (seller catalogue step 7, 2026-12-14), wherever tile is laid: the
 * floor, the walls, a tile backsplash. One pick prices the estimate's adhesive / grout line for all the
 * room's tile, whole bags at the shop's bag price (smeta._tile_work_lines). Without shop offers the estimate uses the standard rate.
 */
export function TileWorkPicks() {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <ShopPickList emptyMessage={t("floorPanel.tileFallback")} smetaKey="plitka_yelimi" title={t("studio.dp.shop_tile_glue")} />
      <ShopPickList emptyMessage={t("floorPanel.tileFallback")} smetaKey="zatirka" title={t("studio.dp.shop_grout")} />
    </div>
  );
}
