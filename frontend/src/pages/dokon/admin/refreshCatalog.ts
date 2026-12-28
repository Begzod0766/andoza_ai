import type { QueryClient } from "@tanstack/react-query";

/**
 * The storefront, Studio and management read the same items under different keys.
 * Mark inactive lists stale so a staff member opening the shop after a change gets
 * fresh data without preloading any customer pages in the admin panel.
 */
export function refreshCatalog(client: QueryClient, change: "model" | "store" | "material" | "review") {
  const keys: string[][] = [["shop"]];
  if (change !== "material") keys.push(["catalog-furniture"]);
  if (change === "model" || change === "store") keys.push(["admin", "products"], ["admin", "furniture"]);
  if (change !== "model") keys.push(["materials"], ["mebel", "catalog"]);
  if (change === "review" || change === "store") keys.push(["stores"]);
  if (change === "review") keys.push(["ustalar"]);
  for (const queryKey of keys) void client.invalidateQueries({ queryKey });
}
