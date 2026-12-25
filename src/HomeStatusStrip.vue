<script setup lang="ts">
import {computed,ref} from 'vue'
import {
  Thermometer, Droplets, Leaf, Package, Wind, ChevronRight,
  Bot, WashingMachine, CookingPot, Flame, Fan
} from 'lucide-vue-next'
import {vSheetDismiss} from './sheetDismiss'
import type {cards} from './home'

type Card = (typeof cards.value)[number] & {roomKey?: string}

const props = defineProps<{
  cards: readonly Card[]
  online: boolean
  dimmed?: boolean
}>()

const emit = defineEmits<{
  openDevice: [cardId: string]
}>()

interface MetricReading {
  cardId: string
  device: string
  room: string
  label: string
  value: number
  display: string
  warn?: boolean
}

interface ActiveDeviceInfo {
  cardId: string
  device: string
  room: string
  status: string
}

interface RunningAppliancePill {
  cardId: string
  kind: 'vacuum' | 'laundry' | 'cooker' | 'kettle' | 'hood' | 'bath'
  text: string
  tone: 'live' | 'warm' | 'done' | 'warn'
}

function fmtShortMins(mins: number) {
  if (!Number.isFinite(mins) || mins <= 0) return ''
  const total = Math.round(mins)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h && m) return `${h}时${m}分`
  if (h) return `${h}时`
  return `${m}分`
}

const EXCLUDE_AMBIENT = /目标|设定|预设|室外|户外|冷藏|冷冻|变温|水温|内胆|出水|进水|油温|芯片|电池|cpu|target|setpoint|outdoor/i

function canProvideAmbient(card: Card) {
  if (card.isPlug || card.isLamp || card.isLock || card.isVacuum || card.rockers.length || card.isWirelessSwitch) {
    return false
  }
  if (card.applianceType) {
    return ['humidifier', 'fan', 'climate'].includes(card.applianceType)
  }
  return true
}

function isValidVal(v: string) {
  return !!v && v !== 'unknown' && v !== 'unavailable'
}

// 1. Indoor temperature readings (deduplicated per device)
const tempReadings = computed<MetricReading[]>(() => {
  if (!props.online) return []
  const list: MetricReading[] = []
  for (const card of props.cards) {
    if (!canProvideAmbient(card)) continue
    let found: MetricReading | null = null
    for (const item of card.items) {
      if (!item.id.startsWith('sensor.') || !isValidVal(item.value) || EXCLUDE_AMBIENT.test(item.name)) continue
      const isTemp = item.deviceClass === 'temperature' ||
        ((item.unit === '°C' || item.unit === '℃') && /温度|室温|气温/.test(item.name))
      if (!isTemp) continue
      const num = Number.parseFloat(item.value)
      if (!Number.isFinite(num) || num < -5 || num > 50) continue
      found = {
        cardId: card.id,
        device: card.name,
        room: card.room,
        label: `${card.room} · ${card.name}`,
        value: num,
        display: `${num.toFixed(1)}°C`
      }
      break
    }
    if (!found) {
      const cli = card.items.find(i => i.climate?.currentTemp !== null && i.climate?.currentTemp !== undefined)
      const num = cli?.climate?.currentTemp
      if (typeof num === 'number' && Number.isFinite(num) && num >= -5 && num <= 50) {
        found = {
          cardId: card.id,
          device: card.name,
          room: card.room,
          label: `${card.room} · ${card.name}`,
          value: num,
          display: `${num.toFixed(1)}°C`
        }
      }
    }
    if (found) list.push(found)
  }
  return list
})

