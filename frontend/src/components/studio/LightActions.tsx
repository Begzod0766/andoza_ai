import { useTranslation } from 'react-i18next'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useRoomStore, type PlacedLight } from '@/store/roomStore'

export function LightActions({ lights, remove }: { lights: PlacedLight[]; remove: () => void }) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const allOff = lights.every(l => l.off)
  const count = lights.length
  const label = t('studio.light.clear_all', { n: count })
  const onRemove = async () => {
    const roomId = useRoomStore.getState().roomId
    if (await confirm({ title: t('studio.light.clear_ask', { n: count }), confirmLabel: label, destructive: true })) {
      const s = useRoomStore.getState()
      if (s.roomId === roomId && s.lights === lights) remove()
    }
  }
  return <div className="flex flex-wrap items-center justify-end gap-x-3 text-xs font-semibold">
    <button type="button" className="min-h-11 text-blue-700" onClick={() => useRoomStore.getState().setLightsOff(!allOff)}>
      {t(allOff ? 'studio.light.power_on' : 'studio.light.power_off')}
    </button>
    <button type="button" className="min-h-11 text-red-600" onClick={onRemove}>{label}</button>
  </div>
}
