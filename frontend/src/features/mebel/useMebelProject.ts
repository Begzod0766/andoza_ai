import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import i18n from "@/i18n";
import { showToast } from "@/components/ui/Toast";
import { getCatalogMaterials, getMebelProject, getPriceBook, listOffcuts } from "@/lib/api";
import type { MebelProject, MebelProjectSummary } from "@/lib/api";
import { ApiError } from "@/lib/api/client";
import { onBeforeReload } from "@/lib/safeReload";
import { useAuthStore } from "@/store/authStore";
import { computeProject, EMPTY_PRICE_BOOK } from "@/features/mebel/engine";
import type { CatalogPrices, FurnitureProject, Result, StockPiece } from "@/features/mebel/engine";
import type { CatalogOptions } from "./ui/ParamsPanel";
import { openProject, sameProject, savedName } from "./openProject";
import { clearMebelDraft, readMebelDrafts, type MebelDraft } from "./projectDraft";
import { createProjectSaver, saveSettled, type ProjectSaver } from "./projectSaver";

export const CATALOG_CATEGORIES = ["ldsp", "hdf", "kromka", "mdf"] as const;

const projectKey = (id: string) => ["mebel", "project", id];
const PROJECTS_KEY = ["mebel", "projects"];
const signedInAs = () => useAuthStore.getState().user?.id ?? null;

/** What the server now holds, for the next opening and the list: neither may show an older copy. */
function rememberSaved(client: QueryClient, id: string, copy: Partial<MebelProject> | undefined, sent?: FurnitureProject) {
  if (copy?.data) client.setQueryData(projectKey(id), copy);
  client.setQueryData<MebelProjectSummary[]>(PROJECTS_KEY, (list) => list?.map((p) => (p.id !== id ? p : {
    ...p,
    updated_at: copy?.updated_at ?? p.updated_at,
    cut_at: copy?.cut_at ?? p.cut_at,
    ...(sent ? { name: savedName(sent.name), cabinets: sent.cabinets.length, free_parts: sent.freeParts?.length ?? 0 } : {}),
  })));
  void client.invalidateQueries({ queryKey: PROJECTS_KEY });
}

const noSubscription = () => () => {};

/**
 * One /mebel project being edited: the saved project, the workshop's price
 * book and the shop catalogue's sheet goods, the engine's result for the
 * current edit, and its saving (projectSaver): a second after the last change,
 * tried again until it lands, never over a copy saved elsewhere. An edit that
 * does not validate is kept on this device and saved once fixed.
 *
 * The editor always opens on the server's own copy. Only when the server cannot
 * be reached does it open on the one kept in memory; a save from there names the
 * version it was made on, so it cannot replace anything newer.
 */
