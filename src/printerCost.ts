import {features} from './features'
import {haSendWsMessage} from './home'

export interface PrinterMaterialBreakdown {
  slot: string
  material: string
  grams: number
  price_per_kg: number
  cost: number
}

export interface PrinterJobRecord {
  finished_at: string
  printer_entity_id: string
  printer_name: string
  task_name: string
  duration_sec: number
  weight_g: number | null
  filament_cost: number | null
  materials: PrinterMaterialBreakdown[]
  energy_kwh: number | null
  energy_cost: number | null
  energy_source: 'meter' | 'power' | 'none'
  electricity_price: number
  total_cost: number | null
}

export interface PrinterCostConfig {
  plug_device_id: string
  electricity_price: number | null
  filament_prices: Record<string, number>
}

export interface PrinterCostSnapshot {
  config: PrinterCostConfig
  resolved_electricity_price: number
  electricity_source: 'custom' | 'meter' | 'default'
  plug_sensors: {
    has_energy: boolean
    energy_is_daily: boolean
    has_power: boolean
  }
  active: Record<string, PrinterJobRecord>
  jobs: PrinterJobRecord[]
}

export const FILAMENT_PRICE_FIELDS: readonly {key: string; label: string; placeholder: string}[] = [
  {key: 'PLA', label: 'PLA', placeholder: '65'},
  {key: 'PETG', label: 'PETG', placeholder: '70'},
  {key: 'ABS', label: 'ABS', placeholder: '80'},
  {key: 'ASA', label: 'ASA', placeholder: '100'},
  {key: 'TPU', label: 'TPU', placeholder: '120'},
  {key: 'default', label: '其他默认', placeholder: '70'}
]

export async function fetchPrinterCost(): Promise<PrinterCostSnapshot | null> {
  if (!features.bambu || !features.electricity) return null
  return haSendWsMessage<PrinterCostSnapshot>({type: 'qiguang_energy/printer_cost'})
}

export async function savePrinterCostConfig(
  patch: Partial<PrinterCostConfig>
): Promise<PrinterCostSnapshot | null> {
  if (!features.bambu || !features.electricity) return null
  return haSendWsMessage<PrinterCostSnapshot>({type: 'qiguang_energy/printer_cost', config: patch})
}

export async function syncPrinterPlugDeviceId(plugDeviceId: string): Promise<void> {
  if (!features.bambu || !features.electricity) return
  try {
    await savePrinterCostConfig({plug_device_id: plugDeviceId})
  } catch {
    // 中枢尚未更新到 1.3.0 或非管理员时静默跳过，不影响插座关联本身
  }
}

export function fmtGrams(g: number): string {
  const rounded = Math.round(g * 10) / 10
  return Number.isInteger(rounded) ? `${rounded}g` : `${rounded.toFixed(1)}g`
}

export function fmtKwh(kwh: number): string {
  return kwh >= 0.01 || kwh === 0 ? `${kwh.toFixed(2)}度` : `${kwh.toFixed(3)}度`
}

export function fmtYuan(amount: number): string {
  return `¥${amount.toFixed(2)}`
}

export function fmtJobDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 60) return ''
  const mins = Math.round(seconds / 60)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h && m) return `${h}小时${m}分`
  if (h) return `${h}小时`
  return `${m}分钟`
}

export function formatJobCostBrief(job: PrinterJobRecord | null | undefined): string {
  if (!job) return ''
  const bits: string[] = []
  if (job.weight_g !== null && job.weight_g > 0) {
    bits.push(
      job.filament_cost !== null
        ? `耗材 ${fmtGrams(job.weight_g)} (${fmtYuan(job.filament_cost)})`
        : `耗材 ${fmtGrams(job.weight_g)}`
    )
  }
  if (job.energy_kwh !== null) {
    bits.push(
      job.energy_cost !== null
        ? `耗电 ${fmtKwh(job.energy_kwh)} (${fmtYuan(job.energy_cost)})`
        : `耗电 ${fmtKwh(job.energy_kwh)}`
    )
  }
  if (!bits.length) return ''
  if (job.weight_g !== null && job.weight_g > 0 && job.energy_kwh !== null && job.total_cost !== null) {
    bits.push(`共 ${fmtYuan(job.total_cost)}`)
  }
  return bits.join(' · ')
}
