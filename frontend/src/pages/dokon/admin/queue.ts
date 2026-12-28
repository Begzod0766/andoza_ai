import type { ModerationTarget, PendingQueue } from "@/lib/api";

export const queueKinds = ["stores", "ustalar", "furniture", "wallpapers", "materials"] as const satisfies readonly ModerationTarget[];

export function pendingTotal(queue?: PendingQueue) {
  return queueKinds.reduce((sum, kind) => sum + (queue?.[kind]?.length ?? 0), 0);
}
