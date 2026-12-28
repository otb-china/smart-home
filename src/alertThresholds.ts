import {computed} from 'vue'
import {useCardLayout} from './cardLayout'

export type AlertThresholds = {
  lithium: number
  dry: number
  supply: number
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  lithium: 20,
  dry: 5,
  supply: 15
}

export const LITHIUM_PRESETS = [10, 15, 20, 30] as const
export const DRY_PRESETS = [3, 5, 10, 15] as const
export const SUPPLY_PRESETS = [5, 10, 15, 20] as const

export function validAlertThresholds(v: unknown): v is AlertThresholds {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const t = v as Record<string, unknown>
  const pct = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 50
  return pct(t.lithium) && pct(t.dry) && pct(t.supply)
}

const {layout, patch} = useCardLayout()

export const alertThresholds = computed<AlertThresholds>(() => {
  const saved = layout.value.alerts
  return validAlertThresholds(saved) ? saved : DEFAULT_ALERT_THRESHOLDS
})

export function saveAlertThresholds(next: AlertThresholds) {
  if (!validAlertThresholds(next)) return
  patch(draft => {
    draft.alerts = {lithium: next.lithium, dry: next.dry, supply: next.supply}
  })
}
