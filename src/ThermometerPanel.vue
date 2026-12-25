<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {X, Thermometer, Droplets, Battery, BatteryWarning, ChevronDown} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {status, type cards} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
type Item = Card['items'][number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')

function isValid(i?: Item) {
  return !!i && !['unknown', 'unavailable'].includes(i.value)
}

function shortLabel(raw: string) {
  const prefix = props.card.name + ' '
  let s = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if (props.card.room && s.startsWith(props.card.room + ' ')) s = s.slice(props.card.room.length + 1)
  return s.replace(/^\*+\s*/, '').trim() || raw
}

const tempMetric = computed(() => {
  if (!online.value) return null
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'temperature' || ((i.unit === '°C' || i.unit === '℃') && /温度/.test(i.name)))
  )
  if (!item) return null
  const num = Number.parseFloat(item.value)
  if (!Number.isFinite(num)) return {value: item.display, num: null, tag: '', tone: 'ok' as const}
  const tag = num < 18 ? '偏冷' : num <= 26 ? '舒适' : '偏暖'
  const tone = num < 18 ? 'cool' as const : num <= 26 ? 'ok' as const : 'warm' as const
  return {value: `${num.toFixed(1)}°C`, num, tag, tone}
})

const humidityMetric = computed(() => {
  if (!online.value) return null
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'humidity' || (i.unit === '%' && /湿度/.test(i.name)))
  )
  if (!item) return null
  const num = Number.parseFloat(item.value)
  if (!Number.isFinite(num)) return {value: item.display, num: null, tag: '', tone: 'ok' as const}
  const rounded = Math.round(num)
  const tag = rounded < 35 ? '偏干' : rounded <= 65 ? '舒适' : '偏湿'
  const tone = rounded < 35 ? 'warn' as const : rounded <= 65 ? 'ok' as const : 'cool' as const
  return {value: `${rounded}%`, num: rounded, tag, tone}
})

const comfortSummary = computed(() => {
  if (!online.value) return {text: '未连接', tone: 'muted' as const}
  const t = tempMetric.value
  const h = humidityMetric.value
  if (!t && !h) return {text: '暂无读数', tone: 'muted' as const}
  const tOk = !t || t.tag === '舒适'
  const hOk = !h || h.tag === '舒适'
  if (tOk && hOk) return {text: '环境舒适', tone: 'ok' as const}
  if (t && h && !tOk && !hOk) return {text: `${t.tag} · ${h.tag}`, tone: 'warn' as const}
  if (h && !hOk) return {text: `空气${h.tag}`, tone: h.tone === 'warn' ? 'warn' as const : 'cool' as const}
  if (t && !tOk) return {text: `室温${t.tag}`, tone: t.tone === 'warm' ? 'warn' as const : 'cool' as const}
  return {text: '环境正常', tone: 'ok' as const}
})

const batteryInfo = computed(() => {
  if (!online.value) return null
  const item = props.card.items.find(i =>
    (i.battery || /电池电量|电量$/.test(shortLabel(i.name))) &&
    !/(低电量|电量低|报警|告警)/.test(shortLabel(i.name)) &&
    isValid(i)
  )
  const lowFlag = props.card.items.find(i => /电量低|低电量/.test(shortLabel(i.name)) && isValid(i))
  if (!item && !lowFlag) return null
  const num = item ? Number.parseFloat(item.value) : NaN
  const pct = Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : null
  const low = (pct !== null && pct <= 20) || lowFlag?.value === 'on'
  return {pct, display: item?.display ?? (low ? '偏低' : '正常'), low}
})

