import { arcLabelText } from './arcLabel'

/**
 * A ring button's name with its Uzbek syllable breaks (`arcLabelText`). The soft hyphens are for the
 * eye only: a screen reader, and the button's accessible name, get the name as written.
 */
export function ArcLabelText({ label, lang }: { label: string; lang: string | undefined }) {
  const shown = arcLabelText(label, lang)
  if (shown === label) return <>{label}</>
  return (
    <>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{label}</span>
    </>
  )
}
