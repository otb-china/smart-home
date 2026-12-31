import type {cards} from './home'
import {resolveDeviceGlyph, type DeviceGlyphKind} from './deviceGlyph'
import {DEFAULT_ALERT_THRESHOLDS, type AlertThresholds} from './alertThresholds'

type Card = (typeof cards.value)[number]
type Item = Card['items'][number]
export type DeviceRow = {
  id: string
  name: string
  room: string
  message: string
  badge: string
  group: string
  glyph: DeviceGlyphKind
}

function row(c: Card, group: string, message: string, badge: string): DeviceRow {
  return {id: c.id, name: c.name, room: c.room, group, message, badge, glyph: resolveDeviceGlyph(c)}
}

function cleanMetricLabel(raw: string, fallback: string): string {
  const parts = raw.trim().split(/\s+/).filter(Boolean)
  const deduped: string[] = []
  for (const p of parts) {
    if (deduped.some(prev => prev === p || prev.includes(p))) continue
    if (deduped.length && p.includes(deduped[deduped.length - 1]!)) deduped[deduped.length - 1] = p
    else deduped.push(p)
  }
  return deduped.join(' ').trim() || fallback
}

const valid = (i: Item) => !!i.value && !['unknown', 'unavailable'].includes(i.value)

export function isLithiumBattery(c: Card, rawName: string): boolean {
  if (/干电池|纽扣|碱性/i.test(rawName)) return false
  if (/锂|猫眼|充电|lithium/i.test(rawName)) return true
  if (c.isVacuum) return true
  if (/扫地|吸尘|门铃|摄像|音箱|平板|手机|台灯|感应灯/i.test(c.name)) return true
  return false
}

export function consumableReading(i: Item, supplyLimit = DEFAULT_ALERT_THRESHOLDS.supply) {
  if (!valid(i)) return
  if (i.id.startsWith('binary_sensor.') && /(滤芯|滤网|耗材).*(更换|不足|到期|提醒)/.test(i.name) && i.value === 'on') {
    return {value: 0, display: '需更换', warn: true}
  }
  if (!i.id.startsWith('sensor.') || /(时间|小时|天|hour|day|重置|复位)/i.test(i.name)) return
  if (
    !i.id.endsWith('_lifespan') &&
    !/lifespan/i.test(i.name) &&
    !/(滤芯|滤网|过滤|边刷|主刷|滚刷|拖布|尘袋|除菌|海绵|耗材).*(寿命|剩余|百分比|比例|life|left|remain)|filter.?life|brush.?life|剩余寿命/i.test(i.name)
  ) return
  if (i.unit && !/^(%|％|percent)$/i.test(i.unit)) return
  const n = Number(i.value)
  if (Number.isFinite(n) && n >= 0 && n <= 100) {
    return {value: Math.round(n), display: Math.round(n) + '%', warn: n <= supplyLimit}
  }
}

function readableItems(c: Card) {
  return c.items.filter(i => !/^(event|button|update|image|camera|number|select|text)\./.test(i.id))
}

function isDeviceOffline(c: Card) {
  if (c.fryer?.offline) return true
  const readings = readableItems(c)
  return readings.some(i => i.lastChanged) && readings.every(i => i.value === 'unavailable')
}

export function offlineDuration(c: Card, now: number) {
  if (!isDeviceOffline(c)) return ''
  const items = c.fryer?.offline ? c.items.filter(i => i.id === c.fryerEntityId) : readableItems(c)
  const since = Math.max(...items.map(i => Date.parse(i.lastChanged ?? '')))
  if (!Number.isFinite(since) || since > now) return ''
  const mins = Math.floor((now - since) / 60000)
  if (mins < 1) return '不足 1 分钟'
  if (mins < 60) return mins + ' 分钟'
  if (mins < 1440) return Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分钟'
  return Math.floor(mins / 1440) + ' 天 ' + Math.floor((mins % 1440) / 60) + ' 小时'
}

