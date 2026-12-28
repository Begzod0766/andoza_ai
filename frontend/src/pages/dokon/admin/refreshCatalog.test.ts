import { expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { refreshCatalog } from "./refreshCatalog";

it("invalidates cached models on every surface without fetching inactive lists", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
  const read = vi.fn().mockResolvedValue([]);
  const keys = [["admin", "products", "overview"], ["admin", "furniture"], ["shop", "furniture"], ["catalog-furniture", "all"]];
  for (const queryKey of keys) await client.fetchQuery({ queryKey, queryFn: read });
  client.setQueryData(["apartments"], []);
  refreshCatalog(client, "model");
  expect(read).toHaveBeenCalledTimes(keys.length);
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryState(["apartments"])?.isInvalidated).toBe(false);
  await client.fetchQuery({ queryKey: keys[2], queryFn: read });
  expect(read).toHaveBeenCalledTimes(keys.length + 1);
});
