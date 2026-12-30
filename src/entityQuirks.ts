/**
 * 全局设备安全护栏、实测无效实体降级表与共享实体文本工具。
 * 规范详见根目录 DEVICE_CAPABILITIES.md。
 */

/** 跨设备高危实体黑名单：命中后一律降级为只读，严禁暴露写控件或语音控制 */
export const UNSAFE_CONTROL_RE = /(童锁|儿童锁|物理(?:控制)?锁|安全锁|门锁|锁门|防撬|报警|告警|恢复出厂|出厂设置|重置|复位|校准|固件|升级|重启|解绑|清除数据|滤芯重置|耗材重置|child.?lock|physical.?controls?.?lock|factory|reset|alarm|firmware|reboot|calibrat)/i

/** 过滤厂商位打包原始整数寄存器（如 0..163840000 / 1..16711935） */
export const MAX_SAFE_NUMBER_STEPS = 5000

export interface EntityQuirk {
  readonly?: boolean
  hidden?: boolean
  reason: string
  match: (ctx: {entityId: string; name: string; model: string}) => boolean
}

/** 经真机实测确认 HA 侧无法生效的厂商实体降级清单 */
export const ENTITY_QUIRKS: readonly EntityQuirk[] = [
  {
    readonly: true,
    reason: '海尔吸油烟机智能换气需云端定时参数，HA 单点开关无效',
    match: ({entityId, name}) => /(smartventilationstatus|智能换气)/i.test(entityId + ' ' + name)
  },
  {
    readonly: true,
    reason: '科沃斯清洁效率在 HA 仅暴露两档且切换无反应',
    match: ({entityId, name}) => /(efficiency_mode|清洁效率)/i.test(entityId + ' ' + name)
  }
]

export function isEntityReadonlyQuirk(entityId: string, name: string, model = ''): boolean {
  const ctx = {entityId, name, model}
  return ENTITY_QUIRKS.some(q => q.readonly && q.match(ctx))
}

export function isValidEntity(item?: {value: string; display?: string}): boolean {
  if (!item) return false
  const val = item.value.trim()
  return !!val && !['unknown', 'unavailable'].includes(val)
}

export function shortEntityLabel(raw: string, cardName: string, cardRoom = ''): string {
  const prefix = cardName + ' '
  let s = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if (cardRoom && s.startsWith(cardRoom + ' ')) s = s.slice(cardRoom.length + 1)
  return s.replace(/^\*+\s*/, '').replace(/\s+/g, ' ').trim() || raw
}

export function formatDurationMinutes(mins: number): string {
  const total = Math.max(0, Math.round(mins))
  if (total <= 0) return '0分钟'
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h && m) return `${h}小时${m}分钟`
  if (h) return `${h}小时`
  return `${m}分钟`
}
