import { useTranslation } from "react-i18next";
import type { Part } from "@/features/mebel/engine";
import { assemblyViews, isFront } from "./assembly";

/** What the drawing may take of a printed page, under its title. */
const PRINT_HEIGHT = "166mm";

/** A cabinet seen from the front and from its left side, every part with its id in one of the two. */
export function AssemblyDrawing({ label, parts, print = false }: { label: string; parts: Part[]; print?: boolean }) {
  const { t } = useTranslation();
  if (parts.length === 0) return null;
  const { font, views } = assemblyViews(parts, print);
  return (
    <section data-testid="assembly" className="flex flex-col gap-2">
      <h3 className={print ? "text-lg font-bold" : "text-sm font-bold"}>{t("mebel.drill.assembly", { label })}</h3>
      {/* side by side where there is room for both, else one under the other */}
      <div className="flex flex-wrap gap-4">
        {views.map((v) => {
          const title = t(`mebel.drill.view_${v.view}`);
          return (
            <figure key={v.view} className={`min-w-[260px] flex-1 ${print ? "" : "max-w-md"}`}>
              <figcaption className="text-xs text-neutral-500">{title}</figcaption>
              <svg viewBox={v.viewBox.join(" ")} role="img" aria-label={`${label} — ${title}`} className="h-auto w-full"
                style={print ? { maxHeight: PRINT_HEIGHT } : undefined}>
                {v.boxes.map((b) => (
                  <rect key={b.id} data-part={b.id} x={b.x} y={b.y} width={b.w} height={b.h}
                    fill={isFront(b.role) ? "rgba(185,160,122,0.35)" : "#f5f5f4"} stroke="#111" strokeWidth={font / 16} />
                ))}
                {v.tags.map(({ id, line }) => line && (
                  <g key={id}>
                    <polyline points={line.map((p) => p.join(",")).join(" ")} fill="none" stroke="#111" strokeWidth={font / 20} />
                    <circle cx={line[line.length - 1][0]} cy={line[line.length - 1][1]} r={font / 8} fill="#111" />
                  </g>
                ))}
                {v.tags.map((tag) => (
                  // a white edge round the letters: a shelf behind a door goes through its id
                  <text key={tag.id} data-tag={tag.id} x={tag.x} y={tag.y} textAnchor={tag.anchor} dominantBaseline="central"
                    fontSize={font} fill="#111" stroke="#fff" strokeWidth={font / 4} paintOrder="stroke">{tag.id}</text>
                ))}
              </svg>
            </figure>
          );
        })}
      </div>
    </section>
  );
}
