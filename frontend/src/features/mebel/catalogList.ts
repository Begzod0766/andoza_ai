import { queryOptions } from "@tanstack/react-query";
import { getMaterials } from "@/lib/api";
import type { Material } from "@/lib/api";

const NO_ANSWER_MS = 20_000;
const PAGE = 100; // the server's largest page
const MAX_PAGES = 5;

/** One category of the shop's catalogue, page by page (up to 500 products). A request lost on the way
 *  would never end, and "Kesildi" and the PDF would wait with it: 20 seconds without the next page count
 *  as a failure, so it can be asked again. A list that keeps coming, however slowly, is waited for.
 *  The reading goes on after the failure too: a list that comes after all is given to `late`. */
export function catalogList(category: string, late: (list: Material[]) => void): Promise<Material[]> {
  return new Promise((resolve, reject) => {
    let failed = false;
    const page = async (n: number) => {
      const timer = setTimeout(() => {
        failed = true;
        reject(new DOMException("No answer in time", "TimeoutError"));
      }, NO_ANSWER_MS);
      try {
        return await getMaterials({ category, per_page: PAGE, page: n });
      } finally {
        clearTimeout(timer);
      }
    };
    const read = async () => {
      const all: Material[] = [];
      for (let n = 1; n <= MAX_PAGES; n++) {
        const items = await page(n);
        all.push(...items);
        if (items.length < PAGE) break;
      }
      return all;
    };
    read().then((list) => (failed ? late(list) : resolve(list)), reject);
  });
}

/** The same list for every /mebel page: they share the answer. */
export const catalogQuery = (category: string) => {
  const queryKey = ["mebel", "catalog", category];
  return queryOptions({
    queryKey,
    queryFn: ({ client }) => catalogList(category, (list) => {
      // asked again meanwhile, and answered: that one is newer
      if (client.getQueryData(queryKey) === undefined) client.setQueryData(queryKey, list);
    }),
    staleTime: 10 * 60_000,
  });
};
