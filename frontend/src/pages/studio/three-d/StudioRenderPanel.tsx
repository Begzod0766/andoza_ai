import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useProgress } from '@react-three/drei'
import type { RootState } from '@react-three/fiber'
import { Check, Download, Image as ImageIcon, Layers, Monitor, Smartphone, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { PanelClose } from '@/components/studio/PanelControls'
import { useStudioDisplay } from '@/lib/studioDisplay'
import type { SurfaceTier } from '@/lib/studioSurfaces'

export type LiveView = () => Pick<RootState, 'scene' | 'camera' | 'gl' | 'invalidate'>
type Props = { read: RefObject<LiveView | null>; tier: SurfaceTier; ready: boolean; panorama: boolean }
const modes = [
  ['auto', Layers], ['mobile', Smartphone], ['standard', Monitor], ['ultra', Sparkles],
] as const
const presets = [
  { key: 'quick', samples: 4, edge: 512 },
  { key: 'balanced', samples: 16, edge: 960 },
  { key: 'fine', samples: 48, edge: 1536 },
] as const
const buttonStyle = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-3 py-3 text-sm font-bold text-white disabled:opacity-50'

export function StudioRenderPanel(props: Props) {
  const open = useStudioDisplay(s => s.open)
  useEffect(() => () => useStudioDisplay.getState().show(false), [])
  return open ? createPortal(<PhotoDialog {...props} />, document.body) : null
}

function PhotoDialog({ read, tier, ready: drawn, panorama }: Props) {
  const loading = useProgress(s => s.active)
  const ready = drawn && !loading
  const { t } = useTranslation()
  const { mode, choose, show } = useStudioDisplay()
  const [preset, setPreset] = useState(0)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [url, setUrl] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const job = useRef<AbortController | null>(null)
  const busy = progress !== null
  const reduced = mode !== 'auto' && mode !== tier
  const close = () => show(false)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => {
      job.current?.abort()
      el.close()
    }
  }, [])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  function cancel() {
    job.current?.abort()
    job.current = null
    setProgress(null)
  }
  async function render() {
    const view = read.current?.()
    if (!ready || job.current || !view || view.gl.getContext().isContextLost()) { setError(true); return }
    const controller = new AbortController()
    const { signal } = controller
    job.current = controller
    setProgress(0)
    setError(false)
    try {
      const { renderLocalStill } = await import('@/lib/localStill')
      if (signal.aborted) return
      const { edge, samples } = presets[preset]
      const canvas = view.gl.domElement
      const size = canvas.width > canvas.height ? { width: edge } : { height: edge }
      const blob = await renderLocalStill({ scene: view.scene, camera: view.camera, signal, samples, ...size,
        onProgress: v => { if (!signal.aborted) setProgress(Math.min(99, Math.floor(v * 100))) } })
      if (!signal.aborted) setUrl(URL.createObjectURL(blob))
    } catch (e) {
      if (!signal.aborted) {
        if (import.meta.env.DEV) console.warn('Local still', e)
        setError(true)
      }
    } finally {
      if (!signal.aborted) {
        job.current = null
        setProgress(null)
        view.invalidate()
      }
    }
  }
  return (
    <dialog ref={dialog} data-testid="quality-panel" aria-labelledby="studio-quality-title"
      onCancel={e => { e.preventDefault(); close() }}
      onKeyDown={e => e.stopPropagation()}
      onClick={e => { if (e.target === dialog.current && !busy) close() }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1.25rem)] max-w-md overflow-y-auto overscroll-contain rounded-3xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/45 backdrop:backdrop-blur-sm">
      <div>
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-4 py-2">
          <h2 id="studio-quality-title" className="text-base font-bold">{t('localPhoto.menu')}</h2>
          <PanelClose close={close} />
        </header>
        <div className="space-y-4 p-4">
          {!url && !busy && <section>
            <h3 className="mb-2 text-sm font-bold">{t('localPhoto.quality')}</h3>
            <div className="grid grid-cols-2 gap-2">
              {modes.map(([id, Icon]) => (
                <button key={id} type="button" data-testid={'quality-' + id} aria-pressed={mode === id}
                  onClick={() => { choose(id); setError(false) }}
                  className="flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 px-2 py-2 text-left text-sm font-semibold aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-800">
                  <Icon size={17} className="shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 break-words">{t(`localPhoto.${id}`)}</span>
                  {mode === id && <Check size={15} className="shrink-0" aria-hidden />}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-600" role="status">
              {reduced ? t('localPhoto.reduced') : t(`localPhoto.${mode}Hint`)}
            </p>
          </section>}
          <section className="space-y-3 rounded-2xl bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h3 className="text-sm font-bold">{t('localPhoto.title')}</h3>
              <span className="rounded-lg bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-900">{t('localPhoto.free')}</span>
            </div>
            {url ? <>
              <img src={url} alt={t('localPhoto.title')} data-testid="still-result" className="mx-auto max-h-[50dvh] rounded-lg object-contain" />
              <a className={buttonStyle} href={url} download="andoza-studio.png"><Download size={18} />{t('localPhoto.download')}</a>
              <button type="button" onClick={() => setUrl('')} className="min-h-11 w-full text-sm font-semibold text-blue-700">{t('localPhoto.again')}</button>
            </> : busy ? <>
              <div role="status" className="text-sm font-medium">{t('localPhoto.busy')} {progress}%</div>
              <progress className="h-2 w-full accent-blue-700" aria-label={t('localPhoto.busy')} value={progress ?? 0} max={100} />
              <button type="button" data-testid="still-cancel" onClick={cancel} className="min-h-11 w-full rounded-xl border border-slate-300 text-sm font-semibold">{t('localPhoto.stop')}</button>
            </> : panorama ? <p className="text-sm">{t('localPhoto.panorama')}</p> : <>
              <p className="text-xs leading-5 text-slate-600">{t('localPhoto.hint')}</p>
              <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
                {presets.map(({ key }, i) => (
                  <button key={key} type="button" data-testid={'samples-' + key} aria-pressed={i === preset} onClick={() => setPreset(i)}
                    className="min-h-11 min-w-0 flex-1 break-words rounded-lg px-1 text-xs font-semibold text-slate-700 aria-pressed:bg-blue-100 aria-pressed:text-blue-800">
                    {t(`localPhoto.${key}`)}
                  </button>
                ))}
              </div>
              {error && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-950">{t('localPhoto.failed')}</p>}
              <button type="button" disabled={!ready} data-testid="still-start" className={buttonStyle} onClick={render}>
                <ImageIcon size={18} aria-hidden />{ready ? t('localPhoto.start') : t('localPhoto.loading')}
              </button>
            </>}
          </section>
        </div>
      </div>
    </dialog>
  )
}
