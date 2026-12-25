<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {
  X, Power, Play, Pause, Square, Minus, Plus, ChevronDown, Search,
  SkipBack, SkipForward, Volume2, VolumeX, ArrowUp, ArrowDown, Wind,
  Droplets, Moon, Sparkles, Clock, Hand, Fan, Lightbulb, Sun
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {
  busy, status, toggle, pressButton, setNumberValue,
  controlClimate, controlWaterHeater, controlFan, controlHumidifier, controlCover, controlMedia,
  type cards, type ClimateItem, type WaterHeaterItem, type FanItem,
  type HumidifierItem, type CoverItem, type MediaItem
} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
type Item = Card['items'][number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

function isValid(i?: Item) {
  return !!i && !['unknown', 'unavailable'].includes(i.value)
}

function shortLabel(raw: string) {
  const prefix = props.card.name + ' '
  let s = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if (props.card.room && s.startsWith(props.card.room + ' ')) s = s.slice(props.card.room.length + 1)
  return s.trim() || raw
}

const modeLabels: Record<string, string> = {
  off: '关闭', on: '开启', auto: '自动', cool: '制冷', heat: '制热',
  heat_cool: '自动恒温', dry: '除湿', fan_only: '送风',
  eco: '节能', electric: '电加热', performance: '速热', high_demand: '增容', heat_pump: '热泵', gas: '燃气',
  low: '低', medium: '中', high: '高', quiet: '静音', silent: '静音', normal: '标准',
  strong: '强力', turbo: '超强', sleep: '睡眠', smart: '智能', favorite: '手动', manual: '手动',
  constant: '恒湿', constant_humidity: '恒湿',
  comfort: '舒适', baby: '母婴', boost: '强力', away: '离家', none: '无',
  horizontal: '左右扫风', vertical: '上下扫风', both: '立体扫风'
}
function labelFor(val: string) {
  const key = val.toLowerCase().replace(/[\s-]+/g, '_')
  return modeLabels[key] ?? modeLabels[val.toLowerCase()] ?? val
}

// Dedicated domain entities
const climateItem = computed(() => props.card.items.find((i): i is ClimateItem => !!i.climate))
const waterHeaterItem = computed(() => props.card.items.find((i): i is WaterHeaterItem => !!i.waterHeater))
const fanItem = computed(() => props.card.items.find((i): i is FanItem => !!i.fan))
const humidifierItem = computed(() => props.card.items.find((i): i is HumidifierItem => !!i.humidifier))
const coverItem = computed(() => props.card.items.find((i): i is CoverItem => !!i.cover))
const mediaItem = computed(() => props.card.items.find((i): i is MediaItem => !!i.media))

const hasPrimaryDomain = computed(() =>
  !!(climateItem.value || waterHeaterItem.value || fanItem.value || humidifierItem.value || coverItem.value || mediaItem.value)
)

// Focused minimalist view for humidifiers (power, mode, target humidity only)
const isHumidifier = computed(() => props.card.applianceType === 'humidifier' || !!humidifierItem.value)

const humidifierView = computed(() => {
  if (!isHumidifier.value) return null
  const hum = humidifierItem.value
  const swPower = !hum
    ? props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && (i.priority ?? 0) >= 5)
    : undefined
  const on = hum ? hum.humidifier.on : swPower ? swPower.value === 'on' : props.card.active

  // Current humidity
  const humSensor = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'humidity' || (i.unit === '%' && /湿度/.test(i.name) && !/目标|设定|范围|上限|下限/.test(i.name)))
  )
  const curHum = hum?.humidifier.currentHumidity ?? (
    humSensor && Number.isFinite(Number.parseFloat(humSensor.value))
      ? Math.round(Number.parseFloat(humSensor.value))
      : null
  )

  // Remaining water level
  const waterSensor = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    /(剩余水量|水量|水位)/.test(shortLabel(i.name)) &&
    !/(缺水|报警|告警|开关|传感器|阈值)/.test(shortLabel(i.name))
  )
  const waterNum = waterSensor ? Number.parseFloat(waterSensor.value) : NaN
  const waterText = waterSensor
    ? (Number.isFinite(waterNum) ? String(Math.round(waterNum)) : waterSensor.display)
    : null
  const waterIsPct = !!waterSensor && (waterSensor.unit === '%' || Number.isFinite(waterNum))

  // Drying state detection (e.g. Xiaomi 无雾加湿器「加湿器 风干剩余时间 > 0」)
  const dryTimeSensor = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    /(风干.*剩余|风干.*时间|干燥.*剩余)/.test(shortLabel(i.name))
  )
  const dryTimeNum = dryTimeSensor ? Number.parseFloat(dryTimeSensor.value) : NaN
  const dryByTimer = Number.isFinite(dryTimeNum) && dryTimeNum > 0
  const drying = dryByTimer || props.card.items.some(i =>
    isValid(i) && !i.id.startsWith('switch.') && !i.id.startsWith('event.') &&
    ((i.id.startsWith('binary_sensor.') && /风干/.test(i.name) && i.value === 'on') ||
      (/(状态|模式|风干)/.test(i.name) && /风干中|正在风干/.test(i.display)))
  )
  let dryRemain = ''
  if (dryByTimer && dryTimeSensor) {
    const unit = (dryTimeSensor.unit || '').toLowerCase()
    if (unit === 's' || unit === 'sec' || unit === '秒' || /s$/i.test(dryTimeSensor.display)) {
      // Xiaomi MIoT spec tags humidifier dry-time as 's' while the hardware reports minutes (typically 1~30).
      const mins = dryTimeNum > 60 ? Math.ceil(dryTimeNum / 60) : Math.round(dryTimeNum)
      dryRemain = `${mins}分钟`
    } else if (unit === 'min' || unit === 'm' || unit === '分钟' || /min$/i.test(dryTimeSensor.display)) {
      dryRemain = `${Math.round(dryTimeNum)}分钟`
    } else {
      dryRemain = dryTimeSensor.display
    }
  }

  // Hero status word & tone
  let heroText = '已关机'
  let heroTone: 'off' | 'dry' | 'comfort' | 'wet' | 'drying' = 'off'
  if (drying) {
    heroText = '风干中'
    heroTone = 'drying'
  } else if (on) {
    if (curHum === null) {
      heroText = '加湿中'
      heroTone = 'comfort'
    } else if (curHum < 40) {
      heroText = '干燥'
      heroTone = 'dry'
    } else if (curHum <= 65) {
      heroText = '舒适'
      heroTone = 'comfort'
    } else {
      heroText = '潮湿'
      heroTone = 'wet'
    }
  }

  // Mode selector (humidifier.modes or fallback select.*)
  const modeSelect = !hum?.humidifier.modes.length
    ? props.card.items.find(i =>
        i.id.startsWith('select.') && i.choices.length > 0 && isValid(i) &&
        /(模式|档位|挡位)/.test(shortLabel(i.name)) &&
        !/(风干|干燥|灯光|指示灯|屏幕|亮度|提示音)/.test(shortLabel(i.name))
      )
    : undefined
  const modeOptions = hum?.humidifier.modes.length
    ? hum.humidifier.modes
    : (modeSelect?.choices ?? [])
  const currentMode = hum?.humidifier.modes.length
    ? (hum.humidifier.mode ?? '')
    : (modeSelect?.value ?? '')
  const setMode = (m: string) => {
    if (hum?.humidifier.modes.length) void controlHumidifier(hum.id, 'mode', m)
    else if (modeSelect) void toggle(modeSelect.id, m)
  }

  // Target humidity slider (humidifier.targetHumidity or fallback number.*)
  const targetNumItem = hum?.humidifier.targetHumidity === null || !hum
    ? props.card.items.find(i =>
        i.id.startsWith('number.') && !!i.range && isValid(i) &&
        /目标湿度|设定湿度|湿度/.test(shortLabel(i.name))
      )
    : undefined
  const target = hum && hum.humidifier.targetHumidity !== null
    ? {
        id: hum.id,
        value: hum.humidifier.targetHumidity,
        min: hum.humidifier.minHumidity,
        max: hum.humidifier.maxHumidity,
        step: 1,
        commit: (v: number) => {
          clearPreview(hum.id)
          void controlHumidifier(hum.id, 'humidity', v)
        }
      }
    : targetNumItem?.range
      ? {
          id: targetNumItem.id,
          value: Number(targetNumItem.value),
          min: targetNumItem.range.min,
          max: targetNumItem.range.max,
          step: targetNumItem.range.step,
          commit: (v: number) => { commitNumber(targetNumItem, v) }
        }
      : null

  const canPower = !!(hum || swPower)
  const powerLabel = drying ? '结束风干并关机' : on ? '关机' : '开机'
  const togglePower = () => {
    if (hum) void controlHumidifier(hum.id, (on || drying) ? 'turn_off' : 'turn_on')
    else if (swPower) void toggle(swPower.id)
  }

  return {
    on, drying, dryRemain, heroText, heroTone,
    curHum, waterText, waterIsPct,
    canPower, powerLabel, togglePower,
    modeOptions, currentMode, setMode,
    target
  }
})

function humModeLabel(m: string) {
  const key = m.toLowerCase().replace(/[\s-]+/g, '_')
  if (key === 'auto' || key === 'constant' || key === 'constant_humidity') return '恒湿'
  return labelFor(m)
}

function humModeIcon(m: string): 'drop' | 'moon' | 'wind' | 'spark' {
  const s = (m + ' ' + humModeLabel(m)).toLowerCase()
  if (/恒湿|auto|constant/.test(s)) return 'drop'
  if (/睡眠|静音|sleep|silent|quiet/.test(s)) return 'moon'
  if (/强力|强劲|高|turbo|boost|strong|high/.test(s)) return 'wind'
  return 'spark'
}

// Focused minimalist view for air purifiers (power, mode, wind speed, UV, light, ambient light only)
const isPurifier = computed(() =>
  !isHumidifier.value && (
    props.card.glyph === 'purifier' ||
    /净化|新风/.test(props.card.name) ||
    /\.airp\.|\.airfresh\./i.test(props.card.model)
  )
)

interface PurifierFeatureToggle {
  id: string
  kind: 'uv' | 'light' | 'ambient'
  label: string
  on: boolean
  run: () => void
}

interface PurifierFeatureSelect {
  id: string
  kind: 'uv' | 'light' | 'ambient'
  label: string
  value: string
  options: string[]
  choose: (opt: string) => void
}

