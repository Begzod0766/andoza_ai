export interface TimeLimit {
  /** For the requests: aborted when the time is up. */
  signal: AbortSignal;
  /** The answer, or an error when the time is up first. The wait ends then even where the signal does not
   *  reach: a request may be waiting for the session refresh all of them share. */
  within<T>(answer: Promise<T>): Promise<T>;
  /** Ends the wait now, for this reason. */
  giveUp(why: Error): void;
  clear(): void;
}

/** A time limit for one request, or for several made one after another. */
export function timeLimit(ms: number): TimeLimit {
  const abort = new AbortController();
  let end: (why: Error) => void = () => {};
  const over = new Promise<never>((_, reject) => { end = reject; });
  over.catch(() => {}); // the time may be up between two requests
  const giveUp = (why: Error) => { end(why); abort.abort(why); };
  // What fetch itself throws for a lost connection: the pages wait that out, say it in the person's
  // language and try again (isGatewayError, isOfflineError). An AbortError would be the person's own
  // "cancel", which they pass over in silence.
  const timer = setTimeout(() => giveUp(new TypeError("No answer in time")), ms);
  return {
    signal: abort.signal,
    within: (answer) => Promise.race([answer, over]),
    giveUp,
    clear: () => clearTimeout(timer),
  };
}

/** One request that is given up after `ms`. */
export async function inTime<T>(ms: number, request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const limit = timeLimit(ms);
  try { return await limit.within(request(limit.signal)); } finally { limit.clear(); }
}