export function useMebelProject(id: string) {
  const queryClient = useQueryClient();
  const projectQuery = useQuery({
    queryKey: projectKey(id),
    queryFn: async () => {
      await saveSettled(id); // left a moment ago: its last save first
      return getMebelProject(id);
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: "always",
  });
  const notFound = projectQuery.error instanceof ApiError && projectQuery.error.status === 404;
  const priceBookQuery = useQuery({ queryKey: ["mebel", "price-book"], queryFn: getPriceBook });
  // the workshop's offcut store, used by the layout when the project says so
  // The layout must not drift between printing and "Kesildi": the store is read
  // once, not refetched on focus. A cut project lays out without it, so the page
  // keeps showing what was sawn rather than nesting onto its own leftovers.
  const offcutsQuery = useQuery({ queryKey: ["mebel", "offcuts"], queryFn: listOffcuts, staleTime: Infinity, refetchOnWindowFocus: false });
  const [cutAtLocal, setCutAtLocal] = useState<string | null>(null);
  const cutAt = cutAtLocal ?? projectQuery.data?.cut_at ?? null;
  // Labels' QR codes open the project without an account while a workshop link exists.
  const [workshopLinkLocal, setWorkshopLinkLocal] = useState<boolean | null>(null);
  const hasWorkshopLink = workshopLinkLocal ?? projectQuery.data?.has_workshop_link ?? false;
  const stock = useMemo<StockPiece[]>(
    () => (cutAt ? [] : (offcutsQuery.data ?? []).map(({ id, material, materialId, thickness, length, width }) => ({ id, material, materialId, thickness, length, width }))),
    [offcutsQuery.data, cutAt],
  );
  const catalogQueries = useQueries({
    queries: CATALOG_CATEGORIES.map((category) => ({
      queryKey: ["mebel", "catalog", category],
      queryFn: () => getCatalogMaterials(category),
      staleTime: 10 * 60_000,
    })),
  });

  const [project, setProjectState] = useState<FurnitureProject | null>(null);
  // Made with the first copy read; null until then.
  const [saver, setSaver] = useState<ProjectSaver | null>(null);
  const [draft, setDraft] = useState<MebelDraft | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const edited = useRef(false);

  // The server's copy seeds the editor once: not the one kept from an earlier visit, which may be
  // older than what was saved since. "Fetched" counts a failure too: that is the offline case.
  const copy = projectQuery.isFetchedAfterMount && !notFound ? projectQuery.data : undefined;
  useEffect(() => {
    if (!copy || saver) return;
    const userId = signedInAs();
    const made = createProjectSaver({
      id,
      userId,
      copy,
      onSaved: (saved, sent) => { if (signedInAs() === userId) rememberSaved(queryClient, id, saved, sent); },
      onLeftUnsaved: () => showToast({
        variant: "error",
        title: i18n.t("mebel.sync.left_unsaved", { name: copy.name }),
        description: made.keptOnDevice() ? i18n.t("mebel.sync.left_unsaved_text") : undefined,
      }),
    });
    let opened: FurnitureProject | null = null;
    try { opened = openProject(copy.name, copy.data); } catch { /* damaged: the page says so */ }
    // One the server has after all (its answer was lost) is not offered.
    const [left] = (opened ? readMebelDrafts(userId, id) : []).filter((d) => {
      const known = sameProject(d, copy);
      if (known) clearMebelDraft(userId, id, d.writer);
      return !known;
    });
    if (left) setDraft(left);
    setProjectState(opened);
    setSaver(made);
  }, [copy, saver, id, queryClient]);

  useEffect(() => {
    if (!saver) return;
    saver.start();
    // The app's own reload (a new version) waits for the save, and does not happen without it.
    const off = onBeforeReload(() => saver.saveNow());
    return () => {
      saver.stop();
      void saveSettled(id).then(off); // the last save is still work to wait for
    };
  }, [saver, id]);
  const saveState = useSyncExternalStore(saver?.subscribe ?? noSubscription, () => saver?.state() ?? "saved");

  const setProject = (fn: (p: FurnitureProject) => FurnitureProject) => {
    edited.current = true;
    setProjectState((p) => (p ? fn(p) : p));
  };
  /** Another copy in place of the one shown. */
  const show = (name: string, data: FurnitureProject, isEdit: boolean) => {
    edited.current = isEdit;
    setProjectState(openProject(name, data));
  };

  const catalogLists = catalogQueries.map((q) => q.data ?? []);
  const catalogKey = catalogQueries.map((q) => q.dataUpdatedAt).join("|");
  const { catalog, options } = useMemo(() => {
    const prices: CatalogPrices = {};
    const opts = {} as CatalogOptions;
    CATALOG_CATEGORIES.forEach((category, i) => {
      opts[category] = catalogLists[i].map((m) => {
        const name = m.store_name ? `${m.name_uz} · ${m.store_name}` : m.name_uz;
        prices[m.id] = { name, price: m.price_uzs };
        return { id: m.id, name };
      });
    });
    return { catalog: prices, options: opts };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- catalogKey stands for the lists
  }, [catalogKey]);

  const priceBook = priceBookQuery.data ?? EMPTY_PRICE_BOOK;
  // null: the engine cannot read this project at all (a shape no form can make).
  const result: Result | null = useMemo(() => {
    try { return project ? computeProject(project, priceBook, catalog, stock) : null; } catch { return null; }
  }, [project, priceBook, catalog, stock]);

  useEffect(() => {
    if (!saver || !project || !result || !edited.current) return;
    edited.current = false;
    saver.edit(project, result.errors.length === 0);
  }, [saver, project, result]);

  const atRisk = useCallback(() => saver?.atRisk() ?? false, [saver]);
  const keptOnDevice = useCallback(() => saver?.keptOnDevice() ?? false, [saver]);

  return {
    project,
    setProject,
    result,
    priceBook,
    priceBookReady: priceBookQuery.isSuccess,
    catalog,
    options,
    saveState,
    selectedPartId,
    setSelectedPartId,
    /** Saves the pending edit now; true once the server holds the project as shown. */
    saveNow: async () => (saver ? saver.saveNow() : false),
    atRisk,
    keptOnDevice,
    /** Saved elsewhere while open here; the person picks the copy that stays. */
    conflict: saveState === "conflict",
    keepMine: () => saver?.keepMine(),
    takeTheirs: () => {
      const theirs = saver?.takeTheirs();
      if (!theirs) return;
      rememberSaved(queryClient, id, theirs);
      show(theirs.name, theirs.data, false);
    },
    /** Edits left on this device by an earlier visit, to restore or drop. */
    draft: draft && { editedAt: draft.editedAt, changedSince: draft.baseUpdatedAt !== (copy?.updated_at ?? null) },
    restoreDraft: () => {
      if (draft) {
        saver?.takeOver(draft.writer);
        show(draft.name, draft.data, true);
      }
      setDraft(null);
    },
    discardDraft: () => {
      if (draft) clearMebelDraft(draft.userId, id, draft.writer);
      setDraft(null);
    },
    offcutCount: stock.length,
    refetchOffcuts: offcutsQuery.refetch,
    cutAt,
    /** "Kesildi" was answered: the mark, and the version it gave the project. */
    noteCut: (cut: MebelProject) => {
      setCutAtLocal(cut.cut_at ?? new Date().toISOString());
      saver?.noteVersion(cut);
      rememberSaved(queryClient, id, cut);
    },
    hasWorkshopLink,
    setHasWorkshopLink: setWorkshopLinkLocal,
    offcutsReady: offcutsQuery.isSuccess,
    offcutsFailed: offcutsQuery.isError,
    /** Why there is no project to show; "loading" until one is read. */
    unavailable: saver
      ? (project && result ? null : ("broken" as const))
      : notFound ? ("not_found" as const)
      : projectQuery.isError ? ("failed" as const) : ("loading" as const),
    reload: () => void projectQuery.refetch(),
  };
}
