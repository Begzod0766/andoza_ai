import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import i18n from "@/i18n";
import { showToast } from "@/components/ui/Toast";
import { getMebelProject, getPriceBook, listOffcuts } from "@/lib/api";
import type { MebelProject, MebelProjectSummary } from "@/lib/api";
import { ApiError } from "@/lib/api/client";
import { onBeforeReload } from "@/lib/safeReload";
import { stillSignedIn, useAuthStore } from "@/store/authStore";
import { computeProject, EMPTY_PRICE_BOOK, rulesOf } from "@/features/mebel/engine";
import type { BomLine, CatalogPrices, FurnitureProject, NestResult, Result, StockPiece } from "@/features/mebel/engine";
import { catalogQuery } from "./catalogList";
import type { CatalogOptions } from "./ui/ParamsPanel";
import { changedSince, dropEdits, editsLeft, mayBeReplaced } from "./leftEdits";
import { isNewer, openProject, sameProject, savedName } from "./openProject";
import { claimGuestDrafts, type MebelDraft } from "./projectDraft";
import { createProjectSaver, type ProjectSaver } from "./projectSaver";
import { saveSettled } from "./savesUnderWay";

export const CATALOG_CATEGORIES = ["ldsp", "hdf", "kromka", "mdf"] as const;
/** What each list has the prices of. MDF doors are ordered, not cut, and their m² is never priced by the catalogue. */
const PRICED_BY: Record<(typeof CATALOG_CATEGORIES)[number], BomLine["kind"][]> = { ldsp: ["board", "facade"], hdf: ["back"], kromka: ["edge"], mdf: [] };
/** The list a cut sheet is chosen from. */
const sheetList = (material: NestResult["material"]) => CATALOG_CATEGORIES.findIndex((c) => PRICED_BY[c].includes(material));

const projectKey = (id: string) => ["mebel", "project", id];
const PROJECTS_KEY = ["mebel", "projects"];
const signedInAs = () => useAuthStore.getState().user?.id ?? null;

/** What the server now holds, for the next opening and the list: neither may show an older copy, which the
 *  answer to a save made before the last one brings when it comes late. */
function rememberSaved(client: QueryClient, id: string, copy: Partial<MebelProject> | undefined, sent?: FurnitureProject) {
  const late = !!copy?.updated_at && isNewer(client.getQueryData<MebelProject>(projectKey(id))?.updated_at, copy.updated_at);
  if (copy?.data && !late) client.setQueryData(projectKey(id), copy);
  if (!late) client.setQueryData<MebelProjectSummary[]>(PROJECTS_KEY, (list) => list?.map((p) => (p.id !== id ? p : {
    ...p,
    updated_at: copy?.updated_at ?? p.updated_at,
    cut_at: copy?.cut_at ?? p.cut_at,
    ...(sent ? { name: savedName(sent.name), cabinets: sent.cabinets.length, free_parts: sent.freeParts?.length ?? 0 } : {}),
  })));
  void client.invalidateQueries({ queryKey: PROJECTS_KEY });
}

/** A cut job keeps the workshop rules it was cut by; any other follows the newest. */
const drawnBy = (copy: Pick<MebelProject, "cut_at" | "cut_rules"> | undefined) =>
  rulesOf({ cut: !!copy?.cut_at, number: copy?.cut_rules });

const noSubscription = () => () => {};

/** A project opened from memory is read again this often until the server answers. */
const READ_AGAIN_MS = 15_000;
/** The last read failed, but an earlier one is there to show. */
const openedFromMemory = (q: { state: { status: string; data: unknown; error: unknown } }) =>
  q.state.status === "error" && q.state.data !== undefined && !(q.state.error instanceof ApiError && q.state.error.status === 404);

/**
 * One /mebel project being edited: the saved project, the workshop's price
 * book and the shop catalogue's sheet goods, the engine's result for the
 * current edit, and its saving (projectSaver): a second after the last change,
 * tried again until it lands, never over a copy saved elsewhere. An edit that
 * does not validate is kept on this device and saved once fixed.
 *
 * The editor opens on the server's own copy. Only when the server cannot be reached
 * does it open on the one kept in memory, says so (`fromMemory`) and goes on asking; a
 * save from there names the version it was made on, so it cannot replace anything newer.
 */
