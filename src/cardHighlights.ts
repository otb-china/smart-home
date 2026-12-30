import {extractCountdownCap, type CapDeviceCard} from './capabilities'
import {formatDurationMinutes, isValidEntity, shortEntityLabel} from './entityQuirks'

const NOOP_ACTIONS = {
  online: true,
  locked: true,
  toggleEntity: async () => {},
  setNumber: async () => {}
}

/**
 * 读取设备当前生效中的硬件倒计时摘要（如「倒计时 28分钟」），用于首页与房间卡片。
 */
export function resolveCountdownHighlight(card: CapDeviceCard, online: boolean): string {
  if (!online) return ''
  const cap = extractCountdownCap(card, NOOP_ACTIONS, new Set())
  if (!cap || !cap.active) return ''
  const mins = cap.remainingMinutes > 0 ? cap.remainingMinutes : cap.configuredMinutes
  return mins > 0 ? `倒计时 ${formatDurationMinutes(mins)}` : '倒计时已开'
}

/**
 * 为尚未归入专属品类的全新接入设备生成首页卡片摘要（最多 2 项），避免出现空白无信息卡片。
 */
export function resolveFallbackHighlights(card: CapDeviceCard): string[] {
  const out: string[] = []
  const valid = card.items.filter(i => !i.id.startsWith('event.') && isValidEntity(i))
  if (!valid.length) return out

  const countdown = resolveCountdownHighlight(card, true)
  if (countdown) out.push(countdown)

  const stateItem = valid.find(i =>
    i.id.startsWith('sensor.') && /(工作状态|运行状态|状态$)/.test(shortEntityLabel(i.name, card.name, card.room))
  )
  if (stateItem && out.length < 2) out.push(stateItem.display)

  const metric = valid.find(i =>
    i.id.startsWith('sensor.') &&
    ['temperature', 'humidity', 'power', 'pm25', 'illuminance', 'battery'].includes(i.deviceClass)
  )
  if (metric && out.length < 2) {
    const label = metric.deviceClass === 'battery' ? `电量 ${metric.display}` : metric.display
    if (!out.includes(label)) out.push(label)
  }

  if (!out.length) {
    const primarySwitch = valid.find(i => (i.id.startsWith('switch.') || i.id.startsWith('light.')) && i.toggle)
    if (primarySwitch) out.push(primarySwitch.value === 'on' ? '已开启' : '已关闭')
  }

  return out.slice(0, 2)
}
