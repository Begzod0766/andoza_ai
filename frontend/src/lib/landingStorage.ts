/** Random landing IDs have fixed lifetimes. Reading or recording an action never renews them. */
interface Identity {
  id: string;
  at: number;
}

export type LandingAction = "draw_open" | "draw_start" | "ios_click" | "android_click";
interface Visit extends Identity {
  browserAt: number;
  sent: LandingAction[];
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function slot<T extends Identity>(storage: "localStorage" | "sessionStorage", key: string, lifetime: number) {
  // Some browsers allow reads but fail every write (including removeItem).
  let fallback: T | null | undefined;
  function save(value: T | null) {
    try {
      if (value) window[storage].setItem(key, JSON.stringify(value));
      else window[storage].removeItem(key);
      fallback = undefined;
    } catch {
      fallback = value;
    }
  }

  function read(): T | null {
    try {
      const value: T | null = fallback !== undefined ? fallback : JSON.parse(window[storage].getItem(key) ?? "null");
      if (!value) return null;
      const age = Date.now() - value.at;
      if (typeof value.id === "string" && UUID_V4.test(value.id) &&
          Number.isSafeInteger(value.at) && age >= 0 && age < lifetime) return value;
    } catch { /* blocked or malformed storage */ }
    save(null);
    return null;
  }

  return { read, save };
}

export const landingBrowser = slot<Identity>("localStorage", "andoza.landing.browser", 90 * 24 * 60 * 60_000);
export const landingVisit = slot<Visit>("sessionStorage", "andoza.landing.visit", 30 * 60_000);

export function forgetLandingEvents() {
  landingBrowser.save(null);
  landingVisit.save(null);
}