const purifierView = computed(() => {
  if (!isPurifier.value) return null
  const fan = fanItem.value
  const swPower = !fan
    ? props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && (i.priority ?? 0) >= 5)
    : undefined
  const on = fan ? fan.fan.on : swPower ? swPower.value === 'on' : props.card.active

  // PM2.5 & air quality grade
  const pm25Item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'pm25' || /pm\s*2\.?5/i.test(i.name))
  )
  const pm25Num = pm25Item ? Number.parseFloat(pm25Item.value) : NaN
  const pm25Text = Number.isFinite(pm25Num) ? String(Math.round(pm25Num)) : ''

  const aqiItem = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'aqi' || /空气质量|空气等级|aqi/i.test(i.name)) &&
    !/(开关|报警|告警|模式|亮度|提示)/.test(i.name)
  )

  let grade = ''
  let tone: 'good' | 'ok' | 'warn' | 'bad' = 'good'
  if (Number.isFinite(pm25Num)) {
    if (pm25Num <= 35) { grade = '优'; tone = 'good' }
    else if (pm25Num <= 75) { grade = '良'; tone = 'ok' }
    else if (pm25Num <= 115) { grade = '轻度'; tone = 'warn' }
    else if (pm25Num <= 150) { grade = '中度'; tone = 'warn' }
    else { grade = '重度'; tone = 'bad' }
  } else if (aqiItem) {
    const n = Number.parseFloat(aqiItem.value)
    if (Number.isFinite(n)) {
      if (n <= 35) { grade = '优'; tone = 'good' }
      else if (n <= 75) { grade = '良'; tone = 'ok' }
      else if (n <= 115) { grade = '轻度'; tone = 'warn' }
      else if (n <= 150) { grade = '中度'; tone = 'warn' }
      else { grade = '重度'; tone = 'bad' }
    } else {
      grade = aqiItem.display
      tone = /重度|差/.test(grade) ? 'bad' : /轻度|中度/.test(grade) ? 'warn' : /良/.test(grade) ? 'ok' : 'good'
    }
  }

  // Filter life remaining (%)
  const filterItem = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    /(滤芯|滤网|过滤).*(寿命|剩余|百分比|比例|life|left|remain)/i.test(i.name) &&
    !/(时间|小时|天|hour|day|重置|复位)/i.test(i.name)
  )
  const filterNum = filterItem ? Number.parseFloat(filterItem.value) : NaN
  const filterPct = Number.isFinite(filterNum) ? Math.round(filterNum) : null

  // Secondary air metrics (prioritize PM10 & PM1.0 like Mi Home)
  const subMetrics: {label: string, value: string, unit: string}[] = []
  const pm10Item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'pm10' || /pm\s*10/i.test(i.name))
  )
  if (pm10Item) {
    const n = Number.parseFloat(pm10Item.value)
    subMetrics.push({label: 'PM10', value: Number.isFinite(n) ? String(Math.round(n)) : pm10Item.display, unit: Number.isFinite(n) ? (pm10Item.unit || 'μg/m³') : ''})
  }
  const pm1Item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'pm1' || /pm\s*1(?:\.0)?(?!\d)/i.test(i.name))
  )
  if (pm1Item) {
    const n = Number.parseFloat(pm1Item.value)
    subMetrics.push({label: 'PM1.0', value: Number.isFinite(n) ? String(Math.round(n)) : pm1Item.display, unit: Number.isFinite(n) ? (pm1Item.unit || 'μg/m³') : ''})
  }
  if (!subMetrics.length) {
    const tItem = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && (i.deviceClass === 'temperature' || ((i.unit === '°C' || i.unit === '℃') && /温度/.test(i.name))))
    const hItem = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && (i.deviceClass === 'humidity' || (i.unit === '%' && /湿度/.test(i.name))))
    if (tItem) {
      const n = Number.parseFloat(tItem.value)
      subMetrics.push({label: '温度', value: Number.isFinite(n) ? n.toFixed(1) : tItem.display, unit: Number.isFinite(n) ? '°C' : ''})
    }
    if (hItem) {
      const n = Number.parseFloat(hItem.value)
      subMetrics.push({label: '湿度', value: Number.isFinite(n) ? String(Math.round(n)) : hItem.display, unit: Number.isFinite(n) ? '%' : ''})
    }
  }

  // Mode selector (fan.presetModes or fallback select.*)
  const modeSelect = !fan?.fan.presetModes.length
    ? props.card.items.find(i =>
        i.id.startsWith('select.') && i.choices.length > 0 && isValid(i) &&
        /(工作模式|运行模式|净化模式|^模式$|模式$)/.test(shortLabel(i.name)) &&
        !/(风速|风量|档位|挡位|灯光|指示灯|氛围|屏幕|提示音|定时|干燥|滤芯)/.test(shortLabel(i.name))
      )
    : undefined
  const modeOptions = fan?.fan.presetModes.length
    ? fan.fan.presetModes
    : (modeSelect?.choices ?? [])
  const currentMode = fan?.fan.presetModes.length
    ? (fan.fan.presetMode ?? '')
    : (modeSelect?.value ?? '')
  const setMode = (m: string) => {
    if (fan?.fan.presetModes.length) void controlFan(fan.id, 'preset_mode', m)
    else if (modeSelect) void toggle(modeSelect.id, m)
  }

  // Wind speed control: discrete gears (1档..5档) or smooth slider
  type SpeedControl =
    | {kind: 'gears', options: {key: string, label: string, active: boolean}[], pick: (key: string) => void}
    | {kind: 'slider', id: string, value: number, min: number, max: number, step: number, unit: string, commit: (v: number) => void}

  let speed: SpeedControl | null = null
  const speedSelect = props.card.items.find(i =>
    i.id.startsWith('select.') && i.id !== modeSelect?.id && i.choices.length > 0 && isValid(i) &&
    /(风速|风量|风扇档位|风速档位|档位|挡位|风扇级别)/.test(shortLabel(i.name))
  )
  const speedNumber = !speedSelect
    ? props.card.items.find(i =>
        i.id.startsWith('number.') && !!i.range && isValid(i) &&
        /(风速|风量|档位|挡位|风扇级别|风扇转速)/.test(shortLabel(i.name))
      )
    : undefined

  const speedNumCount = speedNumber?.range ? Math.round((speedNumber.range.max - speedNumber.range.min) / speedNumber.range.step) : 0
  if (speedSelect) {
    speed = {
      kind: 'gears',
      options: speedSelect.choices.map(opt => ({
        key: opt,
        label: /^\d+$/.test(opt.trim()) ? `${opt.trim()}档` : labelFor(opt),
        active: speedSelect.value === opt
      })),
      pick: (opt) => { void toggle(speedSelect.id, opt) }
    }
  } else if (speedNumber?.range && speedNumCount >= 1 && speedNumCount <= 6) {
    const r = speedNumber.range
    const cur = Number(speedNumber.value)
    const opts: {key: string, label: string, active: boolean}[] = []
    for (let idx = 0; idx <= speedNumCount; idx++) {
      const val = Number((r.min + idx * r.step).toFixed(4))
      if (val === 0 && r.min === 0 && speedNumCount >= 3) continue
      opts.push({
        key: String(val),
        label: !r.unit || r.unit === '档' ? `${val}档` : `${val}${r.unit}`,
        active: cur === val
      })
    }
    speed = {
      kind: 'gears',
      options: opts,
      pick: (k) => { void setNumberValue(speedNumber.id, Number(k)) }
    }
  } else if (fan?.fan.canSpeed) {
    const step = fan.fan.step || 1
    const levels = step >= 15 ? Math.round(100 / step) : 0
    if (levels >= 2 && levels <= 6) {
      const curPct = fan.fan.percentage ?? 0
      const opts = Array.from({length: levels}, (_, idx) => {
        const pct = Math.min(100, Math.round((idx + 1) * step))
        return {
          key: String(pct),
          label: `${idx + 1}档`,
          active: on && curPct > 0 && Math.abs(curPct - pct) <= step / 2
        }
      })
      speed = {
        kind: 'gears',
        options: opts,
        pick: (k) => { void controlFan(fan.id, 'percentage', Number(k)) }
      }
    } else {
      speed = {
        kind: 'slider',
        id: fan.id,
        value: fan.fan.percentage ?? 0,
        min: 0,
        max: 100,
        step,
        unit: '%',
        commit: (v) => {
          clearPreview(fan.id)
          void controlFan(fan.id, 'percentage', v)
        }
      }
    }
  } else if (speedNumber?.range) {
    const r = speedNumber.range
    speed = {
      kind: 'slider',
      id: speedNumber.id,
      value: Number(speedNumber.value),
      min: r.min,
      max: r.max,
      step: r.step,
      unit: r.unit,
      commit: (v) => { commitNumber(speedNumber, v) }
    }
  }

  // Whitelisted basic extras ONLY: UV, 灯光, 氛围灯
  const featureToggles: PurifierFeatureToggle[] = []
  const featureSelects: PurifierFeatureSelect[] = []
  const seenKinds = new Set<string>()
  const classifyExtra = (rawName: string): {kind: 'uv' | 'light' | 'ambient', label: string} | null => {
    const s = shortLabel(rawName).replace(/^\*+\s*/, '').trim()
    if (/(uv|紫外|除菌|杀菌|负离子|等离子)/i.test(s)) {
      const label = /uv|紫外/i.test(s) ? 'UV' : /负离子|等离子/.test(s) ? '负离子' : '除菌'
      return {kind: 'uv', label}
    }
    if (/(氛围灯|环境灯|夜灯|彩灯)/i.test(s)) {
      return {kind: 'ambient', label: '氛围灯'}
    }
    if (/(^灯光$|灯光开关|灯光\s*开关|指示灯|屏幕灯|显示灯|显示屏|面板灯|屏显|屏幕亮度|灯光亮度|屏幕开关)/i.test(s)) {
      return {kind: 'light', label: '灯光'}
    }
    return null
  }

  for (const item of props.card.items) {
    if (item.id === swPower?.id || item.id === modeSelect?.id || item.id === speedSelect?.id) continue
    const hit = classifyExtra(item.name)
    if (!hit) continue
    if ((item.id.startsWith('switch.') || item.id.startsWith('light.')) && item.toggle) {
      if (seenKinds.has('t:' + hit.kind + ':' + hit.label)) continue
      seenKinds.add('t:' + hit.kind + ':' + hit.label)
      featureToggles.push({
        id: item.id,
        kind: hit.kind,
        label: hit.label,
        on: item.value === 'on',
        run: () => { void toggle(item.id) }
      })
    } else if (item.id.startsWith('select.') && item.choices.length > 0 && isValid(item)) {
      if (seenKinds.has('s:' + hit.kind + ':' + hit.label)) continue
      seenKinds.add('s:' + hit.kind + ':' + hit.label)
      featureSelects.push({
        id: item.id,
        kind: hit.kind,
        label: hit.label,
        value: item.value,
        options: item.choices,
        choose: (opt) => { void toggle(item.id, opt) }
      })
    }
  }
  const orderRank = {uv: 0, light: 1, ambient: 2} as const
  featureToggles.sort((a, b) => orderRank[a.kind] - orderRank[b.kind])
  featureSelects.sort((a, b) => orderRank[a.kind] - orderRank[b.kind])

  const canPower = !!(fan || swPower)
  const togglePower = () => {
    if (fan) void controlFan(fan.id, on ? 'turn_off' : 'turn_on')
    else if (swPower) void toggle(swPower.id)
  }

  return {
    on, pm25Text, grade, tone, filterPct, subMetrics,
    canPower, togglePower,
    modeOptions, currentMode, setMode,
    speed, featureToggles, featureSelects
  }
})

function purModeIcon(m: string): 'hand' | 'auto' | 'moon' | 'wind' {
  const s = (m + ' ' + labelFor(m)).toLowerCase()
  if (/手动|最爱|manual|favorite/.test(s)) return 'hand'
  if (/自动|智能|auto|smart/.test(s)) return 'auto'
  if (/睡眠|静音|sleep|silent|quiet/.test(s)) return 'moon'
  return 'wind'
}

// Focused minimalist view for TVs / speakers (status, volume, power, play/pause, mute/volume only)
const isMedia = computed(() =>
  !isHumidifier.value && !isPurifier.value && (
    props.card.applianceType === 'media' || !!mediaItem.value
  )
)

