import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuthStore } from "@/store/authStore";
import { identifyUser, resetUser, trackPageview } from "@/lib/analytics";

/**
 * Sends a page view on every route change and ties the session to the signed-in account
 * (lib/analytics). Renders nothing; every call is a no-op when no analytics key was built in.
 */
export function AnalyticsTracker() {
  const { pathname, search } = useLocation();
  const userId = useAuthStore((s) => s.user?.id ?? null);

  useEffect(() => {
    trackPageview(window.location.origin + pathname + search);
  }, [pathname, search]);

  useEffect(() => {
    if (userId) identifyUser(userId);
    else resetUser();
  }, [userId]);

  return null;
}
