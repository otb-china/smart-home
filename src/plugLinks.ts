import {extractPrinterInfo, type CapDeviceCard, type CapEntityItem} from './capabilities'
import {isValidEntity, shortEntityLabel} from './entityQuirks'

export interface PlugLinkTargetLike extends CapDeviceCard {
  isLamp?: boolean
  isLock?: boolean
  isGateway?: boolean
  isGasGuard?: boolean
  isPrinter?: boolean
  isBathHeater?: boolean
  isWirelessSwitch?: boolean
  presence?: string
  rockers?: readonly unknown[]
}

export interface LinkedPlugReadout {
  plugId: string
  plugName: string
  on: boolean
  off: boolean
  canToggle: boolean
  powerWatts: number | null
  powerText: string
}

export function isEligiblePlugTarget(card: PlugLinkTargetLike): boolean {
  if (card.isPlug) return false
  if (card.isLamp && !card.isBathHeater) return false
  if ((card.rockers?.length ?? 0) > 0 || card.isWirelessSwitch) return false
  if (card.presence || card.isLock || card.isGateway || card.isGasGuard) return false
  return true
}

export function normalizePlugLinks(
  raw: Record<string, string> | undefined,
  list: readonly PlugLinkTargetLike[]
): Record<string, string> {
  if (!raw) return {}
  const plugIds = new Set(list.filter(c => c.isPlug).map(c => c.id))
  const targetIds = new Set(list.filter(isEligiblePlugTarget).map(c => c.id))
  const out: Record<string, string> = {}
  const usedTargets = new Set<string>()
  for (const [plugId, targetId] of Object.entries(raw)) {
    if (!plugId || !targetId || plugId === targetId) continue
    if (!plugIds.has(plugId) || !targetIds.has(targetId)) continue
    if (usedTargets.has(targetId)) continue
    usedTargets.add(targetId)
    out[plugId] = targetId
  }
  return out
}

function formatWatts(n: number): string {
  if (!Number.isFinite(n) || n < 0) return ''
  if (n >= 10) return `${Math.round(n)}W`
  if (n >= 0.5) return `${Math.round(n * 10) / 10}W`
  return ''
}

export function extractPlugPowerReadout(
  plugCard: PlugLinkTargetLike,
  online: boolean
): LinkedPlugReadout {
  const outlets = plugCard.plugOutlets ?? []
  const multi = outlets.length > 1
  const on = online && (multi ? outlets.some(o => o.value === 'on') : plugCard.plug?.value === 'on')
  const off = online && (multi
    ? outlets.length > 0 && outlets.every(o => o.value === 'off')
    : plugCard.plug?.value === 'off')
  const canToggle = online && (multi
    ? outlets.some(o => o.toggle && o.value !== 'unavailable')
    : !!plugCard.plug?.toggle && plugCard.plug.value !== 'unavailable')

  let powerWatts: number | null = null
  if (online && on) {
    const isRealPower = (i: CapEntityItem) => {
      if (!i.id.startsWith('sensor.') || !isValidEntity(i)) return false
      const label = shortEntityLabel(i.name, plugCard.name, plugCard.room)
      if (/(保护|充满|断电|阈值|上限|持续|报警|告警|限制)/.test(label)) return false
      return i.deviceClass === 'power' || (i.unit.toLowerCase() === 'w' && /(电功率|功率)/.test(label))
    }
    const powerItem = plugCard.items.find(i => isRealPower(i) && /电功率|功耗参数/.test(i.name))
      ?? plugCard.items.find(isRealPower)
    if (powerItem) {
      const parsed = Number.parseFloat(powerItem.value)
      if (Number.isFinite(parsed) && parsed >= 0) powerWatts = parsed
    }
  }

  return {
    plugId: plugCard.id,
    plugName: plugCard.name,
    on,
    off,
    canToggle,
    powerWatts,
    powerText: powerWatts !== null ? formatWatts(powerWatts) : ''
  }
}

export interface PlugOffConfirmInfo {
  title: string
  message: string
}

/**
 * 针对挂接在智能插座上的高风险状态（如 3D 打印机打印中或喷嘴仍高温），返回断电前二次确认提示；
 * 其余安全状态返回 null，允许直接一键通断。
 */
export function plugOffConfirmReason(
  targetCard: PlugLinkTargetLike,
  online: boolean
): PlugOffConfirmInfo | null {
  if (!online || !targetCard.isPrinter) return null
  const info = extractPrinterInfo(targetCard, online)
  if (info.printing) {
    return {
      title: '确认关闭打印机电源？',
      message: `${targetCard.name}当前处于「${info.stateText}」状态，直接断电将中断打印任务。`
    }
  }
  const hotNozzles = info.nozzles.filter(n => n.hot)
  if (hotNozzles.length) {
    const temps = hotNozzles
      .map(n => Number.parseFloat(n.current))
      .filter(n => Number.isFinite(n))
    const maxTemp = temps.length ? Math.round(Math.max(...temps)) : null
    return {
      title: '喷嘴高温，确认断电？',
      message: maxTemp !== null
        ? `当前喷嘴温度仍为 ${maxTemp}°C（高于 50°C），此时断电会停转热端散热风扇，容易引发堵头。`
        : '当前喷嘴仍处于高温状态，直接断电会停转热端散热风扇，容易引发堵头。'
    }
  }
  return null
}

export interface PlugLinksApi {
  linkedPlugFor: (targetId: string) => PlugLinkTargetLike | undefined
  linkedPlugReadoutFor: (targetId: string) => LinkedPlugReadout | null
  linkedTargetFor: (plugId: string) => PlugLinkTargetLike | undefined
  targetCandidates: () => PlugLinkTargetLike[]
  boundPlugForTarget: (targetId: string) => string | undefined
  assignPlug: (plugId: string, targetId: string) => void
  toggleLinkedPlug: (targetId: string) => void
  openPlugDetail: (plugId: string, returnToId?: string) => void
}

export const PLUG_LINKS_KEY = 'qiguang:plugLinks'