const mediaView = computed(() => {
  if (!isMedia.value) return null
  const mp = mediaItem.value
  const swPower = !mp
    ? props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && (i.priority ?? 0) >= 5)
    : undefined
  const m = mp?.media
  const state = m?.state ?? (swPower ? (swPower.value === 'on' ? 'on' : 'off') : 'unknown')
  const on = !['off', 'standby', 'unavailable', 'unknown'].includes(state)
  const speakerStandby = props.card.items.some(i => isValid(i) && /(是否为音箱模式|音箱模式$)/.test(shortLabel(i.name)) && i.value === 'on')
  const sleepStandby = props.card.items.some(i => isValid(i) && /睡眠模式/.test(shortLabel(i.name)) && i.value === 'on')
  const standby = speakerStandby || sleepStandby
  const playing = state === 'playing' && !standby
  const statusText = speakerStandby
    ? '音箱待机'
    : sleepStandby
      ? '睡眠待机'
      : mp
        ? (mp.display || (on ? '已开启' : '已关机'))
        : (on ? '已开启' : '已关机')
  const standbyNote = speakerStandby ? '熄屏小爱语音待机中' : sleepStandby ? '设备睡眠中' : ''
  const title = !standby && m?.title && m.title !== props.card.name ? m.title : ''

  const canPower = !!(
    (m && (on ? m.canTurnOff : m.canTurnOn)) ||
    (!m && swPower)
  )
  const togglePower = () => {
    if (mp && m) void controlMedia(mp.id, on ? 'turn_off' : 'turn_on')
    else if (swPower) void toggle(swPower.id)
  }

  const fallbackPlayBtn = !(m && (m.canPlay || m.canPause))
    ? props.card.items.find(i =>
        i.id.startsWith('button.') && i.pressable &&
        /播放.?暂停|暂停|播放/.test(shortLabel(i.name))
      )
    : undefined

  const canPlayPause = !!(m && (m.canPlay || m.canPause)) || !!fallbackPlayBtn
  const playPause = () => {
    if (mp && m && (m.canPlay || m.canPause)) void controlMedia(mp.id, 'media_play_pause')
    else if (fallbackPlayBtn) void pressButton(fallbackPlayBtn.id)
  }

  const canPrev = !!(mp && m?.canPrev)
  const canNext = !!(mp && m?.canNext)
  const prev = () => { if (mp) void controlMedia(mp.id, 'media_previous_track') }
  const next = () => { if (mp) void controlMedia(mp.id, 'media_next_track') }

  const canVolume = !!(mp && m?.canVolume && m.volume !== null)
  const volume = m?.volume ?? null
  const canMute = !!(mp && m?.canMute)
  const muted = !!m?.muted
  const setVolume = (v: number) => {
    if (!mp) return
    clearPreview(mp.id)
    void controlMedia(mp.id, 'volume_set', Math.max(0, Math.min(100, Math.round(v))))
  }
  const toggleMute = () => {
    if (mp && m?.canMute) void controlMedia(mp.id, 'volume_mute', !muted)
  }

  return {
    id: mp?.id ?? props.card.id,
    on, standby, playing, statusText, standbyNote, title,
    canPower, togglePower,
    canPlayPause, playPause, canPrev, canNext, prev, next,
    canVolume, volume, canMute, muted, setVolume, toggleMute
  }
})

// Whitelisted switch / button / select / number entities
const powerSwitch = computed(() => {
  if (hasPrimaryDomain.value) return undefined
  return props.card.items.find(i =>
    i.id.startsWith('switch.') && i.toggle &&
    /(开关机|电源|总开关|开机|开关状态|^开关$)/.test(shortLabel(i.name))
  )
})

const featureSwitches = computed(() =>
  props.card.items.filter(i => i.id.startsWith('switch.') && i.toggle && i.id !== powerSwitch.value?.id)
)

const actionButtons = computed(() =>
  props.card.items.filter(i => i.id.startsWith('button.') && i.pressable)
)

const selectItems = computed(() =>
  props.card.items.filter(i => i.id.startsWith('select.') && i.choices.length > 0 && isValid(i))
)

const numberItems = computed(() =>
  props.card.items.filter(i => i.id.startsWith('number.') && !!i.range && isValid(i))
)

// Hero metrics tailored per applianceType (all read dynamically from live HA entities)
const heroMetrics = computed(() => {
  const metrics: {label: string, value: string, highlight?: boolean}[] = []
  const seen = new Set<string>()
  const add = (label: string, value: string, highlight = false) => {
    if (!value || value === '未知' || value === '不可用' || seen.has(label)) return
    seen.add(label)
    metrics.push({label, value, highlight})
  }
  const findSensor = (re: RegExp) =>
    props.card.items.find(i => !i.id.startsWith('event.') && !i.id.startsWith('button.') && re.test(shortLabel(i.name)) && isValid(i))

  if (climateItem.value) {
    const c = climateItem.value.climate
    add('模式', climateItem.value.display, c.hvacMode !== 'off')
    if (c.currentTemp !== null) add('当前温度', `${c.currentTemp}°C`)
    if (c.targetTemp !== null) add('目标温度', `${c.targetTemp}°C`, c.hvacMode !== 'off')
  }
  if (waterHeaterItem.value) {
    const w = waterHeaterItem.value.waterHeater
    add('状态', waterHeaterItem.value.display, w.mode !== 'off')
    if (w.currentTemp !== null) add('当前水温', `${w.currentTemp}°C`)
    if (w.targetTemp !== null) add('目标温度', `${w.targetTemp}°C`, w.mode !== 'off')
  }
  if (fanItem.value) {
    const f = fanItem.value.fan
    add('状态', f.on ? '运行中' : '已关闭', f.on)
    if (f.percentage !== null) add('风速', `${f.percentage}%`, f.on)
    if (f.presetMode) add('模式', labelFor(f.presetMode))
  }
  if (humidifierItem.value) {
    const h = humidifierItem.value.humidifier
    add('状态', h.on ? '运行中' : '已关闭', h.on)
    if (h.currentHumidity !== null) add('当前湿度', `${h.currentHumidity}%`)
    if (h.targetHumidity !== null) add('目标湿度', `${h.targetHumidity}%`, h.on)
  }
  if (coverItem.value) {
    const cv = coverItem.value.cover
    add('状态', coverItem.value.display, cv.state === 'open')
    if (cv.position !== null) add('开合度', `${cv.position}%`)
  }
  if (mediaItem.value) {
    const m = mediaItem.value.media
    add('状态', mediaItem.value.display, m.state === 'playing' || m.state === 'on')
    if (m.volume !== null) add('音量', `${m.volume}%`)
  }

  const t = props.card.applianceType
  if (t === 'fridge') {
    for (const [label, re] of [
      ['冷藏室', /冷藏.*显示温度|冷藏.*当前温度|冷藏室温度|冷藏.*设定温度/],
      ['冷冻室', /冷冻.*显示温度|冷冻.*当前温度|冷冻室温度|冷冻.*设定温度/],
      ['变温室', /变温.*显示温度|变温.*温度|珍品.*温度/]
    ] as const) {
      const hit = findSensor(re)
      if (hit) add(label, hit.display)
    }
  } else if (t === 'water_heater') {
    const cur = findSensor(/当前温度|当前水温|实时水温|出水温度/)
    const tgt = findSensor(/目标温度|设定温度/)
    const st = findSensor(/加热状态|运行状态|工作状态|开关机状态/)
    if (cur) add('当前水温', cur.display)
    if (tgt) add('目标温度', tgt.display, props.card.active)
    if (st) add('状态', st.display, props.card.active)
  } else if (t === 'kettle') {
    const temp = findSensor(/当前温度|当前水温|实时温度|水温/)
    const keep = findSensor(/保温温度|目标温度|设定温度/)
    const st = findSensor(/工作状态|运行状态|状态$/)
    if (temp) add('当前水温', temp.display, props.card.active)
    if (keep) add('保温温度', keep.display)
    if (st) add('状态', st.display, props.card.active)
  } else if (t === 'cooker') {
    const st = findSensor(/工作状态|运行状态|烹饪状态|状态$/)
    const rem = findSensor(/剩余时间|剩余时长/)
    const mode = findSensor(/模式|菜单|功能/)
    const temp = findSensor(/温度/)
    if (st) add('状态', st.display, props.card.active)
    if (rem) add('剩余时间', rem.display)
    if (mode) add('模式', mode.display)
    else if (temp) add('温度', temp.display)
  } else if (t === 'washer' || t === 'dryer') {
    const st = findSensor(/运行状态|工作状态|阶段|状态$/)
    const rem = findSensor(/剩余时间|剩余时长/)
    const prog = findSensor(/干燥程序|洗涤程序|烘干程序|程序/)
    if (st) add('运行状态', st.display, props.card.active)
    if (rem) add('剩余时间', rem.display)
    if (prog) add(t === 'dryer' ? '干燥程序' : '洗涤程序', prog.display)
  } else if (t === 'hood') {
    const pwr = findSensor(/开关机状态/)
    const mode = findSensor(/工作模式/)
    const light = findSensor(/照明状态/)
    if (pwr) add('电源', pwr.display, pwr.value === 'on')
    if (mode) add('工作模式', mode.display)
    if (light) add('照明', light.display, light.value === 'on')
  } else if (t === 'fan' && metrics.length < 3) {
    const pm = findSensor(/PM2\.5|空气质量|湿度|温度/)
    const life = findSensor(/滤芯/)
    if (pm) add(shortLabel(pm.name), pm.display)
    if (life) add('滤芯', life.display)
  }

  return metrics.slice(0, 3)
})

// Local drag previews for smooth sliders (keyed by entity id)
const previews = ref<Record<string, number>>({})
function liveNum(id: string, fallback: number) {
  return previews.value[id] ?? fallback
}
function sliderRatio(val: number, min: number, max: number) {
  if (max <= min) return 0
  return Math.max(0, Math.min(1, (val - min) / (max - min)))
}
function onRangeInput(id: string, event: Event) {
  const val = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(val)) previews.value = {...previews.value, [id]: val}
}
function clearPreview(id: string) {
  if (!(id in previews.value)) return
  const next = {...previews.value}
  delete next[id]
  previews.value = next
}

function commitNumber(item: Item, val: number) {
  clearPreview(item.id)
  void setNumberValue(item.id, val)
}

function stepNumber(item: Item, delta: number) {
  if (!item.range || locked.value) return
  const cur = Number(item.value)
  const base = Number.isFinite(cur) ? cur : item.range.min
  const next = Math.max(item.range.min, Math.min(item.range.max, Number((base + delta * item.range.step).toFixed(4))))
  void setNumberValue(item.id, next)
}

function chooseSelect(event: Event, item: Item) {
  const select = event.target as HTMLSelectElement
  const next = select.value
  select.value = item.value
  if (next && next !== item.value) void toggle(item.id, next)
}

// Read-only key sensors (not already controlled)
const controlledIds = computed(() => new Set([
  climateItem.value?.id,
  waterHeaterItem.value?.id,
  fanItem.value?.id,
  humidifierItem.value?.id,
  coverItem.value?.id,
  mediaItem.value?.id,
  powerSwitch.value?.id,
  ...featureSwitches.value.map(i => i.id),
  ...actionButtons.value.map(i => i.id),
  ...selectItems.value.map(i => i.id),
  ...numberItems.value.map(i => i.id)
].filter(Boolean) as string[]))

const keySensors = computed(() =>
  props.card.items.filter(i => {
    if (controlledIds.value.has(i.id) || !isValid(i)) return false
    if (i.id.startsWith('event.') || i.id.startsWith('button.') || i.id.startsWith('switch.')) return false
    const label = shortLabel(i.name)
    if (/(固件|版本|IP|MAC|SSID|RSSI|错误码|代码|型号|ID$)/i.test(label)) return false
    return /(温度|水温|湿度|剩余|时间|时长|状态|程序|模式|阶段|水位|水量|电量|滤芯|PM2|功率|功耗|门|故障|异常|转速|风速|烘干|保温)/.test(label)
  }).slice(0, 8)
)

const hasAnyControls = computed(() =>
  hasPrimaryDomain.value || !!powerSwitch.value || featureSwitches.value.length > 0 ||
  actionButtons.value.length > 0 || selectItems.value.length > 0 || numberItems.value.length > 0
)

