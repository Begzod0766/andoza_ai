import { BrickWall, CircleCheck, Hammer, Droplet, Grid3x3, Lightbulb, Paintbrush, PaintRoller, Plug, Sofa, Wrench, type LucideIcon } from "lucide-react";
import type { PhaseKey } from "@/lib/phases";

/** Each stage's icon (spec 2026-12-01), on the ⋮ menu's stage rows (PhoneMenuRows). */
const STAGE_ICONS: Record<PhaseKey | "full", LucideIcon> = {
  demontaj: Hammer,
  quvurlar: Wrench,
  suvoq: BrickWall,
  shpaklovka: PaintRoller,
  boyoq: Paintbrush,
  pol: Grid3x3,
  montaj: Plug,
  jihozlar: Droplet,
  chiroq: Lightbulb,
  mebel: Sofa,
  full: CircleCheck,
};

export function StageIcon({ stage, size }: { stage: PhaseKey | "full"; size: number }) {
  const Icon = STAGE_ICONS[stage] ?? CircleCheck;
  return <Icon size={size} aria-hidden="true" data-stage-icon={stage} className="shrink-0" />;
}

