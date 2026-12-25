<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {X, Power, ChevronDown, Search} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {busy, status, setPlugPower, type cards} from './home'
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
  return s.replace(/^\*+\s*/, '').trim() || raw
}

const isOn = computed(() => online.value && props.card.plug?.value === 'on')
const canToggle = computed(() => !!props.card.plug?.toggle && props.card.plug.value !== 'unavailable')
const statusText = computed(() => {
  if (!online.value) return '未连接'
  if (!props.card.plug) return '电源未知'
  return props.card.plug.value === 'on' ? '已开启' : props.card.plug.value === 'off' ? '已关闭' : props.card.plug.display
})

// Live power (W) — strictly exclude protection/threshold registers
const powerMetric = computed(() => {
  if (!online.value) return null
  const isRealPower = (i: Item) => {
    if (!i.id.startsWith('sensor.') || !isValid(i)) return false
    const label = shortLabel(i.name)
    if (/(保护|充满|断电|阈值|上限|持续|报警|告警)/.test(label)) return false
    return i.deviceClass === 'power' ||
      (i.unit.toLowerCase() === 'w' && /(电功率|功率)/.test(label))
  }
  const primary = props.card.items.find(i => isRealPower(i) && /电功率|功耗参数/.test(i.name))
  const item = primary ?? props.card.items.find(isRealPower)
  if (!item) return null
  return {label: '当前功率', value: item.display}
})

// Cumulative energy (kWh)
const energyMetric = computed(() => {
  if (!online.value) return null
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'energy' || /耗电量|用电量/.test(shortLabel(i.name)))
  )
  if (!item) return null
  return {label: '累计耗电', value: item.display}
})

const metrics = computed(() => [powerMetric.value, energyMetric.value].filter((m): m is {label: string, value: string} => !!m))

// Working duration (only shown when plug is on and > 0)
const runtimeHint = computed(() => {
  if (!isOn.value) return ''
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) && /已工作时间|运行时长/.test(shortLabel(i.name))
  )
  if (!item) return ''
  const num = Number.parseFloat(item.value)
  if (Number.isFinite(num) && num <= 0) return ''
  return `已通电 ${item.display}`
})

function togglePower() {
  if (!canToggle.value || locked.value) return
  void setPlugPower([props.card.id], isOn.value ? 'off' : 'on')
}

// Collapsible all entities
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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box plug-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="pl-head">
          <span class="pl-icon">
            <DeviceGlyph kind="plug" :active="isOn"/>
          </span>
          <div class="pl-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭插座面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Status & Power Hero -->
      <section class="pl-hero" :class="{on: isOn}">
        <div class="pl-status-word">{{statusText}}</div>
        <span v-if="runtimeHint" class="pl-runtime">{{runtimeHint}}</span>

        <div v-if="metrics.length" class="pl-stats">
          <template v-for="(m, idx) in metrics" :key="m.label">
            <span v-if="idx > 0" class="pl-divider" aria-hidden="true"></span>
            <div class="pl-stat">
              <b>{{m.value}}</b>
              <small>{{m.label}}</small>
            </div>
          </template>
        </div>
      </section>

      <!-- Main Power Control -->
      <button
        v-if="card.plug"
        type="button"
        class="pl-power-card"
        :class="{on: isOn}"
        :disabled="locked || !canToggle"
        @click="togglePower"
      >
        <span class="pl-power-copy">
          <b>{{isOn ? '关闭电源' : '开启电源'}}</b>
          <small>{{isOn ? '当前通电中' : '当前已断电'}}</small>
        </span>
        <span class="pl-power-circle" :class="{on: isOn}">
          <Power :size="20" :stroke-width="2.2"/>
        </span>
      </button>

      <!-- Slim Collapsible All Raw Entities -->
      <details class="all-entities">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
        <label v-if="card.items.length > 8" class="entity-search" data-no-sheet-dismiss>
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

.plug-sheet {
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

.pl-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.pl-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.pl-meta {
  flex: 1;
  min-width: 0;
}

.pl-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.pl-meta small {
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

/* Hero Status & Power */
.pl-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px 16px 20px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f7 0%, #edf2f4 100%);
  text-align: center;
}

.pl-hero.on {
  background: linear-gradient(180deg, #effaf7 0%, #f3f8f8 100%);
}

.pl-status-word {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--ink-muted);
}

.pl-hero.on .pl-status-word {
  color: var(--teal-800);
}

.pl-runtime {
  margin-top: 8px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  color: var(--ink-secondary);
}

.pl-stats {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  margin-top: 18px;
}

.pl-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 84px;
}

.pl-stat b {
  font-size: 22px;
  font-weight: 600;
  line-height: 1.15;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.pl-stat small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.pl-divider {
  width: 1px;
  height: 28px;
  background: rgba(20, 56, 60, 0.12);
}

/* Primary Power Card */
.pl-power-card {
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

.pl-power-card:active:not(:disabled) {
  transform: scale(0.985);
}

.pl-power-card:disabled {
  opacity: 0.5;
}

.pl-power-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pl-power-copy b {
  font-size: 15.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.pl-power-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.pl-power-circle {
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

.pl-power-circle.on {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.24);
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