// Searchable full raw entities
const entityFilter = ref('')
const filteredItems = computed(() => {
  const q = entityFilter.value.trim().toLowerCase()
  if (!q) return props.card.items
  return props.card.items.filter(i =>
    i.name.toLowerCase().includes(q) || i.display.toLowerCase().includes(q)
  )
})
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box appliance-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>

        <!-- Header -->
        <div class="a-head">
          <span class="a-icon">
            <DeviceGlyph :kind="card.glyph" :active="card.active"/>
          </span>
          <div class="a-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭设备面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Focused Minimalist Humidifier View (Power, Mode, Target Humidity Only) -->
      <template v-if="isHumidifier && humidifierView">
        <section class="hum-hero" :class="humidifierView.heroTone">
          <div class="hum-status-word">{{online ? humidifierView.heroText : '未连接'}}</div>
          <div v-if="online && humidifierView.dryRemain" class="hum-sub-time">
            <Clock :size="13" :stroke-width="2"/>
            <span>{{humidifierView.dryRemain}}后关闭</span>
          </div>
          <div v-if="online && (humidifierView.curHum !== null || humidifierView.waterText !== null)" class="hum-stats">
            <div v-if="humidifierView.curHum !== null" class="hum-stat">
              <b>{{humidifierView.curHum}}</b>
              <small>湿度(%)</small>
            </div>
            <span v-if="humidifierView.curHum !== null && humidifierView.waterText !== null" class="hum-divider" aria-hidden="true"></span>
            <div v-if="humidifierView.waterText !== null" class="hum-stat">
              <b>{{humidifierView.waterText}}</b>
              <small>{{humidifierView.waterIsPct ? '剩余水量(%)' : '水箱水量'}}</small>
            </div>
          </div>
        </section>

        <button
          v-if="humidifierView.canPower"
          type="button"
          class="hum-power-card"
          :class="{on: humidifierView.on || humidifierView.drying}"
          :disabled="locked"
          @click="humidifierView.togglePower()"
        >
          <span class="hum-power-circle" :class="{on: humidifierView.on || humidifierView.drying}">
            <Power :size="20" :stroke-width="2.2"/>
          </span>
          <b>{{humidifierView.powerLabel}}</b>
        </button>

        <section v-if="humidifierView.modeOptions.length" class="hum-card">
          <div
            class="hum-modes"
            :style="{gridTemplateColumns: `repeat(${Math.min(4, humidifierView.modeOptions.length)}, minmax(0, 1fr))`}"
          >
            <button
              v-for="m in humidifierView.modeOptions"
              :key="m"
              type="button"
              class="hum-mode-btn"
              :class="{active: humidifierView.currentMode === m, muted: !humidifierView.on || humidifierView.drying}"
              :disabled="locked"
              @click="humidifierView.setMode(m)"
            >
              <span class="hum-mode-circle">
                <Droplets v-if="humModeIcon(m) === 'drop'" :size="20" :stroke-width="2"/>
                <Moon v-else-if="humModeIcon(m) === 'moon'" :size="20" :stroke-width="2"/>
                <Wind v-else-if="humModeIcon(m) === 'wind'" :size="20" :stroke-width="2"/>
                <Sparkles v-else :size="19" :stroke-width="2"/>
              </span>
              <span>{{humModeLabel(m)}}</span>
            </button>
          </div>
        </section>

        <section v-if="humidifierView.target" class="hum-card">
          <div class="hum-target-head">
            <span>目标湿度</span>
            <span class="hum-sep">|</span>
            <b>{{liveNum(humidifierView.target.id, humidifierView.target.value)}}%</b>
          </div>
          <div class="hum-slider-wrap" data-no-sheet-dismiss>
            <div class="hum-pill-slider" :class="{disabled: locked, off: !humidifierView.on || humidifierView.drying}">
              <div
                class="hum-pill-track"
                :style="{'--ratio': String(sliderRatio(liveNum(humidifierView.target.id, humidifierView.target.value), humidifierView.target.min, humidifierView.target.max))}"
              >
                <div class="hum-pill-fill"></div>
                <span class="hum-bound left">{{humidifierView.target.min}}</span>
                <span class="hum-bound right">{{humidifierView.target.max}}</span>
                <div class="hum-pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                :min="humidifierView.target.min"
                :max="humidifierView.target.max"
                :step="humidifierView.target.step"
                :value="liveNum(humidifierView.target.id, humidifierView.target.value)"
                :disabled="locked"
                aria-label="目标湿度"
                @input="onRangeInput(humidifierView.target.id, $event)"
                @change="humidifierView.target.commit(Number(($event.target as HTMLInputElement).value))"
              >
            </div>
          </div>
        </section>
      </template>

      <!-- Focused Minimalist Air Purifier View (Power, Mode, Speed, UV, Light, Ambient Light Only) -->
      <template v-else-if="isPurifier && purifierView">
        <section class="pur-hero" :class="purifierView.tone">
          <div class="pur-ring-wrap">
            <svg class="pur-ring-svg" viewBox="0 0 220 220" aria-hidden="true">
              <circle cx="110" cy="110" r="92" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="1.3"/>
              <ellipse cx="110" cy="110" rx="95" ry="88" transform="rotate(15 110 110)" fill="none" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.2"/>
              <ellipse cx="110" cy="110" rx="95" ry="88" transform="rotate(45 110 110)" fill="none" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.2"/>
              <ellipse cx="110" cy="110" rx="95" ry="88" transform="rotate(75 110 110)" fill="none" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.2"/>
              <ellipse cx="110" cy="110" rx="95" ry="88" transform="rotate(105 110 110)" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.2"/>
              <ellipse cx="110" cy="110" rx="95" ry="88" transform="rotate(135 110 110)" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.2"/>
              <ellipse cx="110" cy="110" rx="95" ry="88" transform="rotate(165 110 110)" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.2"/>
            </svg>
            <div class="pur-ring-inner">
              <span v-if="online && purifierView.pm25Text" class="pur-eyebrow">PM2.5</span>
              <strong class="pur-big-val">{{online ? (purifierView.pm25Text || purifierView.grade || (purifierView.on ? '净化中' : '已关闭')) : '未连接'}}</strong>
              <span v-if="online && purifierView.grade && purifierView.pm25Text" class="pur-grade">室内空气：{{purifierView.grade}}</span>
              <small v-if="online && purifierView.filterPct !== null" class="pur-filter" :class="{low: purifierView.filterPct <= 15}">
                滤芯还剩 {{purifierView.filterPct}}%
              </small>
            </div>
          </div>

          <div v-if="online && purifierView.subMetrics.length" class="pur-sub-grid" :style="{gridTemplateColumns: `repeat(${purifierView.subMetrics.length}, minmax(0, 1fr))`}">
            <div v-for="m in purifierView.subMetrics" :key="m.label" class="pur-sub-item">
              <small>{{m.label}}</small>
              <div><b>{{m.value}}</b><span v-if="m.unit">{{m.unit}}</span></div>
            </div>
          </div>
        </section>

        <button
          v-if="purifierView.canPower"
          type="button"
          class="pur-power-card"
          :class="{on: purifierView.on}"
          :disabled="locked"
          @click="purifierView.togglePower()"
        >
          <span class="pur-power-copy">
            <b>{{purifierView.on ? '关闭' : '开启'}}</b>
            <small>{{purifierView.on ? '正在净化' : '已关机'}}</small>
          </span>
          <span class="pur-power-circle" :class="{on: purifierView.on}">
            <Power :size="20" :stroke-width="2.2"/>
          </span>
        </button>

        <section v-if="purifierView.modeOptions.length" class="hum-card">
          <div
            class="hum-modes"
            :style="{gridTemplateColumns: `repeat(${Math.min(4, purifierView.modeOptions.length)}, minmax(0, 1fr))`}"
          >
            <button
              v-for="m in purifierView.modeOptions"
              :key="m"
              type="button"
              class="hum-mode-btn"
              :class="{active: purifierView.currentMode === m, muted: !purifierView.on}"
              :disabled="locked"
              @click="purifierView.setMode(m)"
            >
              <span class="hum-mode-circle">
                <Hand v-if="purModeIcon(m) === 'hand'" :size="19" :stroke-width="2"/>
                <span v-else-if="purModeIcon(m) === 'auto'" class="auto-badge">A</span>
                <Moon v-else-if="purModeIcon(m) === 'moon'" :size="19" :stroke-width="2"/>
                <Wind v-else :size="19" :stroke-width="2"/>
              </span>
              <span>{{labelFor(m)}}</span>
            </button>
          </div>
        </section>

        <section v-if="purifierView.speed" class="hum-card">
          <div class="pur-sec-head">
            <span class="pur-sec-title"><Fan :size="16" :stroke-width="2"/>风速</span>
            <b v-if="purifierView.speed.kind === 'slider'" class="pur-sec-val">
              {{liveNum(purifierView.speed.id, purifierView.speed.value)}}{{purifierView.speed.unit}}
            </b>
          </div>

          <div v-if="purifierView.speed.kind === 'gears'" class="pur-gears">
            <button
              v-for="g in purifierView.speed.options"
              :key="g.key"
              type="button"
              class="pur-gear-btn"
              :class="{active: g.active}"
              :disabled="locked"
              @click="purifierView.speed.pick(g.key)"
            >{{g.label}}</button>
          </div>

          <div v-else class="hum-slider-wrap" data-no-sheet-dismiss>
            <div class="hum-pill-slider" :class="{disabled: locked, off: !purifierView.on}">
              <div
                class="hum-pill-track"
                :style="{'--ratio': String(sliderRatio(liveNum(purifierView.speed.id, purifierView.speed.value), purifierView.speed.min, purifierView.speed.max))}"
              >
                <div class="hum-pill-fill"></div>
                <span class="hum-bound left">{{purifierView.speed.min}}</span>
                <span class="hum-bound right">{{purifierView.speed.max}}</span>
                <div class="hum-pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                :min="purifierView.speed.min"
                :max="purifierView.speed.max"
                :step="purifierView.speed.step"
                :value="liveNum(purifierView.speed.id, purifierView.speed.value)"
                :disabled="locked"
                aria-label="风速"
                @input="onRangeInput(purifierView.speed.id, $event)"
                @change="purifierView.speed.commit(Number(($event.target as HTMLInputElement).value))"
              >
            </div>
          </div>
        </section>

        <section v-if="purifierView.featureToggles.length || purifierView.featureSelects.length" class="pur-extras">
          <div v-for="sw in purifierView.featureToggles" :key="sw.id" class="pur-extra-row">
            <span class="pur-extra-icon" :class="sw.kind" aria-hidden="true">
              <span v-if="sw.kind === 'uv'" class="uv-glyph">UV</span>
              <Lightbulb v-else-if="sw.kind === 'light'" :size="17" :stroke-width="2"/>
              <Sun v-else :size="17" :stroke-width="2"/>
            </span>
            <span class="pur-extra-label">{{sw.label}}</span>
            <input
              class="pur-switch"
              type="checkbox"
              :checked="sw.on"
              :disabled="locked"
              :aria-label="sw.label"
              @change="sw.run()"
            >
          </div>

          <div v-for="sel in purifierView.featureSelects" :key="sel.id" class="pur-extra-sel">
            <div class="pur-extra-sel-head">
              <span class="pur-extra-icon" :class="sel.kind" aria-hidden="true">
                <span v-if="sel.kind === 'uv'" class="uv-glyph">UV</span>
                <Lightbulb v-else-if="sel.kind === 'light'" :size="17" :stroke-width="2"/>
                <Sun v-else :size="17" :stroke-width="2"/>
              </span>
              <span class="pur-extra-label">{{sel.label}}</span>
            </div>
            <div class="pur-sel-pills">
              <button
                v-for="opt in sel.options"
                :key="opt"
                type="button"
                class="pur-sel-pill"
                :class="{active: sel.value === opt}"
                :disabled="locked"
                @click="sel.choose(opt)"
              >{{labelFor(opt)}}</button>
            </div>
          </div>
        </section>
      </template>

      <!-- Focused Minimalist Media View (TV / Speaker: Status, Power, Play/Pause, Volume Only) -->
      <template v-else-if="isMedia && mediaView">
        <section class="media-hero" :class="{on: mediaView.on && !mediaView.standby, playing: mediaView.playing}">
          <div class="media-status-word">{{online ? mediaView.statusText : '未连接'}}</div>
          <p v-if="online && (mediaView.standbyNote || mediaView.title)" class="media-title">{{mediaView.standbyNote || mediaView.title}}</p>
          <div v-if="online && mediaView.volume !== null" class="media-vol-badge">
            <VolumeX v-if="mediaView.muted" :size="14" :stroke-width="2.1"/>
            <Volume2 v-else :size="14" :stroke-width="2.1"/>
            <span>{{mediaView.muted ? '已静音' : `音量 ${liveNum(mediaView.id, mediaView.volume)}%`}}</span>
          </div>
        </section>

        <button
          v-if="mediaView.canPower"
          type="button"
          class="pur-power-card"
          :class="{on: mediaView.on}"
          :disabled="locked"
          @click="mediaView.togglePower()"
        >
          <span class="pur-power-copy">
            <b>{{mediaView.on ? '关机' : '开机'}}</b>
            <small>{{mediaView.statusText}}</small>
          </span>
          <span class="pur-power-circle" :class="{on: mediaView.on}">
            <Power :size="20" :stroke-width="2.2"/>
          </span>
        </button>

        <section v-if="mediaView.canPlayPause || mediaView.canPrev || mediaView.canNext" class="hum-card">
          <div class="media-transport" :class="{single: !mediaView.canPrev && !mediaView.canNext}">
            <button
              v-if="mediaView.canPrev"
              type="button"
              class="media-side-btn"
              :disabled="locked"
              aria-label="上一个"
              @click="mediaView.prev()"
            ><SkipBack :size="18"/></button>
            <button
              v-if="mediaView.canPlayPause"
              type="button"
              class="media-play-btn"
              :class="{playing: mediaView.playing}"
              :disabled="locked"
              @click="mediaView.playPause()"
            >
              <Pause v-if="mediaView.playing" :size="18"/>
              <Play v-else :size="18" fill="currentColor"/>
              <span>{{mediaView.playing ? '暂停' : '播放'}}</span>
            </button>
            <button
              v-if="mediaView.canNext"
              type="button"
              class="media-side-btn"
              :disabled="locked"
              aria-label="下一个"
              @click="mediaView.next()"
            ><SkipForward :size="18"/></button>
          </div>
        </section>

        <section v-if="mediaView.canVolume && mediaView.volume !== null" class="hum-card">
          <div class="media-vol-head">
            <div class="hum-target-head media-vol-title">
              <span>音量</span>
              <span class="hum-sep">|</span>
              <b>{{mediaView.muted ? '静音' : liveNum(mediaView.id, mediaView.volume) + '%'}}</b>
            </div>
            <div class="media-vol-btns">
              <button
                v-if="mediaView.canMute"
                type="button"
                class="vol-mini-btn"
                :class="{active: mediaView.muted}"
                :disabled="locked"
                :aria-label="mediaView.muted ? '取消静音' : '静音'"
                @click="mediaView.toggleMute()"
              >
                <VolumeX v-if="mediaView.muted" :size="15"/>
                <Volume2 v-else :size="15"/>
              </button>
              <button
                type="button"
                class="vol-mini-btn"
                :disabled="locked || mediaView.volume <= 0"
                aria-label="减小音量"
                @click="mediaView.setVolume(mediaView.volume - 1)"
              ><Minus :size="15"/></button>
              <button
                type="button"
                class="vol-mini-btn"
                :disabled="locked || mediaView.volume >= 100"
                aria-label="增大音量"
                @click="mediaView.setVolume(mediaView.volume + 1)"
              ><Plus :size="15"/></button>
            </div>
          </div>

          <div class="hum-slider-wrap" data-no-sheet-dismiss>
            <div class="hum-pill-slider" :class="{disabled: locked, off: !mediaView.on || mediaView.muted}">
              <div
                class="hum-pill-track"
                :style="{'--ratio': String(sliderRatio(liveNum(mediaView.id, mediaView.volume), 0, 100))}"
              >
                <div class="hum-pill-fill"></div>
                <span class="hum-bound left">0</span>
                <span class="hum-bound right">100</span>
                <div class="hum-pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                min="0"
                max="100"
                step="1"
                :value="liveNum(mediaView.id, mediaView.volume)"
                :disabled="locked"
                aria-label="音量"
                @input="onRangeInput(mediaView.id, $event)"
                @change="mediaView.setVolume(Number(($event.target as HTMLInputElement).value))"
              >
            </div>
          </div>
        </section>
      </template>

      <template v-else>
      <!-- Live Metrics Hero -->
      <section v-if="online && heroMetrics.length" class="hero-metrics" :class="{active: card.active}" :style="{gridTemplateColumns: `repeat(${heroMetrics.length}, minmax(0, 1fr))`}">
        <div v-for="m in heroMetrics" :key="m.label" class="metric-tile" :class="{lit: m.highlight}">
          <small>{{m.label}}</small>
          <b>{{m.value}}</b>
        </div>
      </section>

      <!-- 1. Climate Control (AC / Bath Heater / Heater) -->
      <section v-if="climateItem" class="block-card">
        <div class="ctrl-top">
          <div class="ctrl-title">
            <b>{{shortLabel(climateItem.name)}}</b>
            <small>{{climateItem.display}}</small>
          </div>
          <button
            v-if="climateItem.climate.canTurnOn || climateItem.climate.canTurnOff"
            type="button"
            class="power-pill"
            :class="{on: climateItem.climate.hvacMode !== 'off'}"
            :disabled="locked"
            @click="controlClimate(climateItem.id, climateItem.climate.hvacMode === 'off' ? 'turn_on' : 'turn_off')"
          >
            <Power :size="14" :stroke-width="2.3"/>
            <span>{{climateItem.climate.hvacMode === 'off' ? '开启' : '关闭'}}</span>
          </button>
        </div>

        <div v-if="climateItem.climate.canTargetTemp && climateItem.climate.targetTemp !== null" class="stepper-box">
          <div class="param-head">
            <span>目标温度</span>
            <b>{{liveNum(climateItem.id, climateItem.climate.targetTemp)}}°C</b>
          </div>
          <div class="stepper-row" data-no-sheet-dismiss>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || climateItem.climate.targetTemp <= climateItem.climate.minTemp"
              aria-label="降低温度"
              @click="controlClimate(climateItem.id, 'temperature', Math.max(climateItem.climate.minTemp, climateItem.climate.targetTemp - climateItem.climate.step))"
            ><Minus :size="16"/></button>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(sliderRatio(liveNum(climateItem.id, climateItem.climate.targetTemp), climateItem.climate.minTemp, climateItem.climate.maxTemp))}">
                <div class="pill-fill"></div>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                :min="climateItem.climate.minTemp"
                :max="climateItem.climate.maxTemp"
                :step="climateItem.climate.step"
                :value="liveNum(climateItem.id, climateItem.climate.targetTemp)"
                :disabled="locked"
                aria-label="目标温度"
                @input="onRangeInput(climateItem.id, $event)"
                @change="controlClimate(climateItem.id, 'temperature', Number(($event.target as HTMLInputElement).value)); clearPreview(climateItem.id)"
              >
            </div>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || climateItem.climate.targetTemp >= climateItem.climate.maxTemp"
              aria-label="升高温度"
              @click="controlClimate(climateItem.id, 'temperature', Math.min(climateItem.climate.maxTemp, climateItem.climate.targetTemp + climateItem.climate.step))"
            ><Plus :size="16"/></button>
          </div>
        </div>

        <div v-if="climateItem.climate.hvacModes.length" class="sub-block">
          <div class="param-head"><span>运行模式</span><small>{{labelFor(climateItem.climate.hvacMode)}}</small></div>
          <div class="seg-grid" :style="{gridTemplateColumns: `repeat(${Math.min(4, climateItem.climate.hvacModes.length)}, minmax(0, 1fr))`}">
            <button
              v-for="m in climateItem.climate.hvacModes"
              :key="m"
              type="button"
              class="seg-btn"
              :class="{active: climateItem.climate.hvacMode === m}"
              :disabled="locked"
              @click="controlClimate(climateItem.id, 'hvac_mode', m)"
            >{{labelFor(m)}}</button>
          </div>
        </div>

        <div v-if="climateItem.climate.fanModes.length" class="sub-block">
          <div class="param-head"><span>风速</span><small>{{climateItem.climate.fanMode ? labelFor(climateItem.climate.fanMode) : '—'}}</small></div>
          <div class="chip-grid">
            <button
              v-for="fm in climateItem.climate.fanModes"
              :key="fm"
              type="button"
              class="opt-chip"
              :class="{active: climateItem.climate.fanMode === fm}"
              :disabled="locked"
              @click="controlClimate(climateItem.id, 'fan_mode', fm)"
            >{{labelFor(fm)}}</button>
          </div>
        </div>

        <div v-if="climateItem.climate.swingModes.length" class="sub-block">
          <div class="param-head"><span>扫风</span><small>{{climateItem.climate.swingMode ? labelFor(climateItem.climate.swingMode) : '—'}}</small></div>
          <div class="chip-grid">
            <button
              v-for="sm in climateItem.climate.swingModes"
              :key="sm"
              type="button"
              class="opt-chip"
              :class="{active: climateItem.climate.swingMode === sm}"
              :disabled="locked"
              @click="controlClimate(climateItem.id, 'swing_mode', sm)"
            >{{labelFor(sm)}}</button>
          </div>
        </div>
      </section>

      <!-- 2. Water Heater Domain Control -->
      <section v-if="waterHeaterItem" class="block-card">
        <div class="ctrl-top">
          <div class="ctrl-title">
            <b>{{shortLabel(waterHeaterItem.name)}}</b>
            <small>{{waterHeaterItem.display}}</small>
          </div>
          <button
            v-if="waterHeaterItem.waterHeater.canPower"
            type="button"
            class="power-pill"
            :class="{on: waterHeaterItem.waterHeater.mode !== 'off'}"
            :disabled="locked"
            @click="controlWaterHeater(waterHeaterItem.id, waterHeaterItem.waterHeater.mode === 'off' ? 'turn_on' : 'turn_off')"
          >
            <Power :size="14" :stroke-width="2.3"/>
            <span>{{waterHeaterItem.waterHeater.mode === 'off' ? '开机' : '关机'}}</span>
          </button>
        </div>

        <div v-if="waterHeaterItem.waterHeater.canTargetTemp && waterHeaterItem.waterHeater.targetTemp !== null" class="stepper-box">
          <div class="param-head">
            <span>目标水温</span>
            <b>{{liveNum(waterHeaterItem.id, waterHeaterItem.waterHeater.targetTemp)}}°C</b>
          </div>
          <div class="stepper-row" data-no-sheet-dismiss>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || waterHeaterItem.waterHeater.targetTemp <= waterHeaterItem.waterHeater.minTemp"
              @click="controlWaterHeater(waterHeaterItem.id, 'temperature', Math.max(waterHeaterItem.waterHeater.minTemp, waterHeaterItem.waterHeater.targetTemp - 1))"
            ><Minus :size="16"/></button>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(sliderRatio(liveNum(waterHeaterItem.id, waterHeaterItem.waterHeater.targetTemp), waterHeaterItem.waterHeater.minTemp, waterHeaterItem.waterHeater.maxTemp))}">
                <div class="pill-fill"></div>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                :min="waterHeaterItem.waterHeater.minTemp"
                :max="waterHeaterItem.waterHeater.maxTemp"
                step="1"
                :value="liveNum(waterHeaterItem.id, waterHeaterItem.waterHeater.targetTemp)"
                :disabled="locked"
                aria-label="目标水温"
                @input="onRangeInput(waterHeaterItem.id, $event)"
                @change="controlWaterHeater(waterHeaterItem.id, 'temperature', Number(($event.target as HTMLInputElement).value)); clearPreview(waterHeaterItem.id)"
              >
            </div>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || waterHeaterItem.waterHeater.targetTemp >= waterHeaterItem.waterHeater.maxTemp"
              @click="controlWaterHeater(waterHeaterItem.id, 'temperature', Math.min(waterHeaterItem.waterHeater.maxTemp, waterHeaterItem.waterHeater.targetTemp + 1))"
            ><Plus :size="16"/></button>
          </div>
        </div>

        <div v-if="waterHeaterItem.waterHeater.modes.length" class="sub-block">
          <div class="param-head"><span>加热模式</span><small>{{labelFor(waterHeaterItem.waterHeater.mode)}}</small></div>
          <div class="chip-grid">
            <button
              v-for="m in waterHeaterItem.waterHeater.modes"
              :key="m"
              type="button"
              class="opt-chip"
              :class="{active: waterHeaterItem.waterHeater.mode === m}"
              :disabled="locked"
              @click="controlWaterHeater(waterHeaterItem.id, 'operation_mode', m)"
            >{{labelFor(m)}}</button>
          </div>
        </div>
      </section>

      <!-- 3. Fan / Air Purifier Domain Control -->
      <section v-if="fanItem" class="block-card">
        <div class="ctrl-top">
          <div class="ctrl-title">
            <b>{{shortLabel(fanItem.name)}}</b>
            <small>{{fanItem.fan.on ? '已开启' : '已关闭'}}</small>
          </div>
          <button
            type="button"
            class="power-pill"
            :class="{on: fanItem.fan.on}"
            :disabled="locked"
            @click="controlFan(fanItem.id, fanItem.fan.on ? 'turn_off' : 'turn_on')"
          >
            <Power :size="14" :stroke-width="2.3"/>
            <span>{{fanItem.fan.on ? '关闭' : '开启'}}</span>
          </button>
        </div>

        <div v-if="fanItem.fan.canSpeed" class="stepper-box">
          <div class="param-head">
            <span>风速</span>
            <b>{{liveNum(fanItem.id, fanItem.fan.percentage ?? 0)}}%</b>
          </div>
          <div class="stepper-row" data-no-sheet-dismiss>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(sliderRatio(liveNum(fanItem.id, fanItem.fan.percentage ?? 0), 0, 100))}">
                <div class="pill-fill"></div>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                min="0"
                max="100"
                :step="fanItem.fan.step"
                :value="liveNum(fanItem.id, fanItem.fan.percentage ?? 0)"
                :disabled="locked"
                aria-label="风速"
                @input="onRangeInput(fanItem.id, $event)"
                @change="controlFan(fanItem.id, 'percentage', Number(($event.target as HTMLInputElement).value)); clearPreview(fanItem.id)"
              >
            </div>
          </div>
        </div>

        <div v-if="fanItem.fan.presetModes.length" class="sub-block">
          <div class="param-head"><span>模式</span><small>{{fanItem.fan.presetMode ? labelFor(fanItem.fan.presetMode) : '—'}}</small></div>
          <div class="chip-grid">
            <button
              v-for="pm in fanItem.fan.presetModes"
              :key="pm"
              type="button"
              class="opt-chip"
              :class="{active: fanItem.fan.presetMode === pm}"
              :disabled="locked"
              @click="controlFan(fanItem.id, 'preset_mode', pm)"
            >{{labelFor(pm)}}</button>
          </div>
        </div>

        <div v-if="fanItem.fan.canOscillate" class="sub-block row-between">
          <span class="row-label"><Wind :size="14"/>左右摇头</span>
          <button
            type="button"
            class="power-pill sm"
            :class="{on: !!fanItem.fan.oscillating}"
            :disabled="locked"
            @click="controlFan(fanItem.id, 'oscillate', !fanItem.fan.oscillating)"
          >{{fanItem.fan.oscillating ? '关闭摇头' : '开启摇头'}}</button>
        </div>
      </section>

      <!-- 4. Humidifier Domain Control -->
      <section v-if="humidifierItem" class="block-card">
        <div class="ctrl-top">
          <div class="ctrl-title">
            <b>{{shortLabel(humidifierItem.name)}}</b>
            <small>{{humidifierItem.humidifier.on ? '运行中' : '已关闭'}}</small>
          </div>
          <button
            type="button"
            class="power-pill"
            :class="{on: humidifierItem.humidifier.on}"
            :disabled="locked"
            @click="controlHumidifier(humidifierItem.id, humidifierItem.humidifier.on ? 'turn_off' : 'turn_on')"
          >
            <Power :size="14" :stroke-width="2.3"/>
            <span>{{humidifierItem.humidifier.on ? '关闭' : '开启'}}</span>
          </button>
        </div>

        <div v-if="humidifierItem.humidifier.targetHumidity !== null" class="stepper-box">
          <div class="param-head">
            <span>目标湿度</span>
            <b>{{liveNum(humidifierItem.id, humidifierItem.humidifier.targetHumidity)}}%</b>
          </div>
          <div class="stepper-row" data-no-sheet-dismiss>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || humidifierItem.humidifier.targetHumidity <= humidifierItem.humidifier.minHumidity"
              @click="controlHumidifier(humidifierItem.id, 'humidity', Math.max(humidifierItem.humidifier.minHumidity, humidifierItem.humidifier.targetHumidity - 5))"
            ><Minus :size="16"/></button>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(sliderRatio(liveNum(humidifierItem.id, humidifierItem.humidifier.targetHumidity), humidifierItem.humidifier.minHumidity, humidifierItem.humidifier.maxHumidity))}">
                <div class="pill-fill"></div>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                :min="humidifierItem.humidifier.minHumidity"
                :max="humidifierItem.humidifier.maxHumidity"
                step="1"
                :value="liveNum(humidifierItem.id, humidifierItem.humidifier.targetHumidity)"
                :disabled="locked"
                aria-label="目标湿度"
                @input="onRangeInput(humidifierItem.id, $event)"
                @change="controlHumidifier(humidifierItem.id, 'humidity', Number(($event.target as HTMLInputElement).value)); clearPreview(humidifierItem.id)"
              >
            </div>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || humidifierItem.humidifier.targetHumidity >= humidifierItem.humidifier.maxHumidity"
              @click="controlHumidifier(humidifierItem.id, 'humidity', Math.min(humidifierItem.humidifier.maxHumidity, humidifierItem.humidifier.targetHumidity + 5))"
            ><Plus :size="16"/></button>
          </div>
        </div>

        <div v-if="humidifierItem.humidifier.modes.length" class="sub-block">
          <div class="param-head"><span>模式</span><small>{{humidifierItem.humidifier.mode ? labelFor(humidifierItem.humidifier.mode) : '—'}}</small></div>
          <div class="chip-grid">
            <button
              v-for="m in humidifierItem.humidifier.modes"
              :key="m"
              type="button"
              class="opt-chip"
              :class="{active: humidifierItem.humidifier.mode === m}"
              :disabled="locked"
              @click="controlHumidifier(humidifierItem.id, 'mode', m)"
            >{{labelFor(m)}}</button>
          </div>
        </div>
      </section>

      <!-- 5. Cover (Curtain / Drying Rack) Domain Control -->
      <section v-if="coverItem" class="block-card">
        <div class="cover-actions">
          <button v-if="coverItem.cover.canOpen" type="button" class="act-btn primary" :disabled="locked" @click="controlCover(coverItem.id, 'open_cover')">
            <ArrowUp :size="16"/><span>打开</span>
          </button>
          <button v-if="coverItem.cover.canStop" type="button" class="act-btn" :disabled="locked" @click="controlCover(coverItem.id, 'stop_cover')">
            <Square :size="13" fill="currentColor"/><span>暂停</span>
          </button>
          <button v-if="coverItem.cover.canClose" type="button" class="act-btn" :disabled="locked" @click="controlCover(coverItem.id, 'close_cover')">
            <ArrowDown :size="16"/><span>关闭</span>
          </button>
        </div>

        <div v-if="coverItem.cover.canPosition && coverItem.cover.position !== null" class="stepper-box">
          <div class="param-head">
            <span>位置</span>
            <b>{{liveNum(coverItem.id, coverItem.cover.position)}}%</b>
          </div>
          <div class="stepper-row" data-no-sheet-dismiss>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(sliderRatio(liveNum(coverItem.id, coverItem.cover.position), 0, 100))}">
                <div class="pill-fill"></div>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                min="0"
                max="100"
                step="1"
                :value="liveNum(coverItem.id, coverItem.cover.position)"
                :disabled="locked"
                aria-label="开合位置"
                @input="onRangeInput(coverItem.id, $event)"
                @change="controlCover(coverItem.id, 'set_cover_position', Number(($event.target as HTMLInputElement).value)); clearPreview(coverItem.id)"
              >
            </div>
          </div>
        </div>
      </section>

      <!-- 6. Media Player (TV / Speaker) Domain Control -->
      <section v-if="mediaItem" class="block-card">
        <div class="ctrl-top">
          <div class="ctrl-title">
            <b>{{mediaItem.media.title || shortLabel(mediaItem.name)}}</b>
            <small>{{mediaItem.display}}</small>
          </div>
          <button
            v-if="mediaItem.media.canTurnOn || mediaItem.media.canTurnOff"
            type="button"
            class="power-pill"
            :class="{on: !['off','standby','unavailable','unknown'].includes(mediaItem.media.state)}"
            :disabled="locked"
            @click="controlMedia(mediaItem.id, ['off','standby'].includes(mediaItem.media.state) ? 'turn_on' : 'turn_off')"
          >
            <Power :size="14" :stroke-width="2.3"/>
            <span>{{['off','standby'].includes(mediaItem.media.state) ? '开机' : '关机'}}</span>
          </button>
        </div>

        <div v-if="mediaItem.media.canPlay || mediaItem.media.canPause || mediaItem.media.canPrev || mediaItem.media.canNext" class="cover-actions">
          <button v-if="mediaItem.media.canPrev" type="button" class="act-btn" :disabled="locked" @click="controlMedia(mediaItem.id, 'media_previous_track')">
            <SkipBack :size="16"/>
          </button>
          <button v-if="mediaItem.media.canPlay || mediaItem.media.canPause" type="button" class="act-btn primary" :disabled="locked" @click="controlMedia(mediaItem.id, 'media_play_pause')">
            <Pause v-if="mediaItem.media.state === 'playing'" :size="16"/>
            <Play v-else :size="16" fill="currentColor"/>
            <span>{{mediaItem.media.state === 'playing' ? '暂停' : '播放'}}</span>
          </button>
          <button v-if="mediaItem.media.canNext" type="button" class="act-btn" :disabled="locked" @click="controlMedia(mediaItem.id, 'media_next_track')">
            <SkipForward :size="16"/>
          </button>
        </div>

        <div v-if="mediaItem.media.canVolume && mediaItem.media.volume !== null" class="stepper-box">
          <div class="param-head">
            <span>音量</span>
            <b>{{mediaItem.media.muted ? '静音' : liveNum(mediaItem.id, mediaItem.media.volume) + '%'}}</b>
          </div>
          <div class="stepper-row" data-no-sheet-dismiss>
            <button
              v-if="mediaItem.media.canMute"
              type="button"
              class="step-btn"
              :disabled="locked"
              @click="controlMedia(mediaItem.id, 'volume_mute', !mediaItem.media.muted)"
            >
              <VolumeX v-if="mediaItem.media.muted" :size="16"/>
              <Volume2 v-else :size="16"/>
            </button>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(sliderRatio(liveNum(mediaItem.id, mediaItem.media.volume), 0, 100))}">
                <div class="pill-fill"></div>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                min="0"
                max="100"
                step="1"
                :value="liveNum(mediaItem.id, mediaItem.media.volume)"
                :disabled="locked"
                aria-label="音量"
                @input="onRangeInput(mediaItem.id, $event)"
                @change="controlMedia(mediaItem.id, 'volume_set', Number(($event.target as HTMLInputElement).value)); clearPreview(mediaItem.id)"
              >
            </div>
          </div>
        </div>
      </section>

      <!-- Primary Power Switch (for Haier Hood / Water Heater / Washer / Dryer / Kettle / Cooker) -->
      <button
        v-if="powerSwitch"
        type="button"
        class="big-power"
        :class="{on: powerSwitch.value === 'on'}"
        :disabled="locked"
        @click="toggle(powerSwitch.id)"
      >
        <Power :size="18" :stroke-width="2.2"/>
        <span>{{shortLabel(powerSwitch.name)}}：{{powerSwitch.display}} · 点击{{powerSwitch.value === 'on' ? '关闭' : '开启'}}</span>
      </button>

      <!-- Quick Action Buttons (e.g. 开始烧水 / 开始烹饪 / 启动 / 暂停 / 停止) -->
      <section v-if="actionButtons.length" class="action-grid">
        <button
          v-for="b in actionButtons"
          :key="b.id"
          type="button"
          class="act-btn"
          :class="{primary: /(开始|启动|烧水|烹饪)/.test(b.name)}"
          :disabled="locked"
          @click="pressButton(b.id)"
        >
          <span>{{shortLabel(b.name)}}</span>
        </button>
      </section>

      <!-- Mode & Program Selectors (Select entities) -->
      <section v-if="selectItems.length" class="block-card">
        <h4 class="block-title">模式与程序</h4>
        <div v-for="item in selectItems" :key="item.id" class="param-block">
          <div class="param-head">
            <span class="param-name">{{shortLabel(item.name)}}</span>
            <small class="param-val">{{labelFor(item.value)}}</small>
          </div>
          <div
            v-if="item.choices.length <= 4"
            class="seg-grid"
            :style="{gridTemplateColumns: `repeat(${item.choices.length}, minmax(0, 1fr))`}"
          >
            <button
              v-for="opt in item.choices"
              :key="opt"
              type="button"
              class="seg-btn"
              :class="{active: item.value === opt}"
              :disabled="locked"
              @click="toggle(item.id, opt)"
            >{{labelFor(opt)}}</button>
          </div>
          <select
            v-else
            class="full-select"
            :aria-label="shortLabel(item.name)"
            :disabled="locked"
            :value="item.value"
            @change="chooseSelect($event, item)"
          >
            <option v-if="!item.choices.includes(item.value)" disabled :value="item.value">{{labelFor(item.display)}}</option>
            <option v-for="opt in item.choices" :key="opt" :value="opt">{{labelFor(opt)}}</option>
          </select>
        </div>
      </section>

      <!-- Numeric Controls (Temperature / Duration / Wind Speed Sliders & Steppers) -->
      <section v-if="numberItems.length" class="block-card">
        <h4 class="block-title">数值调节</h4>
        <div v-for="item in numberItems" :key="item.id" class="param-block">
          <div class="param-head">
            <span class="param-name">{{shortLabel(item.name)}}</span>
            <b class="param-val">{{liveNum(item.id, Number(item.value))}}{{item.range!.unit}}</b>
          </div>
          <div class="stepper-row" data-no-sheet-dismiss>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || Number(item.value) <= item.range!.min"
              :aria-label="'减少' + shortLabel(item.name)"
              @click="stepNumber(item, -1)"
            ><Minus :size="15"/></button>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(sliderRatio(liveNum(item.id, Number(item.value)), item.range!.min, item.range!.max))}">
                <div class="pill-fill"></div>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                :min="item.range!.min"
                :max="item.range!.max"
                :step="item.range!.step"
                :value="liveNum(item.id, Number(item.value))"
                :disabled="locked"
                :aria-label="shortLabel(item.name)"
                @input="onRangeInput(item.id, $event)"
                @change="commitNumber(item, Number(($event.target as HTMLInputElement).value))"
              >
            </div>
            <button
              type="button"
              class="step-btn"
              :disabled="locked || Number(item.value) >= item.range!.max"
              :aria-label="'增加' + shortLabel(item.name)"
              @click="stepNumber(item, 1)"
            ><Plus :size="15"/></button>
          </div>
          <div class="range-bounds">
            <span>{{item.range!.min}}{{item.range!.unit}}</span>
            <span>{{item.range!.max}}{{item.range!.unit}}</span>
          </div>
        </div>
      </section>

      <!-- Feature Toggles (Switches like 照明、智能换气、速冷、速冻、保温、防皱、抑菌...) -->
      <section v-if="featureSwitches.length" class="block-card">
        <h4 class="block-title">功能开关</h4>
        <div class="switch-list">
          <div v-for="sw in featureSwitches" :key="sw.id" class="switch-row">
            <div class="sw-copy">
              <span>{{shortLabel(sw.name)}}</span>
              <small :class="{on: sw.value === 'on'}">{{sw.display}}</small>
            </div>
            <button
              type="button"
              class="power-pill sm"
              :class="{on: sw.value === 'on'}"
              :disabled="locked"
              @click="toggle(sw.id)"
            >
              <Power :size="13" :stroke-width="2.3"/>
              <span>{{sw.value === 'on' ? '关闭' : '开启'}}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Read-Only Key Sensors -->
      <section v-if="online && keySensors.length" class="block-card">
        <h4 class="block-title">实时状态</h4>
        <div class="sensor-grid">
          <div v-for="s in keySensors" :key="s.id" class="sensor-tile">
            <span>{{shortLabel(s.name)}}</span>
            <b>{{s.display}}</b>
          </div>
        </div>
      </section>

      <div v-if="online && !hasAnyControls && !keySensors.length" class="readonly-empty">
        当前设备在 Home Assistant 中仅上报只读属性，可展开下方查看全部状态。
      </div>
      </template>

      <!-- Collapsible All Raw Entities with Search -->
      <details class="all-entities">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
        <label v-if="card.items.length > 10" class="entity-search" data-no-sheet-dismiss>
          <Search :size="14"/>
          <input v-model="entityFilter" type="search" placeholder="筛选属性名称或状态">
        </label>
        <div class="raw-list">
          <div v-for="i in filteredItems" :key="i.id" class="raw-row">
            <span class="raw-name">{{shortLabel(i.name)}}</span>
            <b class="raw-val">{{i.display}}</b>
          </div>
        </div>
      </details>
    </div>
  </div>
