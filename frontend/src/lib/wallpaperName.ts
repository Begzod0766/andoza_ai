/** A file name's image extension. */
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|heic)$/i
/** A run of digits too long to be a number anyone reads (a phone's or a site's file id). */
const LONG_ID = 7

/**
 * The name a wallpaper is shown by. An upload with no name of its own was named after its file
 * (`backend/app/routers/wallpapers.py`), and the phone showed «_ (21).jpeg» (QA 2026-12, K12): the
 * extension and the underscores are dropped, and a name with no word left is the kind (`kindLabel`,
 * «Oboy») and its number. A name that is not a file name is left as it is.
 */
export function wallpaperName(name: string, kindLabel: string): string {
  if (!IMAGE_EXT.test(name)) return name
  const bare = name.replace(IMAGE_EXT, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim()
  if (/\p{L}/u.test(bare)) return bare
  const num = bare.match(/\d+/g)?.find((d) => d.length < LONG_ID)
  return num ? `${kindLabel} ${num}` : kindLabel
}
