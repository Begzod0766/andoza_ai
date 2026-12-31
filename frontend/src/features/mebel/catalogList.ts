import { getCatalogMaterials } from "@/lib/api";
import type { Material } from "@/lib/api";

const NO_ANSWER_MS = 20_000;

/** One category of the shop's catalogue, for every /mebel page: they share the answer. A request lost
 *  on the way would never end, and "Kesildi" and the PDF would wait with it: after 20 seconds it
 *  counts as failed, so it can be asked again. */
export async function catalogList(category: string): Promise<Material[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException("No answer in time", "TimeoutError")), NO_ANSWER_MS);
  });
  try {
    return await Promise.race([getCatalogMaterials(category), late]);
  } finally {
    clearTimeout(timer);
  }
}