</template>

<style scoped>
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.appliance-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 11px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sheet-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

.a-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.a-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  flex: none;
}

.a-meta {
  flex: 1;
  min-width: 0;
}

.a-meta h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  color: var(--ink-primary);
}

.a-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.sheet-close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f2f3f5;
  color: var(--ink-secondary);
  flex: none;
}

/* Hero Metrics */
.hero-metrics {
  display: grid;
  gap: 8px;
}

.metric-tile {
  padding: 11px 10px;
  border-radius: 15px;
  background: #f4f7f7;
  text-align: center;
  min-width: 0;
}

.metric-tile.lit {
  background: #eaf5f3;
}

.metric-tile small {
  display: block;
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.metric-tile b {
  display: block;
  margin-top: 4px;
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.metric-tile.lit b {
  color: var(--teal-800);
}

/* Big Primary Power Button */
.big-power {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 46px;
  padding: 0 16px;
  border-radius: 15px;
  background: #f2f5f6;
  color: var(--ink-primary);
  font-size: 14.5px;
  font-weight: 600;
}

.big-power.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

/* Action Buttons */
.action-grid,
.cover-actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
  gap: 8px;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 42px;
  padding: 0 12px;
  border-radius: 13px;
  background: #ffffff;
  color: var(--ink-primary);
  font-size: 13.5px;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.06);
}

