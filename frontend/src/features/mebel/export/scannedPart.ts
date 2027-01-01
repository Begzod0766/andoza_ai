import type { Part, PartRole } from "@/features/mebel/engine";
import { ROLE_CODE, materialKey, partFingerprint, partKeys } from "./labels";

const ROLE_OF = new Map(Object.entries(ROLE_CODE).reverse().map(([role, code]) => [code, role as PartRole]));

export interface Scanned {
  /** the part to show: the label's own, under whatever number it has now */
  part: Part | null
  /** the label's part is not as it was when the label was printed */
  changed: boolean
  /** the number on the label is another part's now */
  taken: boolean
  /** what the label's part was, when it is not in the project any more */
  gone: PartRole | null
}

/**
 * What a scanned label is about: its number (?p), what the part was made of when it was printed
 * (?v) and what the part was (?k). A label from before ?k has the number alone to go by.
 */
export function scannedPart(parts: Part[], label: { id: string | null; print: string | null; key: string | null }): Scanned {
  const numbered = label.id ? parts.find((p) => p.id === label.id) ?? null : null;
  const asPrinted = (p: Part) => !label.print || label.print === partFingerprint(p, materialKey(p));
  const role = ROLE_OF.get(/^([a-z]{2})[0-9a-z]{5}\d+$/.exec(label.key ?? "")?.[1] ?? "");
  if (!role) return { part: numbered, changed: numbered !== null && !asPrinted(numbered), taken: false, gone: null };
  // alike in everything and with the same role: it is as good as the label's own part. Not so a free
  // part, which has a name of its own.
  if (numbered && role !== "free" && ROLE_CODE[numbered.role] === ROLE_CODE[role] && asPrinted(numbered)) {
    return { part: numbered, changed: false, taken: false, gone: null };
  }
  const keys = partKeys(parts);
  const own = parts.find((p) => keys.get(p) === label.key) ?? null;
  return { part: own, changed: own !== null && !asPrinted(own), taken: numbered !== null && numbered !== own, gone: own ? null : role };
}
