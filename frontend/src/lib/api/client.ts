// ---------- Shared low-level request layer ----------
//
// Every domain module in this directory builds on top of `apiClient`. This
// file is a faithful relocation of the original single-file implementation —
// no behavioral changes (retry logic, 401 handling, and body parsing are
// unchanged) apart from the Accept-Language header, the gateway retries, and the refresh's time limit and
// end at a sign-in or sign-out below.

import i18n, { currentLanguage } from "@/i18n";
import { timeLimit, type TimeLimit } from "@/lib/timeLimit";
import { serverUpdating } from "./serverStatus";

export const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000/api/v1";

const NO_SESSION_RETRY_PATHS = new Set(["/auth/login", "/auth/google"]);

/** For the raw `fetch` calls that bypass `apiClient`: the app's language. */
export function languageHeaders(): Record<string, string> {
  return { "Accept-Language": currentLanguage() };
}

/** A request the server answered with an error: its body (or `HTTP <status>`) as the message, and the status. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

// ---------- The server being updated ----------
//
// While a deploy recreates the api (1-3 minutes) the host nginx answers 502/503/504 with its own
// HTML page (phone QA 2026-11-23 #1). A GET or HEAD is tried again a few times a beat apart; a
// write is never sent twice. What still fails throws a readable ApiError instead of nginx's HTML,
// and ServerUpdatingBanner tells the user; the next answer that comes clears it.

/** The waits before each retry of a GET/HEAD the gateway turned away. */
export const GATEWAY_RETRY_DELAYS_MS = [1000, 2000, 4000];
const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** The gateway's own error page, not an answer of the api (which answers in JSON, e.g. a 503 for
 *  a switched-off guest mode). */
function isGatewayError(response: Response): boolean {
  return GATEWAY_STATUSES.has(response.status)
    && !(response.headers.get("Content-Type") ?? "").includes("application/json");
}

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason ?? new DOMException("Aborted", "AbortError")); return; }
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** fetch, with the retries above. The gateway's last error page comes back as it is. */
async function fetchThroughGateway(url: string, init: RequestInit): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const delays = method === "GET" || method === "HEAD" ? GATEWAY_RETRY_DELAYS_MS : [];
  let response = await fetch(url, init);
  for (const ms of delays) {
    if (!isGatewayError(response)) break;
    await wait(ms, init.signal);
    response = await fetch(url, init);
  }
  serverUpdating.set(isGatewayError(response));
  return response;
}

/** The error a failed answer throws: its body, or a readable line for the gateway's HTML page. */
async function errorOf(response: Response): Promise<ApiError> {
  if (isGatewayError(response)) return new ApiError(i18n.t("server_updating.error"), response.status);
  const errorBody = await response.text();
  return new ApiError(errorBody || `HTTP ${response.status}`, response.status);
}

let toSignIn = false;
let startingOver = false;
let staying: ReturnType<typeof setTimeout> | undefined;
/** A page still here so long after its reload began was told to stay (the studio asks about its own edits). */
const STAYED_AFTER_MS = 5000;
/** True while the page is being sent away: to /login for a session that ran out (Chrome asks "Leave site?"
 *  inside that very assignment), or to start over (`startOver`). A page has nothing to ask then. */
export const isSentAway = () => toSignIn || startingOver;

function handleUnauthorized(): never {
  toSignIn = true;
  try { window.location.href = "/login"; } finally { toSignIn = false; }
  throw new Error("Unauthorized");
}

/** The one refresh on its way: parallel requests share it. */
let refresh: { answer: Promise<boolean>; limit: TimeLimit } | null = null;

/** Every request that met a 401 waits for the one refresh: without an answer by then it is given up, and
 *  the next request asks again. */
const REFRESH_TIMEOUT_MS = 20_000;

/** Whether the session was renewed; false: it is over. Throws when the server cannot be reached or does
 *  not answer in time, which says nothing about the session: nobody is signed out for it. */