export function useMebelProject(id: string) {
  const queryClient = useQueryClient();
  const projectQuery = useQuery({
    queryKey: projectKey(id),
    queryFn: async () => {
      await saveSettled(id); // left a moment ago: its last save first
      const read = await getMebelProject(id);
      // A save that was too slow to wait for may have been answered since: this answer is older.
      const saved = queryClient.getQueryData<MebelProject>(projectKey(id));
      return saved && isNewer(saved.updated_at, read.updated_at ?? null) ? saved : read;
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: (q) => (openedFromMemory(q) ? "always" : false),
    refetchInterval: (q) => (openedFromMemory(q) ? READ_AGAIN_MS : false),
    networkMode: "always",
  });
  const notFound = projectQuery.error instanceof ApiError && projectQuery.error.status === 404;
  const priceBookQuery = useQuery({ queryKey: ["mebel", "price-book"], queryFn: getPriceBook });
  // the workshop's offcut store, used by the layout when the project says so
  // The layout must not drift between printing and "Kesildi": the store is read
  // once, not refetched on focus. A cut project shows the layout it was sawn by, and is
  // laid out without the store if it has none or was edited since: not onto its own leftovers.
  const offcutsQuery = useQuery({ queryKey: ["mebel", "offcuts"], queryFn: listOffcuts, staleTime: Infinity, refetchOnWindowFocus: false });
  const [cutLocal, setCutLocal] = useState<Pick<MebelProject, "cut_at" | "cut_rules" | "cut_layout"> | null>(null);
  const cut = cutLocal ?? projectQuery.data;
  const cutAt = cut?.cut_at ?? null;
  const rules = drawnBy(cut);
  const sawn = (cutAt && cut?.cut_layout) || null;
  // Labels' QR codes open the project without an account while a workshop link exists.
  const [workshopLinkLocal, setWorkshopLinkLocal] = useState<boolean | null>(null);
  const hasWorkshopLink = workshopLinkLocal ?? projectQuery.data?.has_workshop_link ?? false;
  const stock = useMemo<StockPiece[]>(
    () => (cutAt ? [] : (offcutsQuery.data ?? []).map(({ id, material, materialId, thickness, length, width }) => ({ id, material, materialId, thickness, length, width }))),
    [offcutsQuery.data, cutAt],
  );
  const catalogQueries = useQueries({
    queries: CATALOG_CATEGORIES.map((category) => catalogQuery(category)),
  });

  const [project, setProjectState] = useState<FurnitureProject | null>(null);
  // Made with the first copy read; null until then.
  const [saver, setSaver] = useState<ProjectSaver | null>(null);
  const [draft, setDraft] = useState<MebelDraft | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const edited = useRef(false);

  const setProject = (fn: (p: FurnitureProject) => FurnitureProject) => {
    edited.current = true;
    setProjectState((p) => (p ? fn(p) : p));
  };
  /** Another copy in place of the one shown. */
  const show = useCallback((name: string, data: FurnitureProject, isEdit: boolean) => {
    let opened: FurnitureProject | null = null;
    try { opened = openProject(name, data); } catch { /* damaged: the page says so */ }
    edited.current = isEdit && opened !== null;
    setProjectState(opened);
  }, []);

  // The server's copy seeds the editor once, when this page's own read has ended: before that the
  // cache holds the copy of an earlier visit, or the answer to its last save but one. A failed read
  // ends it too: that is the offline case.
  const copy = notFound ? undefined : projectQuery.data;
  const read = projectQuery.isFetchedAfterMount && !projectQuery.isFetching;
  useEffect(() => {
    if (!copy || !read || saver) return;
    const userId = signedInAs();
    const made = createProjectSaver({
      id,
      userId,
      copy,
      signedIn: stillSignedIn(),
      onSaved: (saved, sent) => { if (signedInAs() === userId) rememberSaved(queryClient, id, saved, sent); },
      onTheirs: (theirs) => {
        if (signedInAs() !== userId) return;
        if (!edited.current && made.noteCopy(theirs)) show(theirs.name, theirs.data, false);
        rememberSaved(queryClient, id, theirs);
      },
      onLeftUnsaved: () => {
        if (signedInAs() !== userId) return; // the project's name is not for the next person here
        showToast({
          variant: "error",
          title: i18n.t("mebel.sync.left_unsaved", { name: copy.name }),
          description: made.keptOnDevice() ? i18n.t("mebel.sync.left_unsaved_text") : undefined,
        });
      },
    });
    claimGuestDrafts(userId, [id]);
    const left = editsLeft(userId, id, copy);
    if (left?.goOn) {
      made.takeOver(left.draft);
      show(left.draft.name, left.draft.data, true);
    } else {
      const kept = made.keepOn() ?? copy; // the edits dropped on an earlier page do not come back
      show(kept.name, kept.data, false);
      if (left) setDraft(left.draft);
    }
    setSaver(made);
  }, [copy, read, saver, id, queryClient, show]);

  // The copy moves on after that when a page left earlier saves at last, or a project opened from
  // memory is read: shown here, unless there are edits.
  useEffect(() => {
    if (!saver || !copy) return;
    // an edit typed this very moment has not reached the saver yet
    if (!edited.current && saver.noteCopy(copy)) show(copy.name, copy.data, false);
    if (draft && sameProject(draft, copy)) {
      if (mayBeReplaced(draft, copy)) {
        saver.takeOver(draft);
        show(draft.name, draft.data, true);
      } else dropEdits(draft);
      setDraft(null);
    }
  }, [saver, copy, draft, id, show]);

  // Deleted elsewhere: a copy opened from memory would go on saying it is saved.
  useEffect(() => { if (notFound) saver?.noteGone(); }, [saver, notFound]);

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

  const catalogLists = catalogQueries.map((q) => q.data ?? []);
  const catalogKey = catalogQueries.map((q) => q.dataUpdatedAt).join("|");
  const { catalog, options, toCome } = useMemo(() => {
    const prices: CatalogPrices = {};
    const opts = {} as CatalogOptions;
    CATALOG_CATEGORIES.forEach((category, i) => {
      opts[category] = catalogLists[i].map((m) => {
        const name = m.store_name ? `${m.name_uz} · ${m.store_name}` : m.name_uz;
        prices[m.id] = { name, price: m.price_uzs };
        return { id: m.id, name };
      });
    });
    return { catalog: prices, options: opts, toCome: new Set(CATALOG_CATEGORIES.flatMap((c, i) => (catalogQueries[i].data ? [] : PRICED_BY[c]))) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- catalogKey stands for the lists
  }, [catalogKey]);

  const priceBook = priceBookQuery.data ?? null;
  // null: the engine cannot read this project at all (a shape no form can make).
  const result: Result | null = useMemo(() => {
    try { return project ? computeProject(project, priceBook, catalog, stock, rules, sawn, toCome) : null; } catch { return null; }
  }, [project, priceBook, catalog, stock, rules, sawn, toCome]);

  // A chosen sheet's real size is in its catalogue name. Laid out without it, the sheet waits for its
  // list; when the list is here and the sheet is not in it, there is nothing to wait for. A cut job keeps
  // its layout, but its price waits too.
  const listsToCome = [...new Set((result?.nesting ?? []).filter((n) => n.sheetGuessed || (n.materialId != null && !catalog[n.materialId])).map((n) => sheetList(n.material)))]
    .map((i) => catalogQueries[i]).filter((q) => q.data === undefined);

  useEffect(() => {
    if (!saver || !project || !result || !edited.current) return;
    edited.current = false;
    saver.edit(project, result.errors.length === 0);
  }, [saver, project, result]);

  const atRisk = useCallback((closing?: boolean) => saver?.atRisk(closing) ?? false, [saver]);
  const keptOnDevice = useCallback(() => saver?.keptOnDevice() ?? false, [saver]);

  // The question may have been open for long: the server's copy, chosen there, is the one it has now.
  const readAgain = () => void projectQuery.refetch();

  const offered = useMemo(
    () => draft && { editedAt: draft.editedAt, changedSince: copy !== undefined && changedSince(draft, copy) }, [draft, copy]);

  return {
    project,
    setProject,
    result,
    priceBook: priceBook ?? EMPTY_PRICE_BOOK,
    /** Without the price book there are no prices to show: it is on its way, or did not come ("failed",
     *  with no internet too). */
    prices: priceBook ? ("ready" as const) : priceBookQuery.fetchStatus === "fetching" ? ("loading" as const) : ("failed" as const),
    reloadPriceBook: () => void priceBookQuery.refetch(),
    catalog,
    options,
    saveState,
    selectedPartId,
    setSelectedPartId,
    /** Saves the pending edit now; true once the server holds the project as shown. */
    saveNow: async () => (saver ? saver.saveNow() : false),
    /** The server still holds the project as shown; false when someone else saved since, and then the
     *  person is asked (`conflict`). Throws when the server does not answer. */
    isCurrent: async () => (saver ? saver.isCurrent() : false),
    checkedLately: () => saver?.checkedLately() ?? false,
    version: () => saver?.version() ?? null,
    /** When the copy on screen was read, if the server could not be asked for its own since. */
    fromMemory: saver && openedFromMemory({ state: projectQuery }) ? projectQuery.dataUpdatedAt : null,
    atRisk,
    keptOnDevice,
    /** Saved elsewhere while open here; the person picks the copy that stays. */
    conflict: saveState === "conflict",
    /** There are edits of this page's own to lose in it. */
    conflictEdited: saver?.edited() ?? false,
    keepMine: () => saver?.keepMine(),
    takeTheirs: () => {
      const theirs = saver?.takeTheirs();
      if (!theirs) return;
      rememberSaved(queryClient, id, theirs);
      show(theirs.name, theirs.data, false);
      readAgain();
    },
    /** Edits left on this device by an earlier visit, to restore or drop. */
    draft: offered,
    restoreDraft: () => {
      if (draft) {
        saver?.takeOver(draft);
        show(draft.name, draft.data, true);
      }
      setDraft(null);
    },
    discardDraft: () => {
      if (draft) saver?.drop(draft);
      setDraft(null);
      readAgain();
    },
    offcutCount: stock.length,
    refetchOffcuts: offcutsQuery.refetch,
    cutAt,
    /** The workshop rules the result is drawn by. */
    rules,
    /** The ones to draw it by, from what the server said last: others than `rules` when it has just said
     *  that the job was cut on another device. */
    rulesNow: () => drawnBy(cutLocal ?? queryClient.getQueryData<MebelProject>(projectKey(id))),
    /** "Kesildi" was answered: the mark, the rules, the layout, and the version it gave the project. */
    noteCut: (cut: MebelProject) => {
      setCutLocal({ cut_at: cut.cut_at ?? new Date().toISOString(), cut_rules: cut.cut_rules, cut_layout: cut.cut_layout });
      if (saver?.noteCopy(cut)) show(cut.name, cut.data, false);
      rememberSaved(queryClient, id, cut);
    },
    hasWorkshopLink,
    setHasWorkshopLink: setWorkshopLinkLocal,
    offcutsReady: offcutsQuery.isSuccess,
    offcutsFailed: offcutsQuery.isError,
    /** The layout is on a guessed sheet size because a chosen sheet's data is on its way ("loading"),
     *  or did not come ("failed", with no internet too): nothing is to be cut by it. */
    sheetsUnknown: listsToCome.length === 0 ? null
      : listsToCome.every((q) => q.fetchStatus === "fetching") ? ("loading" as const) : ("failed" as const),
    reloadCatalog: () => { for (const q of listsToCome) void q.refetch(); },
    /** Why there is no project to show; "loading" until one is read. */
    unavailable: saver
      ? (project && result ? null : ("broken" as const))
      : notFound ? ("not_found" as const)
      : projectQuery.isError && !projectQuery.isFetching ? ("failed" as const) : ("loading" as const),
    reload: readAgain,
  };
}