// 2. Indoor humidity readings (deduplicated per device)
const humidityReadings = computed<MetricReading[]>(() => {
  if (!props.online) return []
  const list: MetricReading[] = []
  for (const card of props.cards) {
    if (!canProvideAmbient(card)) continue
    let found: MetricReading | null = null
    for (const item of card.items) {
      if (!item.id.startsWith('sensor.') || !isValidVal(item.value) || EXCLUDE_AMBIENT.test(item.name)) continue
      const isHum = item.deviceClass === 'humidity' ||
        (item.unit === '%' && /湿度/.test(item.name) && !/范围|上限|下限|报警|告警/.test(item.name))
      if (!isHum) continue
      const num = Number.parseFloat(item.value)
      if (!Number.isFinite(num) || num < 0 || num > 100) continue
      found = {
        cardId: card.id,
        device: card.name,
        room: card.room,
        label: `${card.room} · ${card.name}`,
        value: num,
        display: `${Math.round(num)}%`,
        warn: num < 35 || num > 70
      }
      break
    }
    if (!found) {
      const hum = card.items.find(i => i.humidifier?.currentHumidity !== null && i.humidifier?.currentHumidity !== undefined)
      const num = hum?.humidifier?.currentHumidity
      if (typeof num === 'number' && Number.isFinite(num) && num >= 0 && num <= 100) {
        found = {
          cardId: card.id,
          device: card.name,
          room: card.room,
          label: `${card.room} · ${card.name}`,
          value: num,
          display: `${Math.round(num)}%`,
          warn: num < 35 || num > 70
        }
      }
    }
    if (found) list.push(found)
  }
  return list
})

function pm25Grade(pm: number): {label: string, tone: 'good' | 'ok' | 'warn' | 'bad'} {
  if (pm <= 35) return {label: '优', tone: 'good'}
  if (pm <= 75) return {label: '良', tone: 'ok'}
  if (pm <= 115) return {label: '轻度', tone: 'warn'}
  if (pm <= 150) return {label: '中度', tone: 'warn'}
  return {label: '重度', tone: 'bad'}
}

function textAirGrade(raw: string): {label: string, rank: number, tone: 'good' | 'ok' | 'warn' | 'bad'} | null {
  const s = raw.trim().toLowerCase()
  if (/^(优|优秀|极佳|excellent|very.?good)$/.test(s)) return {label: '优', rank: 10, tone: 'good'}
  if (/^(良|良好|好|good|moderate)$/.test(s)) return {label: '良', rank: 50, tone: 'ok'}
  if (/^(轻度|一般|fair|lightly)/.test(s)) return {label: '轻度', rank: 95, tone: 'warn'}
  if (/^(中度|较差|poor)/.test(s)) return {label: '中度', rank: 135, tone: 'warn'}
  if (/^(重度|严重|差|very.?poor|hazardous)/.test(s)) return {label: '重度', rank: 200, tone: 'bad'}
  return null
}

// 3. Indoor air quality (PM2.5 / AQI)
const airReadings = computed<(MetricReading & {grade: string, tone: 'good' | 'ok' | 'warn' | 'bad'})[]>(() => {
  if (!props.online) return []
  const list: (MetricReading & {grade: string, tone: 'good' | 'ok' | 'warn' | 'bad'})[] = []
  for (const card of props.cards) {
    if (!canProvideAmbient(card)) continue
    let best: (MetricReading & {grade: string, tone: 'good' | 'ok' | 'warn' | 'bad'}) | null = null
    for (const item of card.items) {
      if (!item.id.startsWith('sensor.') || !isValidVal(item.value)) continue
      if (/(开关|报警|告警|模式|亮度|提示)/.test(item.name)) continue
      const isPm25 = item.deviceClass === 'pm25' || /pm\s*2\.?5/i.test(item.name)
      const isAqi = item.deviceClass === 'aqi' || /空气质量|空气等级|aqi/i.test(item.name)
      if (!isPm25 && !isAqi) continue
      const num = Number.parseFloat(item.value)
      if (Number.isFinite(num) && num >= 0 && num <= 999) {
        const g = pm25Grade(num)
        best = {
          cardId: card.id,
          device: card.name,
          room: card.room,
          label: `${card.room} · ${card.name}`,
          value: num,
          display: isPm25 ? `PM2.5 ${Math.round(num)} · ${g.label}` : `${Math.round(num)} · ${g.label}`,
          grade: g.label,
          tone: g.tone,
          warn: g.tone === 'warn' || g.tone === 'bad'
        }
        if (isPm25) break
      } else {
        const tg = textAirGrade(item.display) ?? textAirGrade(item.value)
        if (tg && !best) {
          best = {
            cardId: card.id,
            device: card.name,
            room: card.room,
            label: `${card.room} · ${card.name}`,
            value: tg.rank,
            display: tg.label,
            grade: tg.label,
            tone: tg.tone,
            warn: tg.tone === 'warn' || tg.tone === 'bad'
          }
        }
      }
    }
    if (best) list.push(best)
  }
  return list
})

