import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Box, LoaderCircle } from "lucide-react";
import { apiClient, ApiError } from "@/lib/api/client";
import { USER_MODELS_KEY } from "@/lib/userShelf";
import { stillSignedIn, useAuthStore } from "@/store/authStore";
import { useToast } from "@/components/ui/Toast";
import type { FurnitureProject, Part, Result } from "@/features/mebel/engine";
import { studioPieces, studioStatus, type StudioState } from "@/features/mebel/three/studioPieces";

type Props = {
  project: FurnitureProject;
  result: Result;
  parts: Part[];
  id: string;
  loaded: boolean;
  ready: (say: (why: string) => void) => Promise<string | null>;
  current: () => Promise<boolean>;
};

export function StudioButton({ id, project, result, parts, ready, current, loaded }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const client = useQueryClient();
  const user = useAuthStore(s => s.user?.id);
  const queryKey = ["studio-model", user, id];
  const path = "/mebel/projects/" + encodeURIComponent(id) + "/studio-model";
  const state = useQuery({
    queryKey, enabled: !!user, retry: false, staleTime: 0,
    queryFn: ({ signal }) => apiClient<StudioState>(path, { signal }),
  });
  const model = useMemo(() => studioPieces(project, parts, result, {
    floor: t("mebel.studio.floor"), wall: t("mebel.studio.wall"),
  }), [project, parts, result, t]);
  const status = studioStatus(state.data, model);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    shown.current = loaded ? model.key : null;
    return () => { shown.current = null; };
  }, [loaded, model.key]);

  const send = async () => {
    if (lock.current || !user) return;
    const signedIn = stillSignedIn();
    const say = (title: string) => {
      if (signedIn() && shown.current !== null) toast({ variant: "error", title });
    };
    if (!model.rows.length) return say(t("mebel.studio.empty"));
    if (model.invalid) return say(t("mebel.studio.size"));
    if (!loaded) return toast({ variant: "error", title: t("mebel.studio.loading") });
    const unchanged = () => {
      if (!signedIn() || !shown.current) return false;
      if (shown.current === model.key) return true;
      say(t("mebel.sync.changed_meanwhile"));
      return false;
    };
    const help = () => {
      const steps = model.rows.map(({ meta }) => meta.part === "floor" ? t("mebel.studio.floorHelp") : t("mebel.studio.wallHelp"));
      if (result.total == null) steps.push(t("mebel.studio.unknown"));
      else if (result.hasUnpriced) steps.push(t("mebel.studio.partial"));
      toast({ title: t("mebel.studio.done"), description: steps.join(" ") });
    };
    lock.current = true;
    setBusy(true);
    try {
      const known = state.isError || !state.data ? (await state.refetch({ throwOnError: true })).data : state.data;
      if (!unchanged()) return;
      if (studioStatus(known, model) === "done") return help();
      const version = await ready(say);
      if (!version || !unchanged()) return;
      const { studioForm } = await import("@/features/mebel/three/sendGlb");
      const body = await studioForm(model, version);
      if (!unchanged()) return;
      const saved = await apiClient<StudioState>(path, { method: "PUT", body });
      if (!signedIn()) return;
      await client.cancelQueries({ queryKey });
      if (!signedIn()) return;
      client.setQueryData(queryKey, saved);
      void client.invalidateQueries({ queryKey: [...USER_MODELS_KEY, user] });
      if (unchanged()) help();
    } catch (e) {
      if (!signedIn() || !shown.current) return;
      if (e instanceof ApiError && e.status === 409 && !(await current().catch(() => true))) return;
      say(t("mebel.studio.failed"));
      void client.invalidateQueries({ queryKey });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={() => void send()} disabled={busy || !user || state.isLoading}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
      {busy ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> : <Box aria-hidden="true" size={16} />}
      {busy ? t("mebel.studio.busy") : t(`mebel.studio.${status}`)}
    </button>
  );
}