const showRaw = ref(false)
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box ht-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="ht-head">
          <span class="ht-icon">
            <DeviceGlyph :kind="card.glyph" :active="online"/>
          </span>
          <div class="ht-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}} · 只读</small>
          </div>
          <button class="sheet-close" aria-label="关闭温湿度计面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Ambient Comfort Hero -->
      <section class="ht-hero" :class="comfortSummary.tone">
        <span class="comfort-pill" :class="comfortSummary.tone">{{comfortSummary.text}}</span>

        <div class="ht-metrics" :class="{single: !tempMetric || !humidityMetric}">
          <div v-if="tempMetric" class="ht-metric temp">
            <span class="m-icon temp" aria-hidden="true"><Thermometer :size="18" :stroke-width="2.1"/></span>
            <strong>{{tempMetric.value}}</strong>
            <small>温度<template v-if="tempMetric.tag"> · {{tempMetric.tag}}</template></small>
          </div>

          <span v-if="tempMetric && humidityMetric" class="ht-divider" aria-hidden="true"></span>

          <div v-if="humidityMetric" class="ht-metric hum">
            <span class="m-icon hum" aria-hidden="true"><Droplets :size="18" :stroke-width="2.1"/></span>
            <strong :class="{warn: humidityMetric.tone === 'warn'}">{{humidityMetric.value}}</strong>
            <small>湿度<template v-if="humidityMetric.tag"> · {{humidityMetric.tag}}</template></small>
          </div>
        </div>
      </section>

      <!-- Battery Card -->
      <section v-if="batteryInfo" class="ht-card bat-card" :class="{low: batteryInfo.low}">
        <span class="bat-ring" :class="{low: batteryInfo.low}">
          <template v-if="batteryInfo.pct !== null">{{batteryInfo.pct}}%</template>
          <BatteryWarning v-else-if="batteryInfo.low" :size="18"/>
          <Battery v-else :size="18"/>
        </span>
        <div class="bat-copy">
          <b>电池</b>
          <small>{{batteryInfo.low ? '电量偏低 · ' : ''}}剩余 {{batteryInfo.display}}</small>
        </div>
        <div v-if="batteryInfo.pct !== null" class="bat-bar" aria-hidden="true">
          <i :style="{width: batteryInfo.pct + '%'}"/>
        </div>
      </section>

      <!-- Slim Collapsible All Raw Entities -->
      <details class="all-entities" :open="showRaw" @toggle="showRaw = ($event.target as HTMLDetailsElement).open">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
        <div class="raw-list">
          <div v-for="i in card.items" :key="i.id" class="raw-row">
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

.ht-sheet {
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

.ht-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.ht-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.ht-meta {
  flex: 1;
  min-width: 0;
}

.ht-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.ht-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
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

/* Hero Comfort Card */
.ht-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 18px 16px 22px;
  border-radius: 20px;
  background: linear-gradient(180deg, #effaf7 0%, #f4f9f8 100%);
  text-align: center;
}

.ht-hero.warn {
  background: linear-gradient(180deg, #fffaf2 0%, #f7f8f8 100%);
}

.ht-hero.cool {
  background: linear-gradient(180deg, #eff6fc 0%, #f5f9fb 100%);
}

.ht-hero.muted {
  background: linear-gradient(180deg, #f3f6f7 0%, #f7f9fa 100%);
}

.comfort-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(25, 134, 120, 0.12);
  color: var(--teal-800);
  font-size: 12px;
  font-weight: 600;
}

.comfort-pill.warn {
  background: rgba(229, 157, 40, 0.16);
  color: #a46414;
}

.comfort-pill.cool {
  background: rgba(47, 137, 200, 0.14);
  color: #266ea6;
}

.comfort-pill.muted {
  background: rgba(120, 140, 146, 0.14);
  color: var(--ink-secondary);
}

.ht-metrics {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  gap: 20px;
  margin-top: 18px;
}

.ht-metric {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.m-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  margin-bottom: 2px;
}

.m-icon.temp {
  background: rgba(212, 123, 52, 0.12);
  color: #d47b34;
}

.m-icon.hum {
  background: rgba(47, 137, 200, 0.12);
  color: #2f89c8;
}

.ht-metric strong {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.1;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.ht-metric strong.warn {
  color: #c77b16;
}

.ht-metric small {
  font-size: 12px;
  color: var(--ink-muted);
}

.ht-divider {
  width: 1px;
  height: 54px;
  background: rgba(20, 56, 60, 0.1);
  flex: none;
}

/* Battery Card */
.ht-card {
  flex: none;
  padding: 14px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.bat-card {
  display: flex;
  align-items: center;
  gap: 13px;
}

.bat-ring {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: linear-gradient(135deg, #1b937e, #2bb59d);
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  flex: none;
}

.bat-ring.low {
  background: linear-gradient(135deg, #dd7b27, #e59d28);
}

.bat-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bat-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.bat-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.bat-card.low .bat-copy small {
  color: var(--warn-text);
  font-weight: 500;
}

.bat-bar {
  width: 72px;
  height: 6px;
  border-radius: 999px;
  background: #e2e8ea;
  overflow: hidden;
  flex: none;
}

.bat-bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--teal-600), var(--teal-500));
}

.bat-card.low .bat-bar i {
  background: linear-gradient(90deg, #c97316, #e59d28);
}

/* Slim Collapsible Raw Entities */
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
