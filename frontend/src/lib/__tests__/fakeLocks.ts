/**
 * The browser's own list of who holds what (Web Locks), for tests with several tabs of one browser: jsdom has
 * none. A tab closed or crashed loses its locks: `close` its name's end.
 */
export function fakeLocks() {
  const held = new Map<string, () => void>()
  const locks = {
    request: (name: string, hold: () => Promise<void>) =>
      new Promise<void>((done) => {
        held.set(name, () => { held.delete(name); done() })
        void hold().then(() => held.get(name)?.())
      }),
    query: async () => ({ held: [...held.keys()].map((name) => ({ name, mode: 'exclusive' })), pending: [] }),
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  return {
    /** The tab whose id ends this way is gone, without a word: a crash. */
    close: (tab: string) => { [...held].filter(([name]) => name.endsWith(tab)).forEach(([, free]) => free()) },
    open: () => [...held.keys()],
    remove: () => { delete (navigator as { locks?: unknown }).locks },
  }
}
