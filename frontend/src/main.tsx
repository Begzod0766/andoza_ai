import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { router } from "./router";
import { FeedbackProvider } from "@/components/ui/FeedbackProvider";
import { ServerUpdatingBanner } from "@/components/ui/ServerUpdatingBanner";
import { AppUpdateBanner } from "@/components/ui/AppUpdateBanner";
import { newVersionFound, watchForNewBuild } from "@/lib/appUpdate";
import { registerSW } from "virtual:pwa-register";
import { installStaleChunkReload } from "@/lib/staleChunkReload";
import { startAnalyticsIfConsented } from "@/lib/consent";
import { followOtherTabs } from "@/store/authStore";
import "@/i18n";
import "./styles/global.css";

// A new deploy's service worker waits (registerType "prompt", pwaWorkbox.ts) instead of reloading
// the page itself: in the studio that lost the undo history and the stage (phone QA 2026-11-24 #12).
// lib/appUpdate decides: nothing when this page already runs the new build, the update at once
// outside the studio, offered in it (AppUpdateBanner, which saves first).
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh: () => { void newVersionFound(() => { void updateSW(true); }); },
});
// No service worker in the iOS WebView, and elsewhere the browser only looks for a new one on a
// navigation: the page also asks the server which build it hands out (phone QA 2026-11-28, #405).
watchForNewBuild();
// A tab left open across a deploy reloads instead of erroring on a removed chunk (in the studio
// only once its work is kept).
installStaleChunkReload();
// Signed out, or in as someone else, in another tab: this one does not stay on the old account.
followOtherTabs();
// PostHog / Yandex Metrika: only with their keys built in and after the cookie banner was accepted.
startAnalyticsIfConsented();

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Root element not found");

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <FeedbackProvider>
        <RouterProvider router={router} />
        <ServerUpdatingBanner />
        <AppUpdateBanner />
      </FeedbackProvider>
    </QueryClientProvider>
  </StrictMode>
);
