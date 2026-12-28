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
export const DRY_PRESETS = [1, 5, 10, 15] as const
export const SUPPLY_PRESETS = [0, 5, 10, 15] as const

export function validAlertThresholds(v: unknown): v is AlertThresholds {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const t = v as Record<string, unknown>
  const pct = (n: unknown, min = 1) => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= 50
  return pct(t.lithium) && pct(t.dry) && pct(t.supply, 0)
}

function snapPreset(val: number, presets: readonly number[]): number {
  if (presets.includes(val)) return val
  let best = presets[0]
  let dist = Math.abs(val - best)
  for (const p of presets) {
    const d = Math.abs(val - p)
    if (d < dist) {
      best = p
      dist = d
    }
  }
  return best
}

const {layout, patch} = useCardLayout()

export const alertThresholds = computed<AlertThresholds>(() => {
  const saved = layout.value.alerts
  if (!validAlertThresholds(saved)) return DEFAULT_ALERT_THRESHOLDS
  return {
    lithium: snapPreset(saved.lithium, LITHIUM_PRESETS),
    dry: snapPreset(saved.dry, DRY_PRESETS),
    supply: snapPreset(saved.supply, SUPPLY_PRESETS)
  }
})

export function saveAlertThresholds(next: AlertThresholds) {
  if (!validAlertThresholds(next)) return
  patch(draft => {
    draft.alerts = {lithium: next.lithium, dry: next.dry, supply: next.supply}
  })
}