// 4. Consumables health across all devices (filters, brushes, sponges)
const consumableReadings = computed<MetricReading[]>(() => {
  if (!props.online) return []
  const list: MetricReading[] = []
  for (const card of props.cards) {
    for (const item of card.items) {
      if (!isValidVal(item.value)) continue
      if (item.id.startsWith('binary_sensor.') && /(滤芯|滤网|耗材).*(更换|不足|到期|提醒)/.test(item.name) && item.value === 'on') {
        list.push({
          cardId: card.id,
          device: card.name,
          room: card.room,
          label: item.name.replace(card.name, '').trim() || item.name,
          value: 0,
          display: '需更换',
          warn: true
        })
        continue
      }
      if (!item.id.startsWith('sensor.')) continue
      const isConsumable =
        /(滤芯|滤网|过滤|边刷|主刷|滚刷|拖布|尘袋|除菌|海绵|耗材).*(寿命|剩余|百分比|比例|life|left|remain)/i.test(item.name) ||
        /(filter.?life|brush.?life|剩余寿命)/i.test(item.name)
      if (!isConsumable || /(时间|小时|天|hour|day|重置|复位)/i.test(item.name)) continue
      const num = Number.parseFloat(item.value)
      if (!Number.isFinite(num) || num < 0 || num > 100) continue
      const short = item.name.replace(card.name, '').replace(/^\s*[-·:：\s]+/, '').trim() || item.name
      list.push({
        cardId: card.id,
        device: card.name,
        room: card.room,
        label: short,
        value: Math.round(num),
        display: `${Math.round(num)}%`,
        warn: num <= 15
      })
    }
  }
  return list.sort((a, b) => a.value - b.value)
})

const lowConsumables = computed(() => consumableReadings.value.filter(c => c.warn))

// 5. Active running humidifiers
const runningHumidifiers = computed<ActiveDeviceInfo[]>(() => {
  if (!props.online) return []
  const list: ActiveDeviceInfo[] = []
  for (const card of props.cards) {
    const isHum = card.applianceType === 'humidifier' || /加湿器/.test(card.name)
    if (!isHum) continue
    const humEntity = card.items.find(i => i.humidifier)
    const powerSwitch = card.items.find(i => i.priority === 5 && i.toggle)
    const isOn = humEntity
      ? humEntity.humidifier!.on
      : powerSwitch
        ? powerSwitch.value === 'on'
        : card.items.some(i => !i.id.startsWith('event.') && /(工作状态|运行状态)/.test(i.name) && /(加湿|运行|工作)/.test(i.display))
    if (!isOn) continue
    const target = humEntity?.humidifier?.targetHumidity
    const cur = humEntity?.humidifier?.currentHumidity
    const st = cur != null ? `当前 ${cur}%` : target != null ? `目标 ${target}%` : '加湿中'
    list.push({cardId: card.id, device: card.name, room: card.room, status: st})
  }
  return list
})

// 6. Active running air purifiers
const runningPurifiers = computed<ActiveDeviceInfo[]>(() => {
  if (!props.online) return []
  const list: ActiveDeviceInfo[] = []
  for (const card of props.cards) {
    const isPurifier = /净化|新风/.test(card.name) || /\.airp\.|\.airfresh\./i.test(card.model)
    if (!isPurifier) continue
    const fanEntity = card.items.find(i => i.fan)
    const powerSwitch = card.items.find(i => i.priority === 5 && i.toggle)
    const isOn = fanEntity
      ? fanEntity.fan!.on
      : powerSwitch
        ? powerSwitch.value === 'on'
        : card.items.some(i => !i.id.startsWith('event.') && /(工作状态|运行状态)/.test(i.name) && /(净化|运行|工作)/.test(i.display))
    if (!isOn) continue
    const mode = fanEntity?.fan?.presetMode
    const pct = fanEntity?.fan?.percentage
    const st = mode || (pct != null ? `风速 ${pct}%` : '净化中')
    list.push({cardId: card.id, device: card.name, room: card.room, status: st})
  }
  return list
})

