import { useEffect, useState } from 'react'
import { ArrowLeft, Box, Check, ChevronRight, LayoutGrid, LockKeyhole, LockKeyholeOpen, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Choice, PlannerResult } from '@/lib/spacePlanner'
import type { Rect, WallInfo } from '@/lib/aiDesignLayout'
import { plannerSession } from '@/features/studio/plannerSession'
import { useRoomStore } from '@/store/roomStore'

type Session = ReturnType<typeof plannerSession>
type Layout = ReturnType<Session['project']>

export function PlannerEntry({ disabled, onClick }: { disabled: boolean; onClick(): void }) {
  const { t } = useTranslation()
  return (
    <button onClick={onClick} disabled={disabled} type="button" data-testid="planner-open"
      className="flex w-full items-center gap-3 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-white p-3 text-left text-[#2546ae] disabled:opacity-50">
      <LayoutGrid className="size-6 shrink-0" />
      <span className="flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-bold">{t('planner.title')}
          <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-900">{t('planner.tag')}</span>
        </span>
        <span className="mt-0.5 block text-xs leading-snug text-slate-600">{t('planner.intro')}</span>
      </span>
      <ChevronRight className="size-4 shrink-0" />
    </button>
  )
}

function drawing(r: Rect) {
  return 'translate(' + r.x + ' ' + r.z + ') rotate(' + (-r.rotation * 180 / Math.PI) + ')'
}
function segment(w: WallInfo, from: number, to: number) {
  return { x1: w.midX + w.dirX * from, y1: w.midZ + w.dirZ * from, x2: w.midX + w.dirX * to, y2: w.midZ + w.dirZ * to }
}

function FloorPlan({ session, choice, locks, small }: { session: Session; choice: Choice; locks: Set<string>; small?: boolean }) {
  const { model, input } = session
  const { minX, minZ, maxX, maxZ } = model.box
  const scale = Math.max(maxX - minX, maxZ - minZ)
  const pad = scale * 0.04
  const view = [minX - pad, minZ - pad, maxX - minX + 2 * pad, maxZ - minZ + 2 * pad]
  const shapes = [...choice.placements].sort((a, b) => Number(b.role === 'rug') - Number(a.role === 'rug'))
  return (
    <svg viewBox={view.join(' ')} className={small ? 'h-14 w-full' : 'h-[26vh] min-h-36 max-h-72 w-full'} aria-hidden="true">
      {model.clear.filter(z => z.kind === 'door').map(({ rect: r }, i) =>
        <rect key={i} transform={drawing(r)} x={-r.w / 2} y={-r.d / 2} width={r.w} height={r.d} rx={0.05} fill="#fef3c7" />)}
      {input.solid.map((r, i) => <rect key={i} transform={drawing(r)} x={-r.w / 2} y={-r.d / 2} width={r.w} height={r.d} fill="#475569" />)}
      {model.walls.map(w => <line key={w.id} {...segment(w, -w.length / 2, w.length / 2)} stroke="#334155" strokeWidth={scale / 58} strokeLinecap="round" />)}
      {model.openings.map((o, i) => {
        const wall = model.walls.find(w => w.id === o.wallId)!
        return <line key={i} {...segment(wall, o.from, o.to)} stroke={o.kind === 'door' ? '#e9a023' : '#22b8ce'} strokeWidth={scale / 40} />
      })}
      {shapes.map(p => {
        const r = p.rect
        const idx = input.items.findIndex(i => i.id === p.id)
        const fixed = locks.has(p.id) || input.items[idx].locked
        const rug = p.role === 'rug'
        const color = fixed ? '#64748b' : rug ? '#0f9387' : '#365fd7'
        const font = Math.min(r.w * 0.57, r.d * 0.57, scale / 22)
        return (
          <g key={p.id}>
            <g transform={drawing(r)}>
              <rect x={-r.w / 2} y={-r.d / 2} width={r.w} height={r.d} rx={Math.min(0.07, r.d / 5)}
                stroke={color} strokeWidth={0.024} fill={rug ? '#ccf3ea' : color} strokeDasharray={rug ? '0.08 0.05' : undefined} />
              {!rug && <path d={['M', -r.w * 0.32, r.d * 0.36, 'h', r.w * 0.64].join(' ')} stroke="white" opacity=".6" strokeWidth={0.024} />}
            </g>
            {!small && <text x={r.x} y={r.z} dominantBaseline="central" textAnchor="middle" fontWeight="bold" fontSize={font} fill={rug ? '#11665d' : 'white'}>{idx + 1}</text>}
          </g>
        )
      })}
    </svg>
  )
}

