/** Reading a model's file from the server. */
import { inTime } from '@/lib/timeLimit'

/** How long a file is waited for. One made on /mebel is a few kilobytes, 5 MB at the most. */
export const MADE_FILE_MS = 30_000
/** An imported one may be 100 MB, on a phone's connection. */
export const IMPORTED_FILE_MS = 600_000

/**
 * The file at `url`, or null when it cannot be had within `ms`: a request may also never end, and is
 * then given up, so that the next ask makes a new one. Check both the response status and the file
 * signature, since a Wi-Fi login page may be returned with status 200.
 */
export async function readGlb(url: string, ms: number): Promise<ArrayBuffer | null> {
  try {
    const bytes = await inTime(ms, async (signal) => {
      const response = await fetch(url, { signal })
      if (response.ok === false) throw new Error('GLB request failed')
      return response.arrayBuffer()
    })
    return new TextDecoder().decode(bytes.slice(0, 4)) === 'glTF' ? bytes : null
  } catch {
    return null
  }
}