export async function tryRefresh(): Promise<boolean> {
  if (refresh) return refresh.answer;
  const limit = timeLimit(REFRESH_TIMEOUT_MS);
  const answer = limit.within(fetch(`${BASE_URL}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    signal: limit.signal,
  })).then((res) => res.status === 200).finally(() => {
    limit.clear();
    if (refresh?.limit === limit) refresh = null; // or the next person's own is on its way already
  });
  refresh = { answer, limit };
  return answer;
}

/** Aborted, and replaced, when someone signs in or out. */
let session = new AbortController();
/** For a request that asks who is signed in. */
export const sessionSignal = (): AbortSignal => session.signal;

/**
 * Someone signs in or out. A refresh or a check of the session before, still on its way, is given up: its
 * late answer would bring that person back, the refresh with new cookies. For whoever waits for it this is
 * a lost connection, not the end of a session. The server may renew it all the same, which harms nobody:
 * a refresh token is not used up by a refresh, so the one the browser still holds stays good.
 */
export function dropSessionRequests(): void {
  const why = new TypeError("Someone signed in or out");
  const [askedNow, refreshing] = [session, refresh];
  session = new AbortController();
  refresh = null;
  askedNow.abort(why);
  refreshing?.limit.giveUp(why);
}

/**
 * The page starts over, as whoever is signed in now: another tab signed out, or someone else in. It runs on
 * until the new one is here, so what it asked about the session is given up first. A save that waited for
 * that fails now, before Safari asks whether to leave.
 */
export function startOver(reload: () => void): void {
  startingOver = true;
  dropSessionRequests();
  reload();
  clearTimeout(staying);
  staying = setTimeout(() => { startingOver = false; }, STAYED_AFTER_MS);
}

export async function apiClient<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  // A FormData body must set its own Content-Type: only the browser knows the
  // multipart boundary, and forcing JSON here makes the upload unparseable.
  // The server answers in the language the app is showing, whatever the
  // browser itself would send. Built per request: the retry after a token
  // refresh must carry the language as it is by then.
  const buildHeaders = (): HeadersInit => ({
    ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers as Record<string, string> | undefined),
    ...languageHeaders(),
  });

  const response = await fetchThroughGateway(`${BASE_URL}${path}`, {
    ...options,
    credentials: "include",   // send HttpOnly cookie on every request
    headers: buildHeaders(),
  });

  // A 401 from a sign-in endpoint means "these credentials were rejected",
  // not "your session expired": refreshing and bouncing to /login would only
  // reload the login page and swallow the error the page wants to show.
  if (response.status === 401 && NO_SESSION_RETRY_PATHS.has(path)) {
    const errorBody = await response.text();
    throw new ApiError(errorBody || `HTTP ${response.status}`, response.status);
  }

  if (response.status === 401) {
    // Do not recurse into the refresh endpoint itself.
    if (path === "/auth/refresh") {
      handleUnauthorized();
    }

    const refreshed = await tryRefresh();
    if (!refreshed) {
      handleUnauthorized();
    }

    // Retry the original request once with the same options.
    const retryResponse = await fetchThroughGateway(`${BASE_URL}${path}`, {
      ...options,
      credentials: "include",
      headers: buildHeaders(),
    });

    if (retryResponse.status === 401) {
      handleUnauthorized();
    }

    if (!retryResponse.ok) throw await errorOf(retryResponse);
    return bodyOf<T>(retryResponse);
  }

  if (!response.ok) throw await errorOf(response);
  return bodyOf<T>(response);
}

/**
 * A successful answer's body. A 204 has none, even when it is labelled JSON (FastAPI's DELETE
 * /apartments/{id} is): parsing it threw, and the web said the delete failed after it had worked.
 */
async function bodyOf<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("Content-Type") ?? "";
  if (contentType.startsWith("image/")) return response.blob() as Promise<T>;
  if (contentType.includes("application/json")) {
    return response.json() as Promise<T>;
  }
  return response.text() as unknown as T;
}

/** Shared handler for endpoints that fetch() directly instead of going
 * through `apiClient` (streaming/blob responses). Exposed so those domain
 * modules can reproduce the original inline 401 handling exactly. */
export { handleUnauthorized };
