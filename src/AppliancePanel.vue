<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {
  X, Power, Play, Pause, Square, Minus, Plus, ChevronDown, Search,
  SkipBack, SkipForward, Volume2, VolumeX, ArrowUp, ArrowDown, Wind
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
  strong: '强劲', turbo: '超强', sleep: '睡眠', smart: '智能', favorite: '最爱',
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

      <!-- Collapsible All Raw Entities with Search -->
      <details class="all-entities">
        <summary>全部设备属性（{{card.items.length}} 项）<ChevronDown :size="16"/></summary>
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
  padding: 10px 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sheet-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 2px;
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
  border-radius: 16px;
  background: #f5f7f8;
  padding: 11px 13px;
}

.all-entities summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
  cursor: pointer;
  list-style: none;
}

.all-entities summary::-webkit-details-marker {
  display: none;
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

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { opacity: 0; transform: translateY(36px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
