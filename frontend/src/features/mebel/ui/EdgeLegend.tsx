import { useTranslation } from "react-i18next";
import { edgeNames } from "@/features/mebel/engine";
import type { CutGroup, PartRole } from "@/features/mebel/engine";

/** Parts whose edges carry the same names, and what the legend calls them. */
const GROUPS = [
  ["sides", ["side_left", "side_right"]],
  ["panels", ["bottom", "top", "rail_front", "rail_back", "shelf"]],
  ["door", ["door"]],
  ["drawer_front", ["drawer_front"]],
  ["drawer_front_vertical", ["drawer_front_vertical"]],
  ["drawer_side", ["drawer_side"]],
  ["drawer_end", ["drawer_end"]],
] as const satisfies readonly (readonly [string, readonly PartRole[]])[];

/** Which edge L1, L2, W1 and W2 are, for the kinds of part in the cut list. */
export function EdgeLegend({ groups }: { groups: CutGroup[] }) {
  const { t } = useTranslation();
  const roles = new Set(groups.flatMap((g) => g.roles));
  const shown = GROUPS.filter(([, own]) => own.some((r) => roles.has(r)));
  if (shown.length === 0) return null;
  return (
    <ul data-testid="edge-legend" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
      {shown.map(([key, own]) => {
        const names = edgeNames(own[0])!;
        return (
          <li key={key}>
            <span className="font-semibold text-ink">{t(`mebel.edge_legend.${key}`)}:</span>{" "}
            {(["L1", "L2", "W1", "W2"] as const).map((s) => `${s} ${t(`mebel.edge_side.${names[s]}`)}`).join(", ")}
          </li>
        );
      })}
    </ul>
  );
}