.action-grid .act-btn {
  background: #f2f5f6;
  box-shadow: none;
}

.act-btn.primary {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

/* Cards */
.block-card {
  padding: 13px 14px;
  border-radius: 18px;
  background: #f5f7f8;
}

.block-title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.ctrl-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.ctrl-title {
  min-width: 0;
}

.ctrl-title b {
  display: block;
  font-size: 15px;
  font-weight: 700;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ctrl-title small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

.power-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 13px;
  border-radius: 999px;
  background: #ffffff;
  border: 1px solid var(--border-default);
  color: var(--ink-primary);
  font-size: 13px;
  font-weight: 600;
  flex: none;
}

.power-pill.sm {
  padding: 6px 11px;
  font-size: 12.5px;
}

.power-pill.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  border-color: transparent;
  color: #ffffff;
}

.param-block + .param-block,
.sub-block {
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.param-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.param-head small,
.param-head b,
.param-val {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--teal-800);
  font-variant-numeric: tabular-nums;
}

.seg-grid {
  display: grid;
  gap: 7px;
}

.seg-btn {
  height: 40px;
  padding: 0 8px;
  border-radius: 12px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 600;
  border: 1.5px solid transparent;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.seg-btn.active {
  background: #eaf5f3;
  color: var(--teal-800);
  border-color: var(--teal-600);
}

.chip-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.opt-chip {
  padding: 6.5px 12px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
  border: 1.5px solid transparent;
}

.opt-chip.active {
  background: #eaf5f3;
  color: var(--teal-800);
  border-color: var(--teal-600);
}

.full-select {
  width: 100%;
  height: 42px;
  padding: 0 32px 0 12px;
  border-radius: 12px;
  border: 1px solid rgba(25, 110, 102, 0.22);
  background:
    #ffffff
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23196e66' stroke-width='2.3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")
    no-repeat right 10px center;
  appearance: none;
  -webkit-appearance: none;
  color: var(--teal-800);
  font-size: 13.5px;
  font-weight: 600;
}

/* Numeric Stepper + Slider */
.stepper-box {
  margin-top: 8px;
}

.stepper-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.step-btn {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.08);
  flex: none;
}