export function healthReadings(c: Card, thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS) {
  const rows: {
    id: string
    kind: 'battery' | 'supply'
    batteryType?: 'lithium' | 'dry'
    label: string
    display: string
    warn: boolean
    value: number
  }[] = []
  if (isDeviceOffline(c)) return rows

  const numericBatteries: typeof rows = []
  const binaryLowBatteries: typeof rows = []

  for (const i of readableItems(c)) {
    if (!valid(i) || !i.value.trim()) continue
    if (c.isVacuum && /hand.?filter|sewage.?box|手持过滤器|污水箱/i.test(i.id + ' ' + i.name)) continue
    const raw = i.name.replace(c.name, '').trim()
    if (i.id.startsWith('binary_sensor.') && i.value === 'on' && (i.deviceClass === 'battery' || /低电量|电量低/.test(raw))) {
      binaryLowBatteries.push({id: i.id, kind: 'battery', label: '电量低', display: '', value: 0, warn: true})
    } else if (
      i.id.startsWith('sensor.') &&
      (i.battery || /电池电量|电池百分比|锂电池|干电池|猫眼电量/.test(raw)) &&
      !/阈值|电压|低电量|电量低/.test(raw) &&
      (!i.unit || i.unit === '%' || i.unit === '％')
    ) {
      const value = Number(i.value)
      if (value >= 0 && value <= 100) {
        const lithium = isLithiumBattery(c, raw)
        const limit = lithium ? thresholds.lithium : thresholds.dry
        const label = /锂|猫眼/.test(raw) ? '锂电池' : /干电池/.test(raw) ? '干电池' : lithium ? '锂电池' : '电量'
        numericBatteries.push({
          id: i.id,
          kind: 'battery',
          batteryType: lithium ? 'lithium' : 'dry',
          label,
          display: value + '%',
          value,
          warn: value <= limit
        })
      }
    } else {
      const supply = consumableReading(i, thresholds.supply)
      if (supply) {
        rows.push({
          id: i.id,
          kind: 'supply',
          label: cleanMetricLabel(raw.replace(/Cleaning solution lifespan/i, '清洁液'), '耗材'),
          ...supply
        })
      }
    }
  }

  // 有精确百分比读数时按用户设定的锂电池/干电池阈值判断，避免被厂商写死的 20% binary_sensor 覆盖。
  rows.unshift(...(numericBatteries.length ? numericBatteries : binaryLowBatteries))
  return rows
}

function deviceIssues(c: Card, thresholds: AlertThresholds): {messages: string[], badge: string} {
  const messages = new Set<string>()
  let badge = ''
  for (const metric of healthReadings(c, thresholds)) {
    if (!metric.warn) continue
    messages.add((metric.label + ' ' + metric.display).trim())
    if (!badge) {
      badge = metric.kind === 'battery'
        ? (metric.display ? '电量 ' + metric.display : '低电量')
        : (metric.display === '需更换' ? '需更换' : '余量 ' + metric.display)
    }
  }
  if (c.isVacuum && c.items.some(i => i.id.startsWith('vacuum.') && i.value === 'error')) {
    messages.add('扫地机异常')
    if (!badge) badge = '异常'
  }
  return {messages: [...messages], badge: badge || '需关注'}
}

export function lockState(c: Card) {
  const lock = c.items.find(i => i.id.startsWith('lock.') && valid(i))
  const sensors = c.items.filter(i => /^(sensor|binary_sensor)\./.test(i.id) && valid(i))
  const doorOpen = sensors.some(
    i => ((i.deviceClass === 'door' || /门未关|虚掩|开门状态/.test(i.name)) && i.value === 'on') ||
      (/门状态|门磁|门未关|虚掩|门开关状态/.test(i.name) && /未关|虚掩|打开|开启/.test(i.display))
  )
  const bolt = sensors.find(i => /锁舌|门锁状态|上锁状态/.test(i.name) && /已上锁|未上锁|已解锁|未锁|卡阻/.test(i.display))
  const text = lock?.display || bolt?.display || '锁定状态未知'
  const locked = lock ? lock.value === 'locked' : bolt?.display === '已上锁'
  return {text: doorOpen ? '门未关 · ' + text : text, attention: doorOpen || !locked}
}

export function homeIssues(list: readonly Card[], thresholds: AlertThresholds = DEFAULT_ALERT_THRESHOLDS) {
  const issues: DeviceRow[] = []
  for (const c of list) {
    const {messages, badge} = deviceIssues(c, thresholds)
    if (messages.length) issues.push(row(c, '需要关注', messages.join(' · '), badge))
  }
  return issues
}

export function homeOfflineDevices(list: readonly Card[], now = Date.now(), poweredOffIds?: ReadonlySet<string>) {
  const offline: DeviceRow[] = []
  for (const c of list) {
    if (poweredOffIds?.has(c.id)) continue
    if (isDeviceOffline(c)) {
      const dur = offlineDuration(c, now)
      offline.push(row(c, '离线或不可用', '连接中断或状态不可用', dur || '离线'))
    }
  }
  return offline
}
