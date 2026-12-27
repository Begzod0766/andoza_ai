import { useQuery } from "@tanstack/react-query";
import { getMaterials, listStudioWallpapers, type Wallpaper as WallpaperEntry } from "@/lib/api";
import { floorMaterialParams } from "@/lib/floorMaterials";

/**
 * The shops' wallpapers and tiles the wall and floor rings offer. Split out of ThreeDPage.tsx —
 * see that file's header comment for the full picture.
 */
export function useRingShopLists() {
  // The same query key and scope the design panel's Oboy tab uses, so the ring
  // and the panel share one cache entry and an upload in either shows in both.
  const { data: wallpapers = [] } = useQuery<WallpaperEntry[]>({
    queryKey: ['wallpapers', 'oboy'],
    queryFn: () => listStudioWallpapers('oboy'),
    staleTime: 60_000,
  });
  // The shops' tiles for the floor's and the wall's «Kafel» rings (2026-12-17): the same queries the Pol
  // panel (ShopFloorPicker) and the wall panel's Kafel tab make, so one fetch serves both.
  const { data: shopFloorTiles } = useQuery({
    queryKey: ['materials', 'plitka', ''],
    queryFn: () => getMaterials(floorMaterialParams('plitka', '')),
    staleTime: 10 * 60 * 1000,
  });
  const { data: shopWallTiles } = useQuery({
    queryKey: ['materials', 'plitka', 'devor'],
    queryFn: () => getMaterials({ category: 'plitka', surface: 'devor', per_page: 20 }),
    staleTime: 10 * 60 * 1000,
  });

  return { wallpapers, shopFloorTiles, shopWallTiles };
}