// 7. Other actively running appliances (hidden when idle; 1-tap straight to device panel)
const runningAppliances = computed<RunningAppliancePill[]>(() => {
  if (!props.online) return []
  const list: RunningAppliancePill[] = []

  for (const card of props.cards) {
    // 7a. Robot Vacuum & Station
    if (card.isVacuum) {
      const vac = card.items.find(i => i.vacuum)
      const st = vac?.value ?? ''
      const station = card.items.find(i => /站点状态|基站状态/.test(i.name) && isValidVal(i.value))
      if (st === 'cleaning') {
        const area = card.items.find(i => /清扫区域/.test(i.name) && isValidVal(i.value))
        const areaNum = area ? Number.parseFloat(area.value) : 0
        list.push({
          cardId: card.id,
          kind: 'vacuum',
          text: areaNum > 0 ? `${card.name} 已扫 ${area!.display}` : `${card.name} 清扫中`,
          tone: 'live'
        })
      } else if (st === 'returning') {
        list.push({cardId: card.id, kind: 'vacuum', text: `${card.name} 回充中`, tone: 'live'})
      } else if (st === 'paused') {
        list.push({cardId: card.id, kind: 'vacuum', text: `${card.name} 已暂停`, tone: 'warm'})
      } else if (st === 'error') {
        list.push({cardId: card.id, kind: 'vacuum', text: `${card.name} 异常`, tone: 'warn'})
      } else if (station && ['emptying_dustbin', 'washing_mop', 'drying_mop'].includes(station.value)) {
        const label = station.value === 'washing_mop' ? '洗拖布中' : station.value === 'drying_mop' ? '烘干拖布' : '自动集尘'
        list.push({cardId: card.id, kind: 'vacuum', text: `${card.name} ${label}`, tone: 'live'})
      }
      continue
    }

    // 7b. Washer
    if (card.applianceType === 'washer') {
      const pwr = card.items.find(i => i.id.startsWith('switch.') && /(onoffstatus|开关机状态|电源)/i.test(i.id + ' ' + i.name))
      if (pwr?.value !== 'on') continue
      const runSel = card.items.find(i => i.id.startsWith('select.') && /(runningmode_sel|运行状态)/i.test(i.id + ' ' + i.name))
      const phase = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /(cyclephase|洗涤阶段)/i.test(i.id + ' ' + i.name))
      const phaseText = phase?.display ?? ''
      const running = runSel?.value === '启动' || /洗涤|漂洗|脱水|进水|排水|烘干|称重|预约|护理|抖散/.test(phaseText)
      const done = /结束|完成/.test(phaseText)
      if (!running && !done) continue
      const rh = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /(remainingtimehh|时间小时)/i.test(i.id + ' ' + i.name))
      const rm = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /(remainingtimemm|时间分钟)/i.test(i.id + ' ' + i.name))
      const mins = (rh ? Math.max(0, Math.round(Number.parseFloat(rh.value) || 0)) : 0) * 60 +
        (rm ? Math.max(0, Math.round(Number.parseFloat(rm.value) || 0)) : 0)
      const rem = running && mins > 0 ? `剩${fmtShortMins(mins)}` : ''
      list.push({
        cardId: card.id,
        kind: 'laundry',
        text: done ? '洗衣机 已完成' : `洗衣机 ${rem || (phaseText && !/待机/.test(phaseText) ? phaseText : '运行中')}`,
        tone: done ? 'done' : 'live'
      })
      continue
    }

    // 7c. Dryer
    if (card.applianceType === 'dryer') {
      const pwr = card.items.find(i => i.id.startsWith('switch.') && /(onoffstatus|开关机状态|电源)/i.test(i.id + ' ' + i.name))
      if (pwr?.value !== 'on') continue
      const runSel = card.items.find(i => i.id.startsWith('select.') && /(runningmode_sel|运行状态)/i.test(i.id + ' ' + i.name))
      const phase = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /(cyclephase|程序运行节点)/i.test(i.id + ' ' + i.name))
      const phaseText = phase?.display ?? ''
      const running = runSel?.value === '启动' || /加热|冷风|预烘|护理|防皱|预约/.test(phaseText)
      const done = /结束|完成/.test(phaseText)
      if (!running && !done) continue
      const remItem = /预约/.test(phaseText)
        ? card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /(remainingresntime|剩余预约时间)/i.test(i.id + ' ' + i.name))
        : /防皱/.test(phaseText)
          ? card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /(remaininganticreasetime|剩余防皱时间)/i.test(i.id + ' ' + i.name))
          : card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /(remainingdrytime|剩余定时时间)/i.test(i.id + ' ' + i.name))
      const mins = remItem ? Number.parseFloat(remItem.value) : 0
      const rem = running && Number.isFinite(mins) && mins > 0 ? `剩${fmtShortMins(mins)}` : ''
      list.push({
        cardId: card.id,
        kind: 'laundry',
        text: done ? '干衣机 已完成' : `干衣机 ${rem || (phaseText && !/待机/.test(phaseText) ? phaseText : '烘干中')}`,
        tone: done ? 'done' : 'live'
      })
      continue
    }

    // 7d. Rice Cooker
    if (card.applianceType === 'cooker') {
      const st = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /工作状态|运行状态|烹饪状态/.test(i.name))
      const stText = st?.display ?? ''
      if (!/(烹饪中|预约中|保温中|烹饪完成)/.test(stText)) continue
      if (/烹饪中/.test(stText)) {
        const rem = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /left_time|剩余时长|剩余时间/.test(i.id + ' ' + i.name) && !/预约|pre_/.test(i.id + ' ' + i.name))
        const raw = rem ? Number.parseFloat(rem.value) : 0
        const mins = rem && Number.isFinite(raw) && raw > 0
          ? (/^(s|sec|秒)$/i.test(rem.unit) ? Math.ceil(raw / 60) : raw)
          : 0
        list.push({
          cardId: card.id,
          kind: 'cooker',
          text: mins > 0 ? `电饭锅 剩${fmtShortMins(mins)}` : '电饭锅 烹饪中',
          tone: 'warm'
        })
      } else if (/预约中/.test(stText)) {
        list.push({cardId: card.id, kind: 'cooker', text: '电饭锅 预约中', tone: 'live'})
      } else if (/保温中/.test(stText)) {
        list.push({cardId: card.id, kind: 'cooker', text: '电饭锅 保温中', tone: 'warm'})
      } else {
        list.push({cardId: card.id, kind: 'cooker', text: '电饭锅 已煮好', tone: 'done'})
      }
      continue
    }

    // 7e. Kettle
    if (card.applianceType === 'kettle') {
      const st = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /工作状态|运行状态|status_p_2_1/.test(i.id + ' ' + i.name))
      const stText = st?.display ?? ''
      if (!/(加热中|沸腾中|定温中|降温中)/.test(stText)) continue
      const temp = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && (i.deviceClass === 'temperature' || /temperature_p_2_3|水温|温度$/.test(i.id + ' ' + i.name)))
      const tVal = temp ? Number.parseFloat(temp.value) : NaN
      const tStr = Number.isFinite(tVal) ? ` ${Math.round(tVal)}°` : ''
      const word = /沸腾/.test(stText) ? '沸腾' : /加热/.test(stText) ? '加热' : /降温/.test(stText) ? '降温' : '定温'
      list.push({
        cardId: card.id,
        kind: 'kettle',
        text: `水壶 ${word}${tStr}`,
        tone: /加热|沸腾/.test(stText) ? 'warm' : 'live'
      })
      continue
    }

    // 7f. Range Hood
    if (card.applianceType === 'hood') {
      const pwr = card.items.find(i => i.id.startsWith('switch.') && /(onoffstatus|开关机状态|电源)/i.test(i.id + ' ' + i.name))
      const vent = card.items.find(i => i.id.startsWith('switch.') && /smartventilationstatus|智能换气/i.test(i.id + ' ' + i.name))
      if (pwr?.value === 'on') {
        list.push({cardId: card.id, kind: 'hood', text: '油烟机 运行中', tone: 'live'})
      } else if (vent?.value === 'on') {
        list.push({cardId: card.id, kind: 'hood', text: '油烟机 换气中', tone: 'live'})
      }
      continue
    }

    // 7g. Bath Heater (active heating / ventilation only; lighting already shown in Lighting card)
    if (card.isBathHeater) {
      const cli = card.items.find(i => i.climate)
      const hvac = cli?.climate?.hvacMode ?? 'off'
      if (!cli?.climate || ['off', 'unavailable', 'unknown'].includes(hvac)) continue
      const modeName = cli.climate.presetMode || ({heat: '暖风', fan_only: '换气', dry: '干燥', auto: '自动', heat_cool: '恒温'}[hvac] ?? '运行中')
      const rem = card.items.find(i => i.id.startsWith('sensor.') && isValidVal(i.value) && /left_time|剩余时间/.test(i.id + ' ' + i.name))
      const mins = rem ? Number.parseFloat(rem.value) : 0
      const remStr = Number.isFinite(mins) && mins > 0 ? ` ${fmtShortMins(mins)}` : ''
      const shortName = card.name.replace(/浴霸$/, '') + '浴霸'
      list.push({
        cardId: card.id,
        kind: 'bath',
        text: `${shortName} ${modeName}${remStr}`,
        tone: /暖|制热|heat/.test(modeName + hvac) ? 'warm' : 'live'
      })
    }
  }
  return list
})

