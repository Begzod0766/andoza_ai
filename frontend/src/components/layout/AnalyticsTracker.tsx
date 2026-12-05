import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuthStore } from "@/store/authStore";
import { identifyUser, resetUser, trackPageview } from "@/lib/analytics";
import { useConsent } from "@/lib/consent";

/**
 * Sends a page view on every route change and ties the session to the signed-in account
 * (lib/analytics). Renders nothing; every call is a no-op when no analytics key was built in.
 */
export function AnalyticsTracker() {
  const { pathname, search } = useLocation();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  // Re-run on a new choice: accepting on a page sends that page's view and the sign-in at once.
  const { choice } = useConsent();

  useEffect(() => {
    trackPageview(window.location.origin + pathname + search);
  }, [pathname, search, choice]);

  useEffect(() => {
    if (userId) identifyUser(userId);
    else resetUser();
  }, [userId, choice]);

  return null;
}
