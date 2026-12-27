<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from 'vue'
import {
  CloudSun, Sunrise, Sunset, AlertTriangle, Check, ChevronsUpDown, Droplets
} from 'lucide-vue-next'
import {fetchWeatherForecast, type OutdoorWeather, type WeatherForecastDay} from './home'
import {WEATHER_CARD_ID, type Size} from './cardLayout'
import {vSheetDismiss} from './sheetDismiss'

const props = withDefaults(defineProps<{
  weather: OutdoorWeather
  online: boolean
  cardSize?: Size
  cardEditing?: boolean
  cardSelected?: boolean
}>(), {
  cardSize: 'wide',
  cardEditing: false,
  cardSelected: false
})

const emit = defineEmits<{
  edit: []
  select: []
  resize: []
  drag: [event: PointerEvent, resize: boolean, el: HTMLElement]
}>()

const opened = ref(false)
const forecast = ref<WeatherForecastDay[]>([])
const loadingForecast = ref(false)

watch(opened, isOpen => {
  if (!isOpen || !props.online) return
  if (forecast.value.length) return
  loadingForecast.value = true
  void fetchWeatherForecast().then(days => {
    forecast.value = days.slice(0, 7)
  }).finally(() => {
    loadingForecast.value = false
  })
})

const tempShort = computed(() => {
  const raw = props.weather.temp?.trim() ?? ''
  if (!raw) return ''
  return raw.replace(/\s*°\s*[CF]?$/i, '°').replace(/\s*℃$/, '°')
})

const caption = computed(() => {
  const w = props.weather
  const parts: string[] = []
  if (w.apparentTemp) parts.push(`体感 ${w.apparentTemp}`)
  if (w.aqi !== undefined) parts.push(`AQI ${w.aqiLabel ? `${w.aqiLabel} ` : ''}${w.aqi}`)
  else if (w.aqiLabel) parts.push(`空气${w.aqiLabel}`)
  return parts.length ? parts.join(' · ') : (w.source || '室外天气')
})

const compactMeta = computed(() => {
  const w = props.weather
  const bits: string[] = []
  if (w.sky) bits.push(w.sky)
  if (w.apparentTemp) bits.push(`体感 ${w.apparentTemp}`)
  else if (w.aqiLabel) bits.push(`空气${w.aqiLabel}`)
  return bits.join(' · ') || '室外天气'
})

const aqiBadgeText = computed(() => {
  const w = props.weather
  if (w.warning) return w.warning
  if (w.aqi !== undefined) return `${w.aqiLabel || 'AQI'} ${w.aqi}`
  if (w.aqiLabel) return `空气${w.aqiLabel}`
  return ''
})

