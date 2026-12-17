import { Store } from "lucide-react";
import i18n from "@/i18n";
import type { RadialItem } from "@/components/studio/SurfaceRadialMenu";
import type { Material } from "@/lib/api/materials";
import { textureThumbProps } from "@/lib/sharedWallTexture";
import { shopTextureUrl, shopTileSizeMm } from "@/lib/shopSurfaceTexture";

/**
 * How many shop tiles the «Kafel» ring shows after its four stock sizes before the rest go behind
 * «Hammasi». The ring shows five buttons at a time and turns endlessly past that (SurfaceRadialMenu
 * WINDOW_SLOTS), so nothing is ever cut off, but turning through four sizes and twenty tiles to come
 * back round is a chore: four sizes and six tiles is two turns of the ring.
 */
export const SHOP_TILES_INLINE = 6;

const icon = <Store size={20} strokeWidth={1.8} />;

/**
 * The shop tiles on a «Kafel» ring (2026-12-17): only those that bring a face to lay (a photo and a
 * size, as the panels ask); each is its photo, its size as the seller gave it («300×300») and its
 * name. More than SHOP_TILES_INLINE: the first ones, then «Hammasi» with every one of them.
 */
export function shopTileItems(
  tiles: readonly Material[] | undefined,
  keyPrefix: string,
  onPick: (m: Material) => void,
  onPickAll?: (m: Material) => void,
): RadialItem[] {
  const laid = (tiles ?? []).filter((m) => shopTextureUrl(m) && shopTileSizeMm(m));
  const item = (m: Material): RadialItem => ({
    key: `${keyPrefix}:shop:${m.id}`,
    label: m.name_uz,
    tag: `${m.tile_w_mm}×${m.tile_h_mm}`,
    icon,
    fill: <img {...textureThumbProps(shopTextureUrl(m)!)} alt="" loading="lazy" draggable={false}
      className="absolute inset-0 w-full h-full object-cover" />,
    onSelect: () => onPick(m),
    ...(onPickAll ? { onSelectAll: () => onPickAll(m) } : {}),
  });
  if (laid.length <= SHOP_TILES_INLINE) return laid.map(item);
  return [
    ...laid.slice(0, SHOP_TILES_INLINE - 1).map(item),
    {
      key: `${keyPrefix}:shop:all`,
      label: i18n.t("studio.radial.dokon_hammasi"),
      childLabel: i18n.t("studio.radial.dokon_kafel"),
      tag: String(laid.length),
      icon,
      onSelect: () => {},
      children: laid.map(item),
    },
  ];
}