// Computed tile summaries
const avgTemp = computed(() => {
  if (!tempReadings.value.length) return ''
  const avg = tempReadings.value.reduce((s, r) => s + r.value, 0) / tempReadings.value.length
  return `${avg.toFixed(1)}°`
})

const avgHumidity = computed(() => {
  if (!humidityReadings.value.length) return null
  const avg = Math.round(humidityReadings.value.reduce((s, r) => s + r.value, 0) / humidityReadings.value.length)
  return {text: `${avg}%`, warn: avg < 35 || avg > 70}
})

const worstAir = computed(() => {
  if (!airReadings.value.length) return null
  return [...airReadings.value].sort((a, b) => b.value - a.value)[0]!
})

const hasAnyTile = computed(() =>
  !!avgTemp.value || !!avgHumidity.value || !!worstAir.value ||
  lowConsumables.value.length > 0 || runningHumidifiers.value.length > 0 ||
  runningPurifiers.value.length > 0 || runningAppliances.value.length > 0
)

type DetailKind = 'temp' | 'humidity' | 'air' | 'consumable' | 'humidifier' | 'purifier' | null
const activeSheet = ref<DetailKind>(null)

function openTile(kind: Exclude<DetailKind, null>) {
  if (kind === 'humidifier' && runningHumidifiers.value.length === 1) {
    emit('openDevice', runningHumidifiers.value[0]!.cardId)
    return
  }
  if (kind === 'purifier' && runningPurifiers.value.length === 1) {
    emit('openDevice', runningPurifiers.value[0]!.cardId)
    return
  }
  activeSheet.value = kind
}

