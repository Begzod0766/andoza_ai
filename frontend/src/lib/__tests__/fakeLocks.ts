/**
 * The browser's own list of who holds what (Web Locks), for tests with several tabs of one browser: jsdom has
 * none. A tab closed or crashed loses its locks: `close` it.
 */
export function fakeLocks() {
  const held = new Map<string, () => void>()
  const turns = new Map<string, Promise<void>>()
  const locks = {
    /** One held already is waited for. */
    request: (name: string, hold: () => Promise<void>) => {
      const start = () => new Promise<void>((done) => {
        const free = () => { if (held.get(name) === free) held.delete(name); done() }
        held.set(name, free)
        void hold().then(free)
      })
      const turn = held.has(name) ? turns.get(name)!.then(start) : start()
      turns.set(name, turn)
      return turn
    },
    query: async () => ({ held: [...held.keys()].map((name) => ({ name, mode: 'exclusive' })), pending: [] }),
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  return {
    /** The tab of this id is gone, without a word: a crash. */
    close: (tab: string) => { [...held].filter(([name]) => name.includes(tab)).forEach(([, free]) => free()) },
    open: () => [...held.keys()],
    remove: () => { delete (navigator as { locks?: unknown }).locks },
  }
}