/* Custom inset pill slider matching LightCard / Lighting precision */
.pill-slider {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 34px;
  display: flex;
  align-items: center;
}

.pill-track {
  position: relative;
  width: 100%;
  height: 26px;
  border-radius: 999px;
  background: #e4eaec;
  overflow: hidden;
  pointer-events: none;
}

.pill-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(26px + (100% - 26px) * var(--ratio));
  border-radius: 999px;
  background: linear-gradient(90deg, var(--teal-600), var(--teal-500));
  transition: opacity 150ms ease;
}

.pill-thumb {
  position: absolute;
  top: 3px;
  left: calc(3px + (100% - 26px) * var(--ratio));
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(15, 36, 38, 0.18);
}

.pill-slider.disabled .pill-fill {
  opacity: 0.45;
}

.pill-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  z-index: 3;
  cursor: pointer;
  touch-action: pan-y;
}

.pill-native:disabled {
  pointer-events: none;
  cursor: default;
}

.range-bounds {
  display: flex;
  justify-content: space-between;
  margin-top: 3px;
  padding: 0 2px;
  font-size: 11px;
  color: var(--ink-muted);
}

.row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.row-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

/* Switches */
.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 0;
}

.switch-row + .switch-row {
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.sw-copy {
  min-width: 0;
}

.sw-copy span {
  display: block;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sw-copy small {
  display: block;
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.sw-copy small.on {
  color: var(--teal-700);
  font-weight: 600;
}

/* Sensors */
.sensor-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.sensor-tile {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 12px;
  background: #ffffff;
}

.sensor-tile span {
  font-size: 12px;
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sensor-tile b {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink-primary);
  flex: none;
}

.readonly-empty {
  padding: 12px 14px;
  border-radius: 14px;
  background: #f5f7f8;
  font-size: 12.5px;
  color: var(--ink-muted);
  text-align: center;
}

/* Collapsible Raw Entities */
.all-entities {
  padding: 2px 0 0;
  border-radius: 14px;
  transition: background-color 180ms ease, padding 180ms ease;
}

.all-entities[open] {
  background: #f5f7f8;
  padding: 10px 12px;
}

.all-entities summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
  opacity: 0.78;
  cursor: pointer;
  list-style: none;
}

.all-entities[open] summary {
  justify-content: space-between;
  padding: 0;
  opacity: 1;
}

.all-entities summary::-webkit-details-marker {
  display: none;
}

.all-entities summary svg {
  transition: transform 180ms ease;
}

.all-entities[open] summary svg {
  transform: rotate(180deg);
}

.entity-search {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 10px;
  padding: 7px 11px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-muted);
}

.entity-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  font-size: 12.5px;
  color: var(--ink-primary);
}