function fmtForecastDay(iso: string, idx: number): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const now = new Date()
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`
  const dKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
  const tom = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const tomKey = `${tom.getFullYear()}-${tom.getMonth()}-${tom.getDate()}`
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()] ?? ''
  if (dKey === todayKey) return '今天'
  if (dKey === tomKey) return '明天'
  if (idx === 0) return `${d.getMonth() + 1}/${d.getDate()}`
  return `${d.getMonth() + 1}/${d.getDate()} ${wd}`
}

function fmtForecastRange(day: WeatherForecastDay): string {
  if (day.templow !== undefined && day.temperature !== undefined) {
    return `${Math.round(day.templow)}° / ${Math.round(day.temperature)}°`
  }
  if (day.temperature !== undefined) return `${Math.round(day.temperature)}°`
  return '—'
}

function openDetail() {
  if (props.cardEditing) {
    emit('select')
    return
  }
  opened.value = true
}

// Long-press to enter edit mode & drag/resize forwarding (matches OverviewCard / EnergyCard)
let holdTimer: number | undefined
let startX = 0
let startY = 0
let longPressed = false

function clearHold() {
  window.clearTimeout(holdTimer)
  holdTimer = undefined
}

function onPointerDown(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  const target = event.target as HTMLElement | null
  const isHandle = !!target?.closest('.handle')
  const el = event.currentTarget as HTMLElement
  if (props.cardEditing) {
    if (target?.closest('.tick')) return
    emit('drag', event, isHandle, el)
    return
  }
  if (target?.closest('button')) return
  startX = event.clientX
  startY = event.clientY
  longPressed = false
  clearHold()
  holdTimer = window.setTimeout(() => {
    longPressed = true
    emit('edit')
    emit('drag', event, false, el)
  }, 500)
}

onBeforeUnmount(clearHold)

function onPointerMove(event: PointerEvent) {
  if (!holdTimer) return
  if (Math.hypot(event.clientX - startX, event.clientY - startY) > 10) clearHold()
}

function onCardClick() {
  clearHold()
  if (longPressed) {
    longPressed = false
    return
  }
  openDetail()
}
</script>

<template>
  <div
    class="weather-card"
    :class="[cardSize, {editing: cardEditing, selected: cardSelected, warn: !!weather.warning}]"
    :data-card="WEATHER_CARD_ID"
    role="button"
    tabindex="0"
    aria-label="室外天气"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="clearHold"
    @pointercancel="clearHold"
    @click="onCardClick"
    @keydown.enter.prevent="openDetail"
    @keydown.space.prevent="openDetail"
  >
    <!-- Wide Compact Layout (1-row 62px height) -->
    <template v-if="cardSize === 'wide'">
      <div class="w-wide-inner">
        <div class="w-main">
          <span class="w-badge" :class="{warn: !!weather.warning}" aria-hidden="true">
            <AlertTriangle v-if="weather.warning" :size="18" :stroke-width="2"/>
            <CloudSun v-else :size="19" :stroke-width="2"/>
          </span>
          <strong v-if="tempShort" class="w-temp">{{tempShort}}</strong>
          <div class="w-meta">
            <span class="w-sky">
              {{weather.sky || '室外天气'}}
              <em v-if="weather.warning" class="w-warn-inline">{{weather.warning}}</em>
            </span>
            <span class="w-caption">{{caption}}</span>
          </div>
        </div>
        <div v-if="weather.sun.length && !cardEditing" class="w-sun">
          <span v-for="s in weather.sun" :key="s.label" class="w-sun-item" :class="s.kind">
            <Sunrise v-if="s.kind === 'rise'" :size="12" :stroke-width="2" aria-hidden="true"/>
            <Sunset v-else :size="12" :stroke-width="2" aria-hidden="true"/>
            <span>{{s.label}} {{s.time}}</span>
          </span>
        </div>
      </div>
    </template>

    <!-- Square Half-Width Card -->
    <template v-else-if="cardSize === 'square'">
      <span class="w-badge sq-badge" :class="{warn: !!weather.warning}" aria-hidden="true">
        <AlertTriangle v-if="weather.warning" :size="18" :stroke-width="2"/>
        <CloudSun v-else :size="19" :stroke-width="2"/>
      </span>
      <span v-if="!cardEditing && aqiBadgeText" class="sq-pill" :class="[weather.warning ? 'warn' : (weather.aqiTone || '')]">
        {{aqiBadgeText}}
      </span>
      <div class="sq-copy">
        <b>{{tempShort || weather.sky || '室外天气'}}</b>
        <small>{{compactMeta}}</small>
      </div>
    </template>

    <!-- Mini Compact Half-Width Card -->
    <template v-else>
      <span class="w-badge mini-badge" :class="{warn: !!weather.warning}" aria-hidden="true">
        <AlertTriangle v-if="weather.warning" :size="15" :stroke-width="2"/>
        <CloudSun v-else :size="16" :stroke-width="2"/>
      </span>
      <div class="mini-copy">
        <b>{{tempShort || weather.sky}}</b>
        <small>{{weather.sky}}{{weather.aqiLabel ? ` · ${weather.aqiLabel}` : ''}}</small>
      </div>
    </template>

    <button
      v-if="cardEditing"
      type="button"
      class="tick"
      aria-label="选择室外天气"
      :aria-pressed="cardSelected"
      @click.stop="emit('select')"
    >
      <Check v-if="cardSelected" :size="13" :stroke-width="3"/>
    </button>

    <button
      v-if="cardEditing"
      type="button"
      class="handle"
      aria-label="调整室外天气卡片大小"
      @click.stop="emit('resize')"
    >
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>

  <!-- Weather Forecast & Details Sheet -->
  <Teleport to="body">
    <div v-if="opened" class="w-mask device-sheet-mask" @click.self="opened = false">
      <section
        v-sheet-dismiss="() => { opened = false }"
        class="w-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="室外天气详情"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>室外天气</b>
            <span v-if="weather.source" class="source-pill">{{weather.source}}</span>
          </div>
        </div>

        <!-- Warning Banner (only if active) -->
        <div v-if="weather.warning" class="warn-card">
          <AlertTriangle :size="16" :stroke-width="2"/>
          <div class="warn-body">
            <b>{{weather.warning}}</b>
            <p v-if="weather.warningDetail">{{weather.warningDetail}}</p>
          </div>
        </div>

        <!-- Live Conditions Hero -->
        <div class="sheet-card hero-card">
          <div class="hero-row">
            <div class="hero-left">
              <strong class="hero-temp">{{tempShort || '—'}}</strong>
              <div class="hero-sky">
                <b>{{weather.sky || '室外天气'}}</b>
                <small v-if="weather.precipSummary">{{weather.precipSummary}}</small>
              </div>
            </div>
            <div v-if="weather.sun.length" class="w-sun">
              <span v-for="s in weather.sun" :key="s.label" class="w-sun-item" :class="s.kind">
                <Sunrise v-if="s.kind === 'rise'" :size="12" :stroke-width="2" aria-hidden="true"/>
                <Sunset v-else :size="12" :stroke-width="2" aria-hidden="true"/>
                <span>{{s.label}} {{s.time}}</span>
              </span>
            </div>
          </div>

          <div v-if="weather.apparentTemp || weather.humidity !== undefined || weather.aqi !== undefined || weather.aqiLabel" class="metric-tray">
            <div v-if="weather.apparentTemp" class="m-cell">
              <b>{{weather.apparentTemp}}</b>
              <span>体感温度</span>
            </div>
            <div v-if="weather.humidity !== undefined" class="m-cell">
              <b>{{weather.humidity}}%</b>
              <span>室外湿度</span>
            </div>
            <div v-if="weather.aqi !== undefined || weather.aqiLabel" class="m-cell">
              <b :class="weather.aqiTone">{{weather.aqi !== undefined ? `${weather.aqiLabel || ''} ${weather.aqi}`.trim() : weather.aqiLabel}}</b>
              <span>室外 AQI</span>
            </div>
            <div v-if="weather.pm25 !== undefined" class="m-cell">
              <b>{{weather.pm25}}</b>
              <span>PM2.5</span>
            </div>
          </div>
        </div>

        <!-- Multi-Day Forecast -->
        <div class="sheet-card">
          <div class="block-head">
            <b>未来天气预报</b>
            <small v-if="loadingForecast">读取中…</small>
          </div>
          <div v-if="forecast.length" class="fc-list">
            <div v-for="(d, idx) in forecast" :key="d.datetime" class="fc-row">
              <span class="fc-day">{{fmtForecastDay(d.datetime, idx)}}</span>
              <span class="fc-cond">{{d.conditionLabel}}</span>
              <span v-if="d.precipitationProbability !== undefined && d.precipitationProbability >= 20" class="fc-pop">
                <Droplets :size="11" :stroke-width="2.2"/>
                {{Math.round(d.precipitationProbability)}}%
              </span>
              <strong class="fc-range">{{fmtForecastRange(d)}}</strong>
            </div>
          </div>
          <p v-else-if="!loadingForecast" class="fc-empty">暂未获取到未来天气预报</p>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.weather-card {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  color: var(--ink-primary);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-y;
  cursor: pointer;
  transition: box-shadow 200ms ease, background-color 200ms ease;
}

.weather-card.warn {
  box-shadow: inset 0 0 0 1px rgba(223, 142, 34, 0.2), var(--shadow-sm);
}

.weather-card.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px var(--teal-600), 0 4px 16px rgba(25, 110, 102, 0.14);
}

.w-wide-inner {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 14px;
}

.weather-card.wide.editing .w-wide-inner {
  padding-right: 44px;
}

.w-main {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.w-badge {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: #f2f6f5;
  color: var(--teal-700);
  flex: none;
}

.w-badge.warn {
  background: #fcf4e6;
  color: var(--amber-500);
}

.w-temp {
  font-size: 25px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.035em;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.w-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.w-sky {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.w-warn-inline {
  font-style: normal;
  padding: 1px 6px;
  border-radius: 999px;
  background: #fcf4e6;
  color: var(--amber-600);
  font-size: 10.5px;
  font-weight: 600;
}

.w-caption {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.w-sun {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.2;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.w-sun-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.w-sun-item.rise svg {
  color: #c98624;
}

.w-sun-item.set svg {
  color: #9e8a7d;
}

/* Square Half-Width Layout */
.sq-badge {
  position: absolute;
  top: 14px;
  left: 14px;
  width: 38px;
  height: 38px;
  border-radius: 12px;
}

.sq-pill {
  position: absolute;
  top: 18px;
  right: 14px;
  max-width: calc(100% - 76px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 3px 8px;
  border-radius: 999px;
  background: #f3f6f6;
  color: var(--ink-secondary);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.sq-pill.good {
  background: #ebf4f2;
  color: var(--teal-700);
}

.sq-pill.warn {
  background: #fcf4e6;
  color: var(--amber-600);
}

.sq-pill.bad {
  background: #faeeed;
  color: var(--danger-text);
}

.sq-copy {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 14px;
  min-width: 0;
}

.sq-copy b {
  display: block;
  font-size: 21px;
  font-weight: 600;
  line-height: 1.15;
  letter-spacing: -0.025em;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.sq-copy small {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Mini Layout */
.mini-badge {
  position: absolute;
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
  border-radius: 10px;
}

.mini-copy {
  position: absolute;
  top: 50%;
  left: 48px;
  right: 12px;
  transform: translateY(-50%);
  min-width: 0;
}

.weather-card.mini.editing .mini-copy {
  right: 38px;
}

.mini-copy b {
  display: block;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.mini-copy small {
  display: block;
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Edit Mode Controls */
.tick {
  position: absolute;
  top: 13px;
  right: 13px;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #eceef0;
}

.weather-card.wide .tick,
.weather-card.mini .tick {
  top: 0;
  bottom: 0;
  margin: auto 0;
}

.weather-card button:active:not(:disabled) {
  transform: none;
}

.weather-card.editing.selected .tick {
  background: var(--teal-700);
  color: #ffffff;
}

.handle {
  position: absolute;
  right: -2px;
  bottom: -2px;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid rgba(20, 56, 60, 0.12);
  color: var(--teal-600);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
  touch-action: none;
  cursor: nwse-resize;
  transform: rotate(45deg);
}

.weather-card .handle:active:not(:disabled) {
  transform: rotate(45deg);
}

/* Detail Bottom Sheet */
.w-mask {
  position: fixed;
  inset: 0;
  z-index: 24;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: w-fade 160ms ease;
}

.w-sheet {
  width: min(100%, 600px);
  max-height: 84dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: w-rise 220ms var(--ease-out);
}

.sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 3;
  margin: 0 -14px;
  padding: 10px 14px 10px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(18, 42, 46, 0.14);
  margin: 0 auto;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.sheet-head b {
  font-size: 18px;
  font-weight: 700;
  color: var(--ink-primary);
}

.source-pill {
  display: inline-flex;
  align-items: center;
  height: 25px;
  padding: 0 10px;
  border-radius: 999px;
  background: #e9f2f0;
  color: var(--teal-700);
  font-size: 11.5px;
  font-weight: 600;
}

.warn-card {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 12px 14px;
  border-radius: 16px;
  background: #fcf4e6;
  color: var(--amber-600);
}

.warn-card svg {
  flex: none;
  margin-top: 2px;
}

.warn-body {
  min-width: 0;
}

.warn-body b {
  display: block;
  font-size: 13.5px;
  font-weight: 600;
}

.warn-body p {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ink-secondary);
}

.sheet-card {
  padding: 15px 15px 14px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 2px 8px rgba(18, 42, 46, 0.032);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hero-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.hero-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.hero-temp {
  font-size: 34px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.035em;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.hero-sky {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.hero-sky b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.hero-sky small {
  font-size: 12px;
  color: var(--ink-muted);
}

.metric-tray {
  display: flex;
  align-items: center;
  padding: 10px 4px;
  border-radius: 13px;
  background: #f5f7f7;
}

.m-cell {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 0 4px;
  text-align: center;
}

.m-cell + .m-cell::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 18px;
  background: rgba(18, 42, 46, 0.08);
}

.m-cell b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.m-cell b.good { color: var(--teal-700); }
.m-cell b.ok { color: var(--teal-600); }
.m-cell b.warn { color: var(--amber-600); }
.m-cell b.bad { color: var(--danger-text); }

.m-cell span {
  font-size: 11px;
  color: var(--ink-muted);
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.block-head b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.block-head small {
  font-size: 12px;
  color: var(--ink-muted);
}

.fc-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fc-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 11px;
  background: #f6f8f8;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.fc-day {
  width: 72px;
  flex: none;
  font-weight: 600;
  color: var(--ink-primary);
}

.fc-cond {
  flex: 1;
  color: var(--ink-secondary);
}

.fc-pop {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11.5px;
  color: var(--teal-700);
}

.fc-range {
  min-width: 74px;
  text-align: right;
  font-weight: 600;
  color: var(--ink-primary);
}

.fc-empty {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-muted);
}

@keyframes w-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes w-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