function pickDevice(cardId: string) {
  activeSheet.value = null
  emit('openDevice', cardId)
}

const sheetTitle = computed(() => {
  if (activeSheet.value === 'temp') return '室内温度'
  if (activeSheet.value === 'humidity') return '室内湿度'
  if (activeSheet.value === 'air') return '空气质量'
  if (activeSheet.value === 'consumable') return '耗材状态'
  if (activeSheet.value === 'humidifier') return '正在加湿'
  if (activeSheet.value === 'purifier') return '正在净化'
  return ''
})
</script>

<template>
  <section
    v-if="online && hasAnyTile"
    class="env-ribbon"
    :class="{'edit-dim': dimmed}"
    data-no-room-swipe
    aria-label="室内环境与运行状态"
  >
    <button v-if="avgTemp" type="button" class="env-pill temp" @click="openTile('temp')">
      <Thermometer :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <span class="pill-val">{{avgTemp}}</span>
    </button>

    <button v-if="avgHumidity" type="button" class="env-pill humidity" :class="{warn: avgHumidity.warn}" @click="openTile('humidity')">
      <Droplets :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <span class="pill-val">{{avgHumidity.text}}</span>
      <i v-if="avgHumidity.warn" class="pill-dot warn" aria-hidden="true"/>
    </button>

    <button v-if="worstAir" type="button" class="env-pill air" :class="worstAir.tone" @click="openTile('air')">
      <Leaf :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <span class="pill-val">空气{{worstAir.grade}}</span>
    </button>

    <button v-if="lowConsumables.length" type="button" class="env-pill consumable" @click="openTile('consumable')">
      <Package :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <span class="pill-val">耗材不足</span>
      <i class="pill-dot warn" aria-hidden="true"/>
    </button>

    <button v-if="runningHumidifiers.length" type="button" class="env-pill running hum" @click="openTile('humidifier')">
      <i class="pill-dot live" aria-hidden="true"/>
      <Droplets :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <span class="pill-val">{{runningHumidifiers.length > 1 ? runningHumidifiers.length + '台加湿' : '加湿中'}}</span>
    </button>

    <button v-if="runningPurifiers.length" type="button" class="env-pill running pur" @click="openTile('purifier')">
      <i class="pill-dot live" aria-hidden="true"/>
      <Wind :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <span class="pill-val">{{runningPurifiers.length > 1 ? runningPurifiers.length + '台净化' : '净化中'}}</span>
    </button>

    <button
      v-for="ap in runningAppliances"
      :key="ap.cardId"
      type="button"
      class="env-pill running"
      :class="['app-' + ap.tone]"
      @click="emit('openDevice', ap.cardId)"
    >
      <i class="pill-dot" :class="ap.tone === 'warn' ? 'warn' : ap.tone === 'warm' ? 'warm' : 'live'" aria-hidden="true"/>
      <Bot v-if="ap.kind === 'vacuum'" :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <WashingMachine v-else-if="ap.kind === 'laundry'" :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <CookingPot v-else-if="ap.kind === 'cooker'" :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <Flame v-else-if="ap.kind === 'kettle' || (ap.kind === 'bath' && ap.tone === 'warm')" :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <Fan v-else :size="13.5" :stroke-width="2.1" class="pill-icon"/>
      <span class="pill-val">{{ap.text}}</span>
    </button>
  </section>

  <Teleport to="body">
    <div v-if="activeSheet" class="env-mask" @click.self="activeSheet = null">
      <section v-sheet-dismiss="() => { activeSheet = null }" class="env-sheet" role="dialog" aria-modal="true" :aria-label="sheetTitle">
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>{{sheetTitle}}</b>
          </div>
        </div>

        <div class="env-list">
          <template v-if="activeSheet === 'temp'">
            <button v-for="r in tempReadings" :key="r.cardId" type="button" class="env-row" @click="pickDevice(r.cardId)">
              <span class="row-copy"><b>{{r.room}}</b><small>{{r.device}}</small></span>
              <strong class="row-val">{{r.display}}</strong>
              <ChevronRight :size="15" class="row-arrow"/>
            </button>
          </template>

          <template v-else-if="activeSheet === 'humidity'">
            <button v-for="r in humidityReadings" :key="r.cardId" type="button" class="env-row" @click="pickDevice(r.cardId)">
              <span class="row-copy"><b>{{r.room}}</b><small>{{r.device}}</small></span>
              <strong class="row-val" :class="{warn: r.warn}">{{r.display}}</strong>
              <ChevronRight :size="15" class="row-arrow"/>
            </button>
          </template>

          <template v-else-if="activeSheet === 'air'">
            <button v-for="r in airReadings" :key="r.cardId" type="button" class="env-row" @click="pickDevice(r.cardId)">
              <span class="row-copy"><b>{{r.room}}</b><small>{{r.device}}</small></span>
              <strong class="row-val" :class="r.tone">{{r.display}}</strong>
              <ChevronRight :size="15" class="row-arrow"/>
            </button>
          </template>

          <template v-else-if="activeSheet === 'consumable'">
            <button v-for="(r, idx) in consumableReadings" :key="r.cardId + ':' + idx" type="button" class="env-row" @click="pickDevice(r.cardId)">
              <span class="row-copy"><b>{{r.device}} · {{r.label}}</b><small>{{r.room}}</small></span>
              <strong class="row-val" :class="{warn: r.warn}">{{r.display}}</strong>
              <ChevronRight :size="15" class="row-arrow"/>
            </button>
          </template>

          <template v-else-if="activeSheet === 'humidifier'">
            <button v-for="d in runningHumidifiers" :key="d.cardId" type="button" class="env-row" @click="pickDevice(d.cardId)">
              <span class="row-copy"><b>{{d.device}}</b><small>{{d.room}}</small></span>
              <strong class="row-val good">{{d.status}}</strong>
              <ChevronRight :size="15" class="row-arrow"/>
            </button>
          </template>

          <template v-else-if="activeSheet === 'purifier'">
            <button v-for="d in runningPurifiers" :key="d.cardId" type="button" class="env-row" @click="pickDevice(d.cardId)">
              <span class="row-copy"><b>{{d.device}}</b><small>{{d.room}}</small></span>
              <strong class="row-val good">{{d.status}}</strong>
              <ChevronRight :size="15" class="row-arrow"/>
            </button>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.env-ribbon {
  display: flex;
  align-items: center;
  gap: 7px;
  overflow-x: auto;
  scrollbar-width: none;
  margin-bottom: 10px;
  padding: 1px 0 2px;
  -webkit-overflow-scrolling: touch;
}

