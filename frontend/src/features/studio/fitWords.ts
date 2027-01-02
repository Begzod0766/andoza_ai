import type { TFunction } from 'i18next'
import type { FitWarning } from '@/lib/furnitureFit'

/** What the user is told of a piece that does not fit (lib/furnitureFit), `name` being what they call it. The size of a
 *  made one is changed on the /mebel page and nowhere else, so that is where they are sent. */
export function fitWords({ kind, made, over }: FitWarning, name: string, t: TFunction): string {
  if (kind === 'ceiling') return t(over ? 'studio.furn.fit_ceiling_over' : 'studio.furn.fit_ceiling_touch', { name })
  return t(kind === 'outside' && made ? 'studio.furn.fit_outside_made' : `studio.furn.fit_${kind}`, { name })
}
