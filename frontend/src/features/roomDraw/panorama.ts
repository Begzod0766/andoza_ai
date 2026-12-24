import { areaMm2, bounds, MAX_WALL_MM, MIN_WALL_MM, selfIntersects, wallsOf, type Pt } from "./geometry";

// PanoramaViewer uses a YXZ camera facing -Z. Intersect its centre ray with y=0.
export function floorCorner(yaw: number, pitch: number, heightCm: number): Pt | null {
  if (![yaw, pitch, heightCm].every(Number.isFinite) || pitch >= 0 || pitch <= -Math.PI / 2 ||
      heightCm < 30 || heightCm > 300) return null;
  const distance = heightCm * 10 / Math.tan(-pitch);
  if (distance > 35000) return null;
  return { x: Math.round(-Math.sin(yaw) * distance), z: Math.round(-Math.cos(yaw) * distance) };
}

// Level the first wall so the editor reports useful bounding dimensions.
export function levelPlan(points: Pt[]): Pt[] {
  if (points.length < 2) return points;
  const [a, b] = points;
  const angle = Math.atan2(b.z - a.z, b.x - a.x);
  const c = Math.cos(angle), s = Math.sin(angle);
  return points.map(({x, z}) => ({
    x: Math.round(x*c + z*s),
    z: Math.round(z*c - x*s),
  }));
}

export function validPlan(points: unknown): points is Pt[] {
  if (!Array.isArray(points) || points.length < 3 || points.length > 16 ||
      !points.every(p => p && Number.isInteger(p.x) && Number.isInteger(p.z) &&
        Math.abs(p.x) <= 35000 && Math.abs(p.z) <= 35000)) return false;
  if (new Set(points.map(p => [p.x,p.z].join(","))).size !== points.length) return false;
  const outline = { vertices: points, closed: true };
  const box = bounds(points);
  return areaMm2(points) >= 1000000 && box.width <= MAX_WALL_MM && box.depth <= MAX_WALL_MM &&
    !selfIntersects(outline) && wallsOf(outline).every(w => w.length >= MIN_WALL_MM && w.length <= MAX_WALL_MM);
}
