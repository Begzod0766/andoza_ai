/**
 * Scrollable gallery of window types. Shown in the Mebelirovka palette once a
 * window is placed (and while the window tool is armed, where it picks the
 * type the next window is created with).
 */
import { WINDOW_STYLES } from '@/lib/windowStyles'
import { useTranslation } from 'react-i18next'
import { WindowElevation } from './WindowElevation'

export function WindowStylePicker({
  value,
  onPick,
  title,
  hint,
}: {
  value: string
  onPick: (styleId: string) => void
  title: string
  hint?: string
}) {
  const { t } = useTranslation()
  return (
    <div>
      <p className="mb-2 text-xs font-semibold text-slate-700">{title}</p>
      <div className="grid max-h-80 grid-cols-[repeat(auto-fit,minmax(min(100%,120px),1fr))] gap-2 overflow-y-auto pr-1">
        {WINDOW_STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={value === s.id}
            onClick={() => onPick(s.id)}
            title={t(s.labelKey)}
            className={`min-w-0 rounded-xl border-2 p-1.5 transition-colors ${
              value === s.id ? 'border-blue-700 bg-blue-50' : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            <span className="block h-11">
              <WindowElevation style={s} strokeWidth={1} />
            </span>
            <span className="mt-1 block break-words text-xs font-medium leading-4 text-slate-700">{t(s.labelKey)}</span>
          </button>
        ))}
      </div>
      {hint && <p className="mt-2 text-xs leading-4 text-slate-600">{hint}</p>}
    </div>
  )
}