.env-ribbon::-webkit-scrollbar {
  display: none;
}

.edit-dim {
  opacity: 0.35;
  pointer-events: none;
  transition: opacity 180ms ease;
}

.env-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 31px;
  padding: 0 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.56);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.72), 0 1px 4px rgba(18, 52, 56, 0.035);
  color: var(--ink-primary);
  white-space: nowrap;
  transition: transform 140ms var(--ease-out), background-color 160ms ease;
}

.env-pill:active {
  transform: scale(0.95);
}

.pill-icon {
  flex: none;
}

.pill-val {
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.env-pill.temp .pill-icon {
  color: #d47b34;
}

.env-pill.humidity .pill-icon {
  color: #2f89c8;
}

.env-pill.air .pill-icon {
  color: #1f8f7b;
}

.env-pill.air.ok .pill-icon {
  color: #3486c2;
}

.env-pill.air.warn,
.env-pill.air.bad {
  background: rgba(255, 248, 236, 0.72);
  color: #9e6210;
}

.env-pill.air.warn .pill-icon,
.env-pill.air.bad .pill-icon {
  color: #c97a16;
}

.env-pill.consumable {
  background: rgba(254, 245, 224, 0.76);
  box-shadow: inset 0 0 0 1px rgba(229, 157, 40, 0.2), 0 1px 4px rgba(154, 93, 16, 0.05);
  color: #9a5f10;
}

.env-pill.consumable .pill-icon {
  color: #c47a14;
}

.env-pill.running {
  background: rgba(232, 248, 243, 0.8);
  box-shadow: inset 0 0 0 1px rgba(25, 134, 120, 0.18), 0 1px 5px rgba(18, 88, 82, 0.05);
  color: var(--teal-800);
}

.env-pill.running.hum .pill-icon {
  color: #1f8a9c;
}

.env-pill.running.pur .pill-icon {
  color: #198574;
}

.env-pill.running.app-warm {
  background: rgba(255, 244, 232, 0.84);
  box-shadow: inset 0 0 0 1px rgba(218, 128, 42, 0.2), 0 1px 5px rgba(164, 92, 20, 0.05);
  color: #9c5612;
}

.env-pill.running.app-warm .pill-icon {
  color: #d4721c;
}

.env-pill.running.app-warn {
  background: rgba(253, 237, 237, 0.86);
  box-shadow: inset 0 0 0 1px rgba(204, 68, 60, 0.2), 0 1px 5px rgba(156, 38, 32, 0.05);
  color: var(--danger-text);
}

.env-pill.running.app-warn .pill-icon {
  color: var(--danger-text);
}

.pill-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: none;
}

.pill-dot.warn {
  background: #e59d28;
}

.pill-dot.warm {
  background: #e07b24;
  box-shadow: 0 0 0 2.5px rgba(224, 123, 36, 0.2);
}

.pill-dot.live {
  background: #1f9b86;
  box-shadow: 0 0 0 2.5px rgba(31, 155, 134, 0.2);
}

/* Breakdown Bottom Sheet */
.env-mask {
  position: fixed;
  inset: 0;
  z-index: 24;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: env-fade 160ms ease;
}

.env-sheet {
  width: min(100%, 600px);
  max-height: 76dvh;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: env-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sheet-head b {
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.env-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.env-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px 13px;
  border-radius: 14px;
  background: #f5f7f8;
  text-align: left;
}

.env-row:hover {
  background: #edf2f3;
}

.row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row-copy b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.row-val {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.row-val.good {
  color: var(--ok-text);
}

.row-val.ok {
  color: #2e67a8;
}

.row-val.warn {
  color: var(--warn-text);
}

.row-val.bad {
  color: var(--danger-text);
}

.row-arrow {
  color: var(--ink-muted);
  flex: none;
}

@keyframes env-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes env-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
