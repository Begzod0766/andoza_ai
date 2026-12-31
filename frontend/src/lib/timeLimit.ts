export interface TimeLimit {
  /** For the requests: aborted when the time is up. */
  signal: AbortSignal;
  /** The answer, or a TimeoutError when the time is up first. The wait ends then even where the signal
   *  does not reach: a request may be waiting for the session refresh all of them share. */
  within<T>(answer: Promise<T>): Promise<T>;
  clear(): void;
}

/** A time limit for one request, or for several made one after another. */
export function timeLimit(ms: number): TimeLimit {
  const abort = new AbortController();
  let giveUp: (why: unknown) => void = () => {};
  const over = new Promise<never>((_, reject) => { giveUp = reject; });
  over.catch(() => {}); // the time may be up between two requests
  const timer = setTimeout(() => {
    // Not an AbortError: that one is the person's own "cancel", which pages pass over in silence.
    const why = new DOMException("No answer in time", "TimeoutError");
    giveUp(why);
    abort.abort(why);
  }, ms);
  return {
    signal: abort.signal,
    within: (answer) => Promise.race([answer, over]),
    clear: () => clearTimeout(timer),
  };
}

/** One request that is given up after `ms`. */
export async function inTime<T>(ms: number, request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const limit = timeLimit(ms);
  try { return await limit.within(request(limit.signal)); } finally { limit.clear(); }
}
