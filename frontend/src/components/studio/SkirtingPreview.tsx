import { trimOutline, type TrimProfileDef } from "@/lib/trimProfiles"

// Same section as the room mesh, with depth exaggerated so the milling
// stays legible at phone thumbnail sizes.
export function SkirtingPreview({ def }: { def: TrimProfileDef }) {
  const outline = trimOutline(def)
  const point = ([x, y]: number[], far = false) =>
    [9 + 27 * x + (far ? 94 : 0), 86 - 66 * y + 6 * x - (far ? 15 : 0)].join(",")
  return (
    <svg aria-hidden="true" viewBox="0 0 140 100" className="block w-full rounded-lg bg-slate-100">
      <path d="M9 86 L36 96 L138 78 L106 69 Z" fill="#cbd5e1" />
      {outline.slice(1).map((b, i) => {
        const a = outline[i]
        const dx = (b[0] - a[0]) * def.defaultWidthMm
        const dy = (b[1] - a[1]) * def.defaultHeightMm
        const light = (0.35 * dy - dx) / (Math.hypot(dx, dy) || 1)
        const shade = "hsl(38 27% " + Math.min(99, 78 + 22 * light) + "%)"
        return <polygon key={i} points={[point(a), point(a, true), point(b, true), point(b)].join(" ")}
          fill={shade} stroke={shade} strokeWidth="0.6" />
      })}
      <polygon points={outline.map(p => point(p)).join(" ")} fill="#fffaf0" stroke="#938775" strokeWidth="1.3" />
    </svg>
  )
}
