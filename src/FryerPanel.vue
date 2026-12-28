<script setup lang="ts">
import {computed, type Component} from 'vue'
import {ChevronDown, Flame, Clock, Thermometer, CheckCircle2, WifiOff} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import DeviceRules from './DeviceRules.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {status, type cards} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const info = computed(() => props.card.fryer)

const isWorking = computed(() => online.value && !!info.value?.active)
const isOffline = computed(() => !online.value || !!info.value?.offline || !info.value)

const heroTone = computed<'idle' | 'working' | 'paused' | 'done' | 'offline'>(() => {
  if (!online.value || !info.value || info.value.offline) return 'offline'
  if (info.value.active) return 'working'
  if (info.value.phaseKey === 'paused') return 'paused'
  if (info.value.phaseKey === 'finished') return 'done'
  return 'idle'
})

const statusWord = computed(() => {
  if (!online.value) return '未连接'
  if (!info.value) return '状态未知'
  return info.value.phaseLabel
})

const badgeText = computed(() => {
  if (!online.value) return '中枢未连接'
  if (heroTone.value === 'offline') return '设备离线'
  if (heroTone.value === 'working') return '运行中'
  if (heroTone.value === 'paused') return '已暂停'
  if (heroTone.value === 'done') return '烹饪完成'
  return '在线'
})

const showActiveMetrics = computed(() =>
  online.value && !!info.value && !info.value.offline &&
  (info.value.targetTemp !== undefined || !!info.value.remainingText)
)

const rawRows = computed(() => {
  const out: {key: string, name: string, display: string}[] = []
  for (const r of info.value?.rows ?? []) {
    out.push({key: 'f:' + r.name, name: r.name, display: r.display})
  }
  for (const i of props.card.items) {
    const prefix = props.card.name + ' '
    const clean = i.name.startsWith(prefix) ? i.name.slice(prefix.length) : i.name
    out.push({key: i.id, name: clean || i.name, display: i.display})
  }
  return out
})
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box fryer-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="af-head">
          <span class="af-icon" :class="{active: isWorking}">
            <DeviceGlyph kind="air_fryer" :active="isWorking"/>
          </span>
          <div class="af-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}} · 只读</small>
          </div>
        </div>
      </div>

      <!-- Restrained Architectural Status Hero -->
      <section class="af-hero" :class="heroTone">
        <div class="af-hero-top">
          <span class="af-badge" :class="heroTone">
            <WifiOff v-if="heroTone === 'offline'" :size="12.5" :stroke-width="2.1"/>
            <Flame v-else-if="heroTone === 'working'" :size="12.5" :stroke-width="2.1"/>
            <Clock v-else-if="heroTone === 'paused'" :size="12.5" :stroke-width="2.1"/>
            <CheckCircle2 v-else-if="heroTone === 'done'" :size="12.5" :stroke-width="2.1"/>
            <i v-else class="af-dot" aria-hidden="true"></i>
            <span>{{badgeText}}</span>
          </span>
          <span v-if="!showActiveMetrics && !isOffline && info?.currentTemp !== undefined" class="af-inline-temp">
            <Thermometer :size="13" :stroke-width="2"/>
            <span>炉内 {{info.currentTemp}}°C</span>
          </span>
        </div>

        <strong class="af-word">{{statusWord}}</strong>

        <div v-if="showActiveMetrics" class="af-metrics">
          <div v-if="info?.currentTemp !== undefined" class="af-metric">
            <small>当前温度</small>
            <b>{{info.currentTemp}}°C</b>
          </div>
          <div v-if="info?.targetTemp !== undefined" class="af-metric">
            <small>目标温度</small>
            <b>{{info.targetTemp}}°C</b>
          </div>
          <div v-if="info?.remainingText" class="af-metric accent">
            <small>剩余时间</small>
            <b>{{info.remainingText}}</b>
          </div>
        </div>

        <p v-else-if="heroTone === 'offline'" class="af-hint">请确认设备供电与网络连接</p>
      </section>

      <!-- Unified Linked Automations Entry -->
      <DeviceRules :card="card"/>

      <!-- Slim Collapsible Raw Entities -->
      <details v-if="rawRows.length" class="all-entities">
        <summary>全部状态 ({{rawRows.length}})<ChevronDown :size="13"/></summary>
        <div class="raw-list">
          <div v-for="r in rawRows" :key="r.key" class="raw-row">
            <span class="raw-name">{{r.name}}</span>
            <b class="raw-val">{{r.display}}</b>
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
  z-index: 30;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.fryer-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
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

.af-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.af-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  background: linear-gradient(145deg, #fbf4e6, #f4e6cc);
  padding: 4px;
  flex: none;
}

.af-icon.active {
  background: linear-gradient(145deg, #fdecc8, #f7d99b);
  box-shadow: 0 3px 10px rgba(216, 138, 34, 0.18);
}

.af-meta {
  flex: 1;
  min-width: 0;
}

.af-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.af-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

.af-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 18px 18px;
  border-radius: 20px;
  background: linear-gradient(155deg, #f6f9f9 0%, #edf4f3 100%);
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.045);
}

.af-hero.working {
  background: linear-gradient(155deg, #fef9ef 0%, #fbf0da 100%);
  box-shadow: inset 0 0 0 1px rgba(216, 138, 34, 0.14);
}

.af-hero.paused {
  background: linear-gradient(155deg, #fcf8f0 0%, #f7eedc 100%);
  box-shadow: inset 0 0 0 1px rgba(184, 111, 20, 0.12);
}

.af-hero.offline {
  background: #f5f7f8;
}

.af-hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.af-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(25, 94, 90, 0.09);
  color: var(--teal-700);
  font-size: 11.5px;
  font-weight: 600;
}

.af-badge.working,
.af-badge.paused {
  background: rgba(216, 138, 34, 0.15);
  color: #a66210;
}

.af-badge.offline {
  background: rgba(18, 42, 46, 0.06);
  color: var(--ink-muted);
}

.af-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.af-inline-temp {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.af-word {
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
  color: var(--ink-primary);
}

.af-hero.offline .af-word {
  color: var(--ink-muted);
}

.af-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  gap: 8px;
  margin-top: 2px;
}

.af-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.72);
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.045);
}

.af-metric small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.af-metric b {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.af-metric.accent b {
  color: var(--amber-600);
}

.af-hint {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-muted);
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
