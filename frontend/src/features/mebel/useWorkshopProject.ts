import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import i18n from "@/i18n";
import { getPublicMebelProject } from "@/lib/api";
import { ApiError } from "@/lib/api/client";
import { computeProject, EMPTY_PRICE_BOOK, rulesOf } from "@/features/mebel/engine";
import type { CatalogPrices, FurnitureProject, Part, Result } from "@/features/mebel/engine";
import { catalogList } from "./catalogList";
import { openProject } from "./openProject";
import { CATALOG_CATEGORIES } from "./useMebelProject";

export type WorkshopStatus = "loading" | "gone" | "error" | "broken" | "ready";

export interface WorkshopProject {
  status: WorkshopStatus;
  name?: string;
  project?: FurnitureProject;
  result?: Result;
  /** The part's catalogue material name, else its generic kind ("LDSP"). */
  materialName(p: Part): string;
  retry(): void;
}

/**
 * The project a part label's QR opens, read by its workshop token with no
 * account, and its parts recomputed by the same engine as the editor. No
 * price book and no offcut stock: part sizes, bands and holes depend on neither. A cut project is
 * drawn by the rules it was cut by, as in the editor.
 *
 * `gone` is only a 404 (a wrong or revoked token). A rate limit or a network
 * failure is `error`, which can be retried. A stored project the engine cannot
 * compute is `broken`: fetching it again gives the same data, only its owner can fix it.
 */
export function useWorkshopProject(token: string): WorkshopProject {
  const query = useQuery({
    queryKey: ["mebel", "workshop", token],
    queryFn: () => getPublicMebelProject(token),
    retry: false,
    staleTime: 60_000,
  });
  // Only for material names; the catalogue is public, and the page works without it.
  const catalogQueries = useQueries({
    queries: CATALOG_CATEGORIES.map((category) => ({
      queryKey: ["mebel", "catalog", category],
      queryFn: () => catalogList(category),
      staleTime: 10 * 60_000,
      retry: false,
    })),
  });
  const catalogKey = catalogQueries.map((q) => q.dataUpdatedAt).join("|");
  const catalog = useMemo(() => {
    const out: CatalogPrices = {};
    for (const q of catalogQueries) {
      for (const m of q.data ?? []) out[m.id] = { name: m.store_name ? `${m.name_uz} · ${m.store_name}` : m.name_uz, price: m.price_uzs };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- catalogKey stands for the lists
  }, [catalogKey]);

  const computed = useMemo(() => {
    if (!query.data) return null;
    try {
      const project = openProject(query.data.name, query.data.data);
      const rules = rulesOf({ cut: query.data.cut ?? false, number: query.data.cut_rules });
      const result = computeProject(project, EMPTY_PRICE_BOOK, catalog, [], rules);
      return result.errors.length > 0 ? "bad" : { project, result };
    } catch {
      // A stored project the engine cannot read (missing keys, wrong shapes).
      return "bad";
    }
  }, [query.data, catalog]);

  const materialName = (p: Part) =>
    (p.materialId ? catalog[p.materialId]?.name : undefined) ?? i18n.t(`mebel.material.${p.material}`);
  const retry = () => void query.refetch();

  if (query.isPending || (query.isFetching && !query.data)) return { status: "loading", materialName, retry };
  if (query.isError) {
    const gone = query.error instanceof ApiError && query.error.status === 404;
    return { status: gone ? "gone" : "error", materialName, retry };
  }
  if (computed === null) return { status: "error", materialName, retry };
  if (computed === "bad") return { status: "broken", name: query.data.name, materialName, retry };
  return { status: "ready", name: query.data.name, project: computed.project, result: computed.result, materialName, retry };
}
