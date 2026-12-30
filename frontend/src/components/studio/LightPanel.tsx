import { isOfferedFurniture } from "@/lib/catalogOffer";
/**
 * Chiroqlar panel — pick a fixture, drop it in, tune it.
 *
 * Two halves, in the order the job is actually done: a palette of fixture
 * types on top, and the settings for whichever light is selected underneath.
 * Adding a fixture selects it immediately, so a fresh light always opens with
 * its own settings showing rather than making the user hunt for them.
 *
 * Every setting is an override that starts *absent*: a light the user never
 * touched keeps following the catalog default, and "Tiklash" removes the
 * override rather than writing the current value back.
 *
 * Under the palette, the shop catalog's own lamps (`category = 'lampa'`): a
 * chandelier hung from the middle of the ceiling, a bra on the first wall with
 * room — the same add as the corner menu's and the Mebel panel's (placeAt
 * addFromCorner). They are models, priced on the estimate's «Jihoz» line.
 */
import * as React from 'react'
import { formatDecimal } from '@/lib/utils'
import { useTranslation } from 'react-i18next'
import { nanoid } from 'nanoid'
import { useRoomStore } from '@/store/roomStore'
import type { PlacedLight } from '@/store/roomStore'
import { LightSymbol } from '@/lib/catalogIcons'
import { ShopPickList } from '@/components/studio/design-panel/ShopPickList'
import { LightActions } from './LightActions'
import { showToast } from '@/components/ui/Toast'
import { placementGeometry } from '@/features/studio/nextFurnitureSpot'
import { wallLightSpot } from '@/lib/wallLightSpot'
import { nextLightPositionMm } from '@/lib/placement'
import { addFromCorner, catalogPick } from '@/features/studio/placeAt'
import { catalogLamps } from '@/lib/furnitureRoomFit'
import { PLACEMENT_LABELS } from '@/lib/furnitureCatalog'
import {
  LIGHT_TYPES,
  LIGHT_LIMITS,
  hangingDropM,
  lightType,
  kelvinToHex,
  type LightType,
  type LightTypeId,
} from '@/lib/lightCatalog'

/** Kelvin presets, named the way lamp boxes name them. */
const WHITE_PRESETS = [
  { k: 2700, labelKey: 'studio.light.warm' },
  { k: 3000, labelKey: 'studio.light.soft' },
  { k: 4000, labelKey: 'studio.light.neutral' },
  { k: 5000, labelKey: 'studio.light.daylight' },
  { k: 6500, labelKey: 'studio.light.cool' },
] as const

