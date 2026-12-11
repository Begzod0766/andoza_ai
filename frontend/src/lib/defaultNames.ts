import i18n from '@/i18n'

/** Name given to a room created without one, in the interface language of the moment (never at import time). */
export function defaultRoomName(): string {
  return i18n.t('wizard.xona')
}

/** Name given to an apartment created without one. */
export function defaultApartmentName(): string {
  return i18n.t('studio.lib.default_apartment')
}

/** The name a room made through a wall is given: «Yangi xona 1», «Yangi xona 2», … — one past the
 *  highest number already used by a room of the flat named that way (in any interface language). */
export function nextNewRoomName(names: readonly (string | null | undefined)[]): string {
  const prefixes = ['uz', 'ru', 'en'].map((lng) => i18n.t('studio.new_room.title', { lng }).toLowerCase())
  let max = 0
  for (const raw of names) {
    const name = (raw ?? '').trim().toLowerCase()
    for (const p of prefixes) {
      if (!name.startsWith(p)) continue
      const m = /^\s+(\d+)$/.exec(name.slice(p.length))
      if (m) max = Math.max(max, Number(m[1]))
    }
  }
  return `${i18n.t('studio.new_room.title')} ${max + 1}`
}