.raw-list {
  margin-top: 8px;
}

.raw-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 0;
  font-size: 12.5px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.raw-name {
  color: var(--ink-secondary);
  min-width: 0;
  overflow-wrap: anywhere;
}

.raw-val {
  color: var(--ink-primary);
  font-weight: 600;
  text-align: right;
  flex-shrink: 0;
  max-width: 52%;
  word-break: break-word;
}

/* Focused Minimalist Humidifier Styles */
.hum-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 22px 16px 20px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f7 0%, #edf2f4 100%);
  text-align: center;
}

.hum-hero.dry {
  background: linear-gradient(180deg, #fffaf3 0%, #f5f7f8 100%);
}

.hum-hero.comfort {
  background: linear-gradient(180deg, #effaf7 0%, #f3f8f8 100%);
}

.hum-hero.wet {
  background: linear-gradient(180deg, #eef6fc 0%, #f3f7fa 100%);
}

.hum-hero.drying {
  background: linear-gradient(180deg, #eef1f3 0%, #e7ebee 100%);
}

.hum-status-word {
  font-size: 32px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--ink-muted);
}

.hum-hero.dry .hum-status-word {
  color: #df9148;
}

.hum-hero.comfort .hum-status-word {
  color: var(--teal-700);
}

.hum-hero.wet .hum-status-word {
  color: #2f7ec4;
}

.hum-hero.drying .hum-status-word {
  color: #20272b;
}

.hum-sub-time {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 8px;
  font-size: 13px;
  color: var(--ink-secondary);
}

.hum-stats {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  margin-top: 18px;
}

.hum-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 78px;
}

.hum-stat b {
  font-size: 26px;
  font-weight: 600;
  line-height: 1.1;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.hum-stat small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.hum-divider {
  width: 1px;
  height: 30px;
  background: rgba(20, 56, 60, 0.12);
}

.hum-power-card {
  flex: none;
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  padding: 13px 16px;
  border-radius: 18px;
  background: #f5f7f8;
  color: var(--ink-primary);
  text-align: left;
  transition: transform 150ms var(--ease-out), background-color 180ms ease;
}

.hum-power-card:active:not(:disabled) {
  transform: scale(0.985);
}

.hum-power-card:disabled {
  opacity: 0.5;
}

.hum-power-card b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.hum-power-circle {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.22);
  flex: none;
}

.hum-power-circle.on {
  background: linear-gradient(135deg, #ef7144, #e55b33);
  box-shadow: 0 3px 10px rgba(229, 91, 51, 0.24);
}

.hum-card {
  flex: none;
  padding: 16px;
  border-radius: 18px;
  background: #f5f7f8;
}

.hum-modes {
  display: grid;
  gap: 10px;
}

.hum-mode-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 4px 2px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
}

.hum-mode-btn:disabled {
  opacity: 0.5;
}

.hum-mode-circle {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 50%;
  background: #e7ecef;
  color: #5b6970;
  transition: transform 150ms var(--ease-out), background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.hum-mode-btn:active:not(:disabled) .hum-mode-circle {
  transform: scale(0.92);
}

.hum-mode-btn.active {
  color: var(--teal-700);
  font-weight: 600;
}

.hum-mode-btn.active .hum-mode-circle {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(23, 142, 121, 0.24);
}

.hum-mode-btn.active.muted {
  color: var(--ink-muted);
}

.hum-mode-btn.active.muted .hum-mode-circle {
  background: #cfe8e2;
  color: #ffffff;
  box-shadow: none;
}

.hum-target-head {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-bottom: 14px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.hum-sep {
  color: rgba(20, 56, 60, 0.22);
  font-weight: 400;
}

.hum-target-head b {
  font-size: 14px;
  font-weight: 700;
  color: var(--teal-800);
  font-variant-numeric: tabular-nums;
}

.hum-slider-wrap {
  width: 100%;
}

.hum-pill-slider {
  position: relative;
  height: 44px;
  border-radius: 999px;
  touch-action: none;
}

.hum-pill-slider.disabled {
  opacity: 0.5;
}

.hum-pill-track {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: #e6ebee;
  overflow: hidden;
  --thumb: 38px;
}

.hum-pill-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(var(--thumb) + (100% - var(--thumb)) * var(--ratio, 0));
  border-radius: 999px;
  background: linear-gradient(90deg, #1b9681, #27b89e);
  transition: background 180ms ease;
}

.hum-pill-slider.off .hum-pill-fill {
  background: #d7e0e3;
}

.hum-bound {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  z-index: 1;
}

.hum-bound.left {
  left: 15px;
  color: rgba(255, 255, 255, 0.88);
}

.hum-pill-slider.off .hum-bound.left {
  color: var(--ink-muted);
}

.hum-bound.right {
  right: 15px;
  color: var(--ink-muted);
}

.hum-pill-thumb {
  position: absolute;
  top: 3px;
  left: calc((100% - var(--thumb)) * var(--ratio, 0) + 3px);
  width: calc(var(--thumb) - 6px);
  height: calc(var(--thumb) - 6px);
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 7px rgba(15, 36, 40, 0.18);
  pointer-events: none;
  z-index: 2;
}

/* Focused Minimalist Air Purifier Styles */
.pur-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 16px 14px 18px;
  border-radius: 20px;
  background: linear-gradient(180deg, #effaf8 0%, #f5f9f9 100%);
  color: #16a596;
}

.pur-hero.ok {
  background: linear-gradient(180deg, #eff7fc 0%, #f5f9fb 100%);
  color: #2f87c7;
}

.pur-hero.warn {
  background: linear-gradient(180deg, #fffaf0 0%, #f9f7f3 100%);
  color: #d68524;
}

.pur-hero.bad {
  background: linear-gradient(180deg, #fdf3f2 0%, #f9f5f5 100%);
  color: #cc4e47;
}

.pur-ring-wrap {
  position: relative;
  width: 196px;
  height: 196px;
  display: grid;
  place-items: center;
}

.pur-ring-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.pur-ring-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 2px;
  z-index: 1;
}

.pur-eyebrow {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  opacity: 0.85;
}

.pur-big-val {
  font-size: 46px;
  font-weight: 500;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}

.pur-grade {
  margin-top: 3px;
  font-size: 13.5px;
  font-weight: 600;
}

.pur-filter {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.pur-filter.low {
  color: #c87616;
  font-weight: 600;
}

.pur-sub-grid {
  display: grid;
  width: 100%;
  max-width: 340px;
  margin-top: 12px;
  gap: 12px;
  text-align: center;
}

.pur-sub-item small {
  display: block;
  font-size: 12px;
  color: var(--ink-muted);
  margin-bottom: 3px;
}

.pur-sub-item b {
  font-size: 18px;
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.pur-sub-item span {
  margin-left: 3px;
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.pur-power-card {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 13px 16px;
  border-radius: 18px;
  background: #f5f7f8;
  color: var(--ink-primary);
  text-align: left;
  transition: transform 150ms var(--ease-out);
}

.pur-power-card:active:not(:disabled) {
  transform: scale(0.985);
}

.pur-power-card:disabled {
  opacity: 0.5;
}

.pur-power-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pur-power-copy b {
  font-size: 15.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.pur-power-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.pur-power-circle {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #e7ecef;
  color: var(--ink-secondary);
  flex: none;
  transition: background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.pur-power-circle.on {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.24);
}

.auto-badge {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.7px solid currentColor;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}

.pur-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.pur-sec-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.pur-sec-val {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--teal-800);
  font-variant-numeric: tabular-nums;
}

.pur-gears {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.pur-gear-btn {
  height: 36px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 13.5px;
  font-weight: 600;
  transition: background-color 160ms ease, color 160ms ease, transform 140ms var(--ease-out);
}

.pur-gear-btn:active:not(:disabled) {
  transform: scale(0.95);
}

.pur-gear-btn.active {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.22);
}

.pur-gear-btn:disabled {
  opacity: 0.5;
}

.pur-extras {
  flex: none;
  border-radius: 18px;
  background: #f5f7f8;
  overflow: hidden;
}

.pur-extra-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 13px 16px;
}

.pur-extra-row + .pur-extra-row,
.pur-extra-row + .pur-extra-sel,
.pur-extra-sel + .pur-extra-sel {
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.pur-extra-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #e9eff1;
  color: var(--ink-primary);
  flex: none;
}

.pur-extra-icon.uv {
  background: #e6f3f1;
  color: var(--teal-700);
}

.pur-extra-icon.light {
  background: #fbf3df;
  color: #b87c16;
}

.pur-extra-icon.ambient {
  background: #eaf1fb;
  color: #3474bd;
}

.uv-glyph {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: -0.03em;
}

.pur-extra-label {
  flex: 1;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.pur-switch {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 44px;
  height: 26px;
  margin: 0;
  flex: none;
  border-radius: 999px;
  background: #d5e0e0;
  cursor: pointer;
  transition: background-color 180ms ease;
}

.pur-switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.16);
  transition: transform 200ms var(--ease-out);
}

.pur-switch:checked {
  background: var(--teal-600);
}

.pur-switch:checked::after {
  transform: translateX(18px);
}

.pur-switch:disabled {
  opacity: 0.45;
  cursor: default;
}

.pur-extra-sel {
  padding: 12px 16px;
}

.pur-extra-sel-head {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-bottom: 10px;
}

.pur-sel-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.pur-sel-pill {
  padding: 6px 13px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
}

.pur-sel-pill.active {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
}

/* Focused Minimalist Media (TV / Speaker) Styles */
.media-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px 16px 20px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f7 0%, #edf2f4 100%);
  text-align: center;
}

.media-hero.on {
  background: linear-gradient(180deg, #effaf7 0%, #f3f8f8 100%);
}

.media-status-word {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--ink-muted);
}

.media-hero.on .media-status-word {
  color: var(--teal-800);
}

.media-title {
  margin: 8px 0 0;
  max-width: 100%;
  font-size: 13px;
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.media-vol-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 12px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.media-transport {
  display: flex;
  align-items: center;
  gap: 10px;
}

.media-play-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 44px;
  border-radius: 14px;
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  font-size: 14.5px;
  font-weight: 600;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.22);
}

.media-side-btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.06);
  flex: none;
}

.media-vol-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.media-vol-title {
  margin-bottom: 0;
}

.media-vol-btns {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.vol-mini-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.08);
}

.vol-mini-btn.active {
  background: #eaf5f3;
  color: var(--teal-700);
}

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { opacity: 0; transform: translateY(36px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