export function LightPanel({ selectedId, onSelect, armedType, onArm, planMode }: {
  /** Light currently selected in the 3D viewport, if any. */
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  /** Fixture armed for placement in the 2D plan. */
  armedType?: LightTypeId | null
  onArm?: (id: LightTypeId | null) => void
  /** True when a 2D plan is on screen to click into. Without one there is
   *  nowhere to aim, so the palette drops the fixture at room centre instead. */
  planMode?: boolean
}) {
  const { t } = useTranslation()
  const lights = useRoomStore((s) => s.lights)
  const geometry = useRoomStore((s) => s.geometry)
  const ceilingHeight = useRoomStore((s) => s.ceilingHeight)
  const addLight = useRoomStore((s) => s.addLight)
  const updateLight = useRoomStore((s) => s.updateLight)
  const removeLight = useRoomStore((s) => s.removeLight)
  const clearLights = useRoomStore((s) => s.clearLights)
  const catalogFurniture = useRoomStore((s) => s.catalogFurniture)
  const shopLamps = React.useMemo(
    () => { const offered = catalogFurniture.filter(isOfferedFurniture); return [...catalogLamps(offered, 'shift'), ...catalogLamps(offered, 'devor'), ...catalogLamps(offered, 'pol')] },
    [catalogFurniture],
  )

  // Fall back to internal selection when the page doesn't drive it
  const [specs, setSpecs] = React.useState(false)
  const [ownSelection, setOwnSelection] = React.useState<string | null>(null)
  const activeId = selectedId !== undefined ? selectedId : ownSelection
  const select = React.useCallback((id: string | null) => {
    setOwnSelection(id)
    onSelect?.(id)
  }, [onSelect])

  const selected = lights.find((l) => l.id === activeId) ?? null

  /**
   * With the plan on screen, picking a type arms it and the user clicks the
   * exact spot — placing it blind at room centre would just mean dragging it
   * off centre every time. Clicking the armed type again disarms it.
   */
  function pick(type: LightType) {
    if (planMode) {
      onArm?.(armedType === type.id ? null : type.id)
      return
    }
    place(type)
  }

  function place(type: LightType) {
    // Drop it in the middle of the room; dragging in the 3D view moves it.
    // Clear of the lights already there, so a new one never hangs on top of another.
    const light: PlacedLight = {
      id: nanoid(),
      type: type.id,
      ...nextLightPositionMm(geometry, lights),
      ...(type.mount === 'wall' ? { wallId: 'A' as const } : {}),
    }
    const safe = safeLight(light)
    if (safe) { addLight(safe); select(safe.id) }
  }

  function safeLight(light: PlacedLight, wallId?: string) {
    const type = lightType(light.type)
    if (type.mount !== 'wall') return light
    const spot = wallLightSpot(placementGeometry(useRoomStore.getState()), lights, light, type, ceilingHeight, wallId)
    if (!spot) showToast({ variant: 'warning', title: t('studio.furn.no_wall_title', { name: t(type.nameKey) }) })
    return spot
  }

  return (
    <div className="space-y-3">
      {/* ── Fixture palette ─────────────────────────────────────────── */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
          <h3 className="text-sm font-semibold text-ink">{t('studio.light.add')}</h3>
          <button type="button" aria-pressed={specs} onClick={() => setSpecs(v => !v)}
            className="min-h-11 rounded-xl px-2 text-xs font-semibold text-accent aria-pressed:bg-brand/10">
            {t('studioControls.specs')}
          </button>
        </div>
        {planMode && (
          <p className="text-[10px] text-gray-500 leading-snug mb-2">
            {armedType
              ? t('studio.light.armed_hint')
              : t('studio.light.pick_hint')}
          </p>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {LIGHT_TYPES.map((ft) => (
            <button
              key={ft.id}
              onClick={() => pick(ft)}
              title={ft.hintKey ? t(ft.hintKey) : undefined}
              className={`flex flex-col items-start text-left p-2 rounded-xl border-2 transition-colors ${
                armedType === ft.id
                  ? 'border-brand bg-brand/10 ring-2 ring-brand/25'
                  : 'border-gray-200 bg-white hover:border-brand/50 hover:bg-brand/[0.03]'
              }`}
            >
              <LightSymbol type={ft.id} size={22} className="text-gray-700" />
              <span className="mt-1 text-sm font-semibold text-ink leading-tight">
                {ft.id === 'ies' && !specs ? t('studioControls.narrow') : t(ft.nameKey)}
              </span>
              <span className="mt-1 text-xs text-ink-muted leading-snug">
                {specs ? t('studio.light.lm_k', { lm: ft.lumens, k: ft.colorK })
                  : ft.id === 'ies' ? t('studioControls.focus') : (
                    <>
                      {t(ft.colorK <= 3000 ? 'studioControls.warm' : ft.colorK < 5000 ? 'studioControls.neutral' : 'studioControls.cool')}
                      {' · '}
                      {t(ft.lumens < 650 ? 'studioControls.soft' : ft.lumens < 1500 ? 'studioControls.medium' : 'studioControls.bright')}
                    </>
                  )}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* ── The shop's lamps (catalog models) ─────────────────────────── */}
      {shopLamps.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">
            {t('studio.light.shop_lamps')}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {shopLamps.map((f) => (
              <button
                key={f.id}
                onClick={() => addFromCorner(catalogPick(f), null)}
                className="flex flex-col items-start text-left p-2 rounded-xl border-2 border-gray-200 bg-white hover:border-brand/50 hover:bg-brand/[0.03] transition-colors"
              >
                {f.thumbnail_url
                  ? <img src={f.thumbnail_url} alt="" loading="lazy" draggable={false} className="w-full aspect-square object-contain rounded-lg bg-gray-50" />
                  : null}
                <span className="mt-1 text-[11px] font-semibold text-gray-800 leading-tight">{f.name_uz}</span>
                <span className="text-[9px] text-gray-500 leading-tight">
                  {t(PLACEMENT_LABELS[f.placement ?? 'pol'])}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Placed lights ───────────────────────────────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">
            {t('studio.light.in_room', { n: lights.length })}
          </p>
          {lights.length > 0 && (
            <LightActions lights={lights} remove={() => { clearLights(); select(null) }} />
          )}
        </div>

        {lights.length === 0 ? (
          <p className="text-[11px] text-gray-500 leading-snug">
            {planMode
              ? t('studio.light.empty_plan')
              : t('studio.light.empty_3d')}
          </p>
        ) : (
          <div className="space-y-1">
            {lights.map((l, i) => {
              const ft = lightType(l.type)
              const isActive = l.id === activeId
              return (
                <button
                  key={l.id}
                  onClick={() => select(isActive ? null : l.id)}
                  aria-pressed={isActive}
                  className={`w-full min-h-11 flex items-center gap-2 px-2 py-1.5 rounded-lg border transition-colors ${
                    isActive
                      ? 'border-brand bg-brand/5'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <LightSymbol type={ft.id} size={15} className="shrink-0 text-gray-600" />
                  <span className="flex-1 text-left text-sm font-medium text-gray-800 truncate">
                    {t(ft.nameKey)} {i + 1}
                  </span>
                  <span
                    className="w-3 h-3 rounded-full border border-black/10 shrink-0"
                    style={{
                      background: kelvinToHex(l.colorK ?? ft.colorK),
                      opacity: l.off ? 0.25 : 1,
                    }}
                  />
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* ── Settings for the selected fixture ───────────────────────── */}
      {selected && (
        <LightSettings
          light={selected}
          ceilingHeight={ceilingHeight}
          onPatch={patch => {
            if ('wallId' in patch || 'wallHM' in patch) {
              const safe = safeLight({ ...selected, ...patch }, patch.wallId ?? selected.wallId)
              if (safe) updateLight(selected.id, safe)
            } else updateLight(selected.id, patch)
          }}
          onDelete={() => { removeLight(selected.id); select(null) }}
        />
      )}
    </div>
  )
}

function LightSettings({ light, ceilingHeight, onPatch, onDelete }: {
  light: PlacedLight
  ceilingHeight: number
  onPatch: (patch: Partial<Omit<PlacedLight, 'id'>>) => void
  onDelete: () => void
}) {
  const { t: tr } = useTranslation()
  const t = lightType(light.type)
  const brightness = light.brightnessPct ?? 100
  const colorK = light.colorK ?? t.colorK
  const beamDeg = light.beamDeg ?? t.beamDeg

  return (
    <div className="rounded-xl border-2 border-brand/30 bg-brand/[0.03] p-2.5 space-y-3">
      <div className="flex items-center gap-2">
        <LightSymbol type={t.id} size={18} className="shrink-0 text-gray-700" />
        <span className="flex-1 text-[12px] font-bold text-gray-900">{tr(t.nameKey)}</span>
        <button
          onClick={() => onPatch({ off: !light.off })}
          className={`min-h-11 min-w-11 px-2 py-1 rounded-lg text-xs font-bold transition-colors ${
            light.off
              ? 'bg-gray-200 text-gray-500'
              : 'bg-amber-100 text-amber-700'
          }`}
        >
          {light.off ? tr('studio.light.off') : tr('studio.light.on')}
        </button>
      </div>

      {t.hintKey && <p className="text-[10px] text-gray-500 leading-snug">{tr(t.hintKey)}</p>}

      <Slider
        label={tr('studio.light.brightness')}
        value={brightness}
        display={`${brightness}%`}
        {...LIGHT_LIMITS.brightnessPct}
        onChange={(v) => onPatch({ brightnessPct: v })}
        onReset={light.brightnessPct === undefined ? undefined : () => onPatch({ brightnessPct: undefined })}
      />

      {/* Colour temperature — presets first, slider for anything between */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] font-semibold text-gray-500">{tr('studio.light.color_temp')}</span>
          <span className="text-[10px] font-mono text-gray-500">{colorK}K</span>
        </div>
        <div className="flex gap-1 mb-1.5">
          {WHITE_PRESETS.map((p) => (
            <button
              key={p.k}
              onClick={() => onPatch({ colorK: p.k })}
              title={`${tr(p.labelKey)} · ${p.k}K`}
              aria-pressed={colorK === p.k}
              className={`flex-1 min-h-11 rounded-md border-2 transition-all ${
                colorK === p.k ? 'border-brand scale-105' : 'border-black/10 hover:border-black/25'
              }`}
              style={{ background: kelvinToHex(p.k) }}
            />
          ))}
        </div>
        <input
          type="range"
          aria-label={tr('studio.light.color_temp')}
          className="w-full accent-brand"
          value={colorK}
          min={LIGHT_LIMITS.colorK.min}
          max={LIGHT_LIMITS.colorK.max}
          step={LIGHT_LIMITS.colorK.step}
          onChange={(e) => onPatch({ colorK: Number(e.target.value) })}
        />
      </div>

      {beamDeg !== undefined && (
        <Slider
          label={tr('studio.light.beam')}
          value={beamDeg}
          display={`${beamDeg}°`}
          {...LIGHT_LIMITS.beamDeg}
          onChange={(v) => onPatch({ beamDeg: v })}
          onReset={light.beamDeg === undefined ? undefined : () => onPatch({ beamDeg: undefined })}
        />
      )}

      {/* Where it hangs / how high it sits — only for fixtures it applies to */}
      {(t.mount === 'ceiling' || t.mount === 'track') && (
        <Slider
          label={tr('studio.light.drop')}
          value={hangingDropM(light, t, ceilingHeight / 1000)}
          display={`${formatDecimal(hangingDropM(light, t, ceilingHeight / 1000), 2)} m`}
          min={LIGHT_LIMITS.dropM.min}
          // ceilingHeight is millimetres; the cord can be let down to 0.4 m above the floor.
          max={Math.min(LIGHT_LIMITS.dropM.max, Math.max(0.1, ceilingHeight / 1000 - 0.4))}
          step={LIGHT_LIMITS.dropM.step}
          onChange={(v) => onPatch({ dropM: v })}
          onReset={light.dropM === undefined ? undefined : () => onPatch({ dropM: undefined })}
        />
      )}

      {t.mount === 'wall' && (
        <Slider
          label={tr('studio.light.wall_h')}
          value={light.wallHM ?? t.wallHM ?? 1.8}
          display={`${formatDecimal(light.wallHM ?? t.wallHM ?? 1.8, 2)} m`}
          min={LIGHT_LIMITS.wallHM.min}
          max={Math.min(LIGHT_LIMITS.wallHM.max, Math.max(0.4, ceilingHeight - 0.2))}
          step={LIGHT_LIMITS.wallHM.step}
          onChange={(v) => onPatch({ wallHM: v })}
          onReset={light.wallHM === undefined ? undefined : () => onPatch({ wallHM: undefined })}
        />
      )}

      {t.mount === 'wall' && (
        <div>
          <span className="text-[10px] font-semibold text-gray-500 block mb-1">{tr('studio.shared.devor')}</span>
          <div className="flex gap-1">
            {(['A', 'B', 'C', 'D'] as const).map((w) => (
              <button
                key={w}
                onClick={() => onPatch({ wallId: w })}
                aria-pressed={(light.wallId ?? 'A') === w}
                className={`flex-1 min-h-11 py-1 rounded-md text-xs font-bold border-2 transition-colors ${
                  (light.wallId ?? 'A') === w
                    ? 'border-brand bg-white text-brand'
                    : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
      )}

      {t.aimable && (
        <Slider
          label={tr('studio.light.rotation')}
          value={Math.round(((light.rotation ?? 0) * 180) / Math.PI)}
          display={`${Math.round(((light.rotation ?? 0) * 180) / Math.PI)}°`}
          min={-180}
          max={180}
          step={5}
          onChange={(v) => onPatch({ rotation: (v * Math.PI) / 180 })}
          onReset={light.rotation === undefined ? undefined : () => onPatch({ rotation: undefined })}
        />
      )}

      {t.aimable && t.beamDeg !== undefined && (
        <Slider
          label={tr('studio.light.tilt')}
          value={Math.round(((light.tiltRad ?? 0) * 180) / Math.PI)}
          display={`${Math.round(((light.tiltRad ?? 0) * 180) / Math.PI)}°`}
          min={0}
          max={75}
          step={5}
          onChange={(v) => onPatch({ tiltRad: (v * Math.PI) / 180 })}
          onReset={light.tiltRad === undefined ? undefined : () => onPatch({ tiltRad: undefined })}
        />
      )}

      {/* A shop's fixture of this type (2026-12-14): the estimate prices lights by type, so the
          pick holds for every light of this type in the room. */}
      <ShopPickList smetaKey={`light:${t.id}`} title={tr('studio.light.shop_pick', { name: tr(t.nameKey) })} />

      <button
        onClick={onDelete}
        className="w-full min-h-11 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-600 text-[11px] font-semibold hover:bg-red-100 transition-colors"
      >
        {tr('studio.light.delete')}
      </button>
    </div>
  )
}

function Slider({ label, value, display, min, max, step, onChange, onReset }: {
  label: string
  value: number
  display: string
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  /** Present only when the value is an override that can be dropped. */
  onReset?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] font-semibold text-gray-500">{label}</span>
        <span className="flex items-center gap-1.5">
          {onReset && (
            <button
              onClick={onReset}
              title={t('studio.light.reset_title')}
              className="min-h-11 min-w-11 text-xs font-semibold text-accent hover:text-brand"
            >
              {t('studio.light.reset')}
            </button>
          )}
          <span className="text-[10px] font-mono text-gray-500">{display}</span>
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        className="w-full accent-brand"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  )
}
