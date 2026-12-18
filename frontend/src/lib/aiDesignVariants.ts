import type { AiDesignAvoid, AiDesignPlan, AiPlanFloor } from '@/lib/api'

/** What of *plan* the next variant is to differ from. */
export function avoidOf(plan: AiDesignPlan): AiDesignAvoid {
  const main = plan.walls.main;
  const floor = plan.floor as (AiPlanFloor & { id?: string }) | null;
  return {
    wall_color: main?.type === 'paint' ? main.color : null,
    paint_id: main?.type === 'paint' ? main.material_id ?? null : null,
    wallpaper_id: main?.type === 'shop_oboy' ? main.id : null,
    accent_wall: plan.walls.accent?.wall ?? null,
    accent_color: plan.walls.accent?.color ?? null,
    floor_id: floor?.type === 'shop_floor' ? floor.id ?? null : null,
    floor_type: floor?.type ?? null,
    lights: plan.lights.map((l) => l.type),
  };
}