export function SpacePlanner({ back, close, apply }: { back(): void; close(): void; apply(layout: Layout): void }) {
  const { t } = useTranslation()
  const read = () => plannerSession(useRoomStore.getState())
  const [session, setSession] = useState(read)
  const [locks, setLocks] = useState(session.pinned)
  const [result, setResult] = useState<PlannerResult>()
  const [errorKey, setErrorKey] = useState<'planner.failed' | 'planner.stale'>()
  const [index, setIndex] = useState(0)
  const { input, model } = session
  const { items } = input
  const choices = result?.choices ?? []
  const choice = choices[index]
  function reset() { setIndex(0); setResult(undefined); setErrorKey(undefined) }
  function recalculate() {
    const fresh = read()
    reset()
    setSession(fresh)
    setLocks(fresh.pinned)
  }
  function toggle(id: string) {
    const next = new Set(locks)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    reset()
    setLocks(next)
  }
  useEffect(() => {
    let worker: Worker | undefined
    let active = true
    const task = { ...input, items: input.items.map(i => ({ ...i, locked: i.locked || locks.has(i.id) })) }
    // Keep the 3D canvas responsive. A new lock or closing the sheet cancels the previous search.
    function fallback() {
      worker?.terminate()
      import('@/lib/spacePlanner').then(({ planSpace }) => {
        if (active) setResult(planSpace(task))
      }).catch(() => { if (active) setErrorKey('planner.failed') })
    }
    try {
      worker = new Worker(new URL('../../lib/spacePlanner.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = e => { if (active) setResult(e.data); worker?.terminate() }
      worker.onerror = fallback
      worker.postMessage(task)
    } catch { fallback() }
    return () => { active = false; worker?.terminate() }
  }, [input, locks])
  function confirm() {
    if (!session.current()) { setErrorKey('planner.stale'); return }
    apply(session.project(choice, locks))
  }
  const { minX, minZ, maxX, maxZ } = model.box
  const dimension = (n: number) => Number(n.toFixed(2))
  return (
    <section className="mx-auto flex h-full w-full max-w-2xl flex-col text-slate-900" data-testid="planner">
      <header className="mb-1 flex shrink-0 items-center justify-between">
        <button type="button" aria-label={t('ai.builder_title')} className="grid size-11 shrink-0 place-items-center" onClick={back}><ArrowLeft size={20} /></button>
        <h2 className="text-base font-bold leading-tight">{t('planner.title')}</h2>
        <button type="button" aria-label={t('common.yopish')} className="grid size-11 shrink-0 place-items-center" onClick={close}><X size={20} /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pb-4">
        {errorKey ? <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm">
          {t(errorKey)}
          <button type="button" className="mt-2 block min-h-11 font-bold text-blue-700" onClick={recalculate}>{t('planner.retry')}</button>
        </div> : !result ? <p role="status" className="py-12 text-center text-sm text-slate-600">{t('planner.busy')}</p>
        : result.issue ? <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6" role="status">
          {t(('planner.' + result.issue) as 'planner.fit', { item: result.item, cm: result.cm })}
          {result.issue === 'fit' && !!result.cm && ' ' + t('planner.short', { cm: result.cm })}
          <button type="button" onClick={back} className="mt-2 flex min-h-11 items-center gap-2 font-bold text-blue-700"><ArrowLeft size={16} />{t('ai.builder_title')}</button>
        </div> : choice && <>
          <div className="flex gap-2" data-testid="planner-options">
            {choices.map((c, i) => (
              <button key={i} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}
                className="min-h-11 min-w-0 flex-1 rounded-2xl border border-slate-200 p-1.5 text-xs font-semibold text-slate-600 aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-800 aria-pressed:ring-1 aria-pressed:ring-blue-600">
                <FloorPlan session={session} choice={c} locks={locks} small />
                <span className="mt-1 flex items-center justify-center gap-1">{i === index && <Check size={14} />}{t('planner.variant', { n: i + 1 })}</span>
              </button>
            ))}
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="flex min-h-6 flex-wrap items-center justify-between gap-1 text-xs font-semibold text-slate-600" aria-live="polite">
              <span>{dimension(maxX - minX)} × {dimension(maxZ - minZ)} m</span>
              {index === 0 && <span className="rounded-md bg-emerald-100 px-2 py-1 text-emerald-900">{t('planner.best')}</span>}
              {model.openings.some(o => o.kind === 'door') && <span>{t('planner.route', { cm: Math.round(choice.width * 100) })}</span>}
            </div>
            <FloorPlan session={session} choice={choice} locks={locks} />
            <div className="flex flex-wrap justify-center gap-3 text-[11px] font-semibold text-slate-600">
              {model.openings.some(o => o.kind === 'door') && <span><b className="text-amber-500">━</b> {t('planner.door')}</span>}
              {model.openings.some(o => o.kind === 'window') && <span><b className="text-cyan-500">━</b> {t('planner.window')}</span>}
              {(locks.size > 0 || items.some(i => i.locked)) && <span>■ {t('planner.fixed')}</span>}
            </div>
          </div>
          {choices.length < 3 && <p className="text-xs text-slate-600">{t('planner.less', { n: choices.length })}</p>}
        </>}
        {!!items.length && <>
          <div>
            <h3 className="text-sm font-bold">{t('planner.objects', { n: items.length })}</h3>
            <p className="text-xs leading-5 text-slate-600">{t('planner.pinHint')}</p>
            {session.pinned.size > 0 && <p className="text-xs leading-5 text-amber-800">{t('planner.machineHint')}</p>}
          </div>
          <ol className="divide-y divide-slate-100">
            {items.map(({ name, rect, h, id, locked, estimated }, i) => {
              const pinned = locked || locks.has(id)
              return <li key={id} className="flex items-center gap-3 py-1">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-bold">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold">{name}</p>
                  <p className="text-xs text-slate-600">{[rect.w, rect.d, h].map(n => Math.round(n * 100)).join(' × ')} {estimated && ' · ' + t('planner.estimated')}</p>
                </div>
                <button type="button" onClick={() => toggle(id)} disabled={locked} aria-pressed={pinned}
                  aria-label={name + ' · ' + t(locked ? 'planner.fixed' : pinned ? 'planner.unlock' : 'planner.lock')}
                  className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-50 text-slate-500 aria-pressed:bg-blue-50 aria-pressed:text-blue-700 disabled:text-slate-500">
                  {pinned ? <LockKeyhole size={17} /> : <LockKeyholeOpen size={17} />}
                </button>
              </li>
            })}
          </ol>
        </>}
      </div>
      {choice && !errorKey && <footer className="shrink-0 border-t border-slate-100 bg-white px-1 py-3">
        <button type="button" data-testid="planner-apply" onClick={confirm}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#3158d5] px-2 py-3 text-sm font-semibold text-white">
          <Box size={18} />{t('planner.apply')}
        </button>
      </footer>}
    </section>
  )
}
