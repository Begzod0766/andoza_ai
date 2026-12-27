import { useId } from 'react'
import type { plannerSession } from '@/features/studio/plannerSession'
import type { Rect, WallInfo } from '@/lib/aiDesignLayout'
import type { Choice, Placement } from '@/lib/spacePlanner'

type Session = ReturnType<typeof plannerSession>
type Props = { session: Session; choice: Choice; locks: Set<string>; small?: boolean; selected?: string; select?(id: string): void }

function drawing(r: Rect) {
  return 'translate(' + r.x + ' ' + r.z + ') rotate(' + (-r.rotation * 180 / Math.PI) + ')'
}
function segment(w: WallInfo, from: number, to: number) {
  return { x1: w.midX + w.dirX * from, y1: w.midZ + w.dirZ * from, x2: w.midX + w.dirX * to, y2: w.midZ + w.dirZ * to }
}

function Footprint({ p, name, color, small }: { p: Placement; name: string; color: string; small?: boolean }) {
  const { role, rect: r } = p
  const x = -r.w / 2, y = -r.d / 2
  const rug = role === 'rug'
  const rounded = role === 'lamp' || (rug && /oval|dumaloq|aylana|round|circular|кругл|овальн/i.test(name))
  const box = { x, y, width: r.w, height: r.d, rx: rounded ? r.w / 2 : 0.055, ry: rounded ? r.d / 2 : 0.055 }
  const couch = role === 'sofa' || role === 'armchair'
  return <g transform={drawing(r)}>
    <rect {...box} stroke={color} strokeWidth={0.018} fill={rug ? '#cdf0e7' : color} />
    {!small && <g transform={'scale(' + r.w + ' ' + r.d + ')'} fill="white" fillOpacity=".23" stroke="white" strokeOpacity=".76"
      strokeWidth=".018" strokeLinejoin="round">
      {rug ? <rect x={-0.45} y={-0.43} width={0.9} height={0.86} rx={rounded ? 0.45 : 0.02} ry={rounded ? 0.43 : 0.03}
        stroke={color} strokeWidth={0.01} strokeDasharray=".026 .014" fill="none" />
      : couch ? <>
        <path d="M-.47 .38V-.46H.47V.38H.38V-.26H-.38V.38Z" />
        <path d="M-.38 .39H.38M-.38 -.26V.39M.38 -.26V.39" />
        {role === 'sofa' && <path d="M-.13 -.26V.39M.13 -.26V.39" />}
      </> : role === 'bed' ? <>
        <rect x={-0.41} y={-0.43} width={0.36} height={0.18} rx={0.04} />
        <rect x={0.05} y={-0.43} width={0.36} height={0.18} rx={0.04} />
        <path d="M-.5 -.17H.5V.46H-.5Z" />
      </> : role === 'machine' || role === 'lamp' ? <circle r=".35" strokeWidth=".04" />
      : role === 'wardrobe' || role === 'shelf' || role === 'kitchen_set' ? <path d="M-.44 .32H.44V.48H-.44ZM0 -.48V.48" />
      : <rect x={-0.43} y={-0.39} width={0.86} height={0.78} rx={0.04} />}
    </g>}
  </g>
}

/** The plan reads the same metre coordinates as 3D. Only the glyphs use screen-relative sizes. */
export function PlannerMap({ session, choice, locks, small, selected, select }: Props) {
  const pattern = useId().replace(/:/g, '')
  const { model, input } = session
  const { minX, minZ, maxX, maxZ } = model.box
  const scale = Math.max(maxX - minX, maxZ - minZ)
  const pad = scale * 0.045
  const view = [minX - pad, minZ - pad, maxX - minX + 2 * pad, maxZ - minZ + 2 * pad]
  const shapes = [...choice.placements].sort((a, b) => Number(b.role === 'rug') - Number(a.role === 'rug'))
  const items = shapes.map(p => {
    const idx = input.items.findIndex(i => i.id === p.id)
    const item = input.items[idx]
    const fixed = locks.has(p.id) || item.locked
    const color = fixed ? '#5c687f' : p.role === 'rug' ? '#188673' : '#335bc8'
    return { p, idx, name: item.name, color }
  })
  const radius = scale / (items.length > 20 ? 42 : 32)
  const active = items.find(i => i.p.id === selected)
  return (
    <svg viewBox={view.join(' ')} className={small ? 'h-14 w-full' : 'h-[27dvh] min-h-40 max-h-72 w-full md:h-[34dvh]'}
      aria-hidden={!!small}>
      {!small && <>
        <defs><pattern id={pattern} width={0.5} height={0.5} patternUnits="userSpaceOnUse">
          <circle cx=".25" cy=".25" r={scale / 300} fill="#cad4e1" />
        </pattern></defs>
        <rect x={minX} y={minZ} width={maxX - minX} height={maxZ - minZ} fill={'url(#' + pattern + ')'} />
      </>}
      {model.clear.filter(z => z.kind === 'door').map(({ rect: r }, i) =>
        <rect key={i} transform={drawing(r)} x={-r.w / 2} y={-r.d / 2} width={r.w} height={r.d} rx={0.04} fill="#fff1ce" />)}
      {input.solid.map((r, i) => <rect key={i} transform={drawing(r)} x={-r.w / 2} y={-r.d / 2} width={r.w} height={r.d} fill="#64748b" />)}
      {items.map(({ p, idx, name, color }) =>
        <g key={p.id} className={small ? undefined : 'cursor-pointer focus-visible:outline-blue-600'}
          role={small ? undefined : 'button'} tabIndex={small ? undefined : 0}
          aria-pressed={small ? undefined : p.id === selected} aria-label={small ? undefined : (idx + 1) + ' · ' + name}
          onClick={small ? undefined : () => select?.(p.id)}
          onKeyDown={small ? undefined : e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); select?.(p.id) }
          }}>
          <Footprint p={p} name={name} color={color} small={small} />
        </g>)}
      {model.walls.map(w => <line key={w.id} {...segment(w, -w.length / 2, w.length / 2)} stroke="#334155" strokeWidth={scale / 64} strokeLinecap="round" />)}
      {model.openings.map((o, i) => {
        const wall = model.walls.find(w => w.id === o.wallId)!
        return <line key={i} {...segment(wall, o.from, o.to)} stroke={o.kind === 'door' ? '#e9a023' : '#22b8ce'} strokeWidth={scale / 40} />
      })}
      {!small && active && <rect transform={drawing(active.p.rect)} x={-active.p.rect.w / 2} y={-active.p.rect.d / 2}
        width={active.p.rect.w} height={active.p.rect.d} rx=".04" pointerEvents="none" fill="none" stroke="#ea6108" strokeWidth={scale / 85} />}
      {!small && items.map(({ p, idx, color }) => {
        const r = p.rect
        const offset = p.role === 'rug' ? Math.max(0, r.w / 2 - radius * 1.6) : 0
        return <g key={p.id} transform={'translate(' + (r.x - Math.cos(r.rotation) * offset) + ' ' + (r.z + Math.sin(r.rotation) * offset) + ')'}
          aria-hidden="true" className="cursor-pointer" onClick={() => select?.(p.id)}>
          <circle r={radius} fill={selected === p.id ? '#bc4200' : color} stroke="#fff" strokeWidth={radius * 0.1} />
          <text dominantBaseline="central" textAnchor="middle" fontWeight="bold" fontSize={radius * (idx < 9 ? 1.4 : 1.08)} fill="white">{idx + 1}</text>
        </g>
      })}
    </svg>
  )
}
