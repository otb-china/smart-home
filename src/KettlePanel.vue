<script setup lang="ts">
import {computed, ref, watch, type Component} from 'vue'
import {X, Flame, Droplets, Minus, Plus, Square, Play, ChevronDown, Search, AlertTriangle} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {busy, status, pressButton, startKettleMode, type cards} from './home'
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

// Core status & temperature entities (verified from yunmi.kettle.v19)
const statusItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && /工作状态|运行状态|status_p_2_1/.test(i.id + ' ' + i.name))
)
const tempItem = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'temperature' || /temperature_p_2_3|当前水温|当前温度|温度$/.test(i.id + ' ' + shortLabel(i.name)))
  )
)
const liftItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('binary_sensor.') && /kettle_lifting|提起/.test(i.id + ' ' + i.name))
)
const warmingTimeItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && /warming_time|已定温时长/.test(i.id + ' ' + i.name) && isValid(i))
)
const faultItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && /fault_p_2_2|故障/.test(i.id + ' ' + i.name) && isValid(i))
)

const statusText = computed(() => {
  if (!online.value) return '未连接'
  return statusItem.value && isValid(statusItem.value) ? statusItem.value.display : '待机中'
})
const currentTemp = computed(() => {
  if (!online.value || !tempItem.value) return null
  const n = Number.parseFloat(tempItem.value.value)
  return Number.isFinite(n) ? Math.round(n) : null
})
const isLifted = computed(() => online.value && liftItem.value?.value === 'on')
const isWorking = computed(() => online.value && /加热中|沸腾中|降温中|定温中/.test(statusText.value))
const isBoiling = computed(() => online.value && /沸腾中|加热中/.test(statusText.value))
const isKeepWarm = computed(() => online.value && /定温中|降温中/.test(statusText.value))

const warmingText = computed(() => {
  if (!isKeepWarm.value || !warmingTimeItem.value) return ''
  const n = Number.parseFloat(warmingTimeItem.value.value)
  if (!Number.isFinite(n) || n <= 0) return ''
  const mins = Math.round(n)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h && m) return `已定温 ${h}小时${m}分钟`
  if (h) return `已定温 ${h}小时`
  return `已定温 ${m}分钟`
})

const faultText = computed(() => {
  if (!online.value || !faultItem.value) return ''
  const raw = faultItem.value.value.trim()
  if (!raw || raw === '0' || /^(no faults|无故障|正常|none)$/i.test(raw)) return ''
  return `设备异常 (${faultItem.value.display})`
})

// Universal mode entities: 通用模式-加热 (heat_mode_p_3_12) & 通用模式-煮沸 (boil_mode_p_3_13)
const heatModeText = computed(() =>
  props.card.items.find(i => i.id.startsWith('text.') && /heat_mode|通用模式-加热/.test(i.id + ' ' + i.name))
)
const boilModeText = computed(() =>
  props.card.items.find(i => i.id.startsWith('text.') && /boil_mode|通用模式-煮沸/.test(i.id + ' ' + i.name))
)
const stopButton = computed(() =>
  props.card.items.find(i => i.id.startsWith('button.') && i.pressable && /stop_work|停止工作|停止/.test(i.id + ' ' + i.name))
)

interface ModeConfig {
  heatTemp: number
  keepWarm: boolean
  keepWarmTemp: number
  keepWarmHours: number
}

function parseModeText(raw: string | undefined, fallback: ModeConfig): ModeConfig {
  if (!raw) return {...fallback}
  const parts = raw.split(',').map(s => Number(s.trim()))
  if (parts.length < 4 || parts.some(n => !Number.isFinite(n))) return {...fallback}
  const heatTemp = Math.max(40, Math.min(99, Math.round(parts[0]!)))
  const keepWarm = parts[1] !== 0
  const keepWarmTemp = Math.max(40, Math.min(90, Math.round(parts[2]!)))
  const keepWarmHours = Math.max(1, Math.min(24, Math.round(parts[3]! / 60)))
  return {heatTemp, keepWarm, keepWarmTemp, keepWarmHours}
}

const modeTab = ref<'heat' | 'boil'>('heat')
const heatCfg = ref<ModeConfig>({heatTemp: 70, keepWarm: true, keepWarmTemp: 45, keepWarmHours: 24})
const boilCfg = ref<ModeConfig>({heatTemp: 99, keepWarm: true, keepWarmTemp: 45, keepWarmHours: 24})

watch(() => heatModeText.value?.value, val => {
  if (val && !['unknown', 'unavailable'].includes(val)) {
    heatCfg.value = parseModeText(val, heatCfg.value)
  }
}, {immediate: true})

watch(() => boilModeText.value?.value, val => {
  if (val && !['unknown', 'unavailable'].includes(val)) {
    boilCfg.value = parseModeText(val, boilCfg.value)
  }
}, {immediate: true})

const activeCfg = computed(() => modeTab.value === 'heat' ? heatCfg.value : boilCfg.value)
const maxKeepTemp = computed(() => modeTab.value === 'heat' ? Math.min(90, heatCfg.value.heatTemp) : 90)

function setHeatTemp(v: number) {
  const clamped = Math.max(40, Math.min(99, Math.round(v)))
  heatCfg.value.heatTemp = clamped
  if (heatCfg.value.keepWarmTemp > clamped) {
    heatCfg.value.keepWarmTemp = Math.max(40, clamped)
  }
}

function setKeepTemp(v: number) {
  const clamped = Math.max(40, Math.min(maxKeepTemp.value, Math.round(v)))
  activeCfg.value.keepWarmTemp = clamped
}

function setKeepHours(h: number) {
  activeCfg.value.keepWarmHours = Math.max(1, Math.min(24, Math.round(h)))
}

const heatRatio = computed(() => (heatCfg.value.heatTemp - 40) / (99 - 40))
const keepRatio = computed(() => {
  const span = maxKeepTemp.value - 40
  return span <= 0 ? 1 : Math.max(0, Math.min(1, (activeCfg.value.keepWarmTemp - 40) / span))
})

const canStart = computed(() => {
  const target = modeTab.value === 'heat' ? heatModeText.value : boilModeText.value
  return !!target && !locked.value && !isLifted.value
})

function startUniversal() {
  const target = modeTab.value === 'heat' ? heatModeText.value : boilModeText.value
  if (!target || !canStart.value) return
  const cfg = activeCfg.value
  const heatTemp = modeTab.value === 'boil' ? 99 : cfg.heatTemp
  const keepWarmTemp = Math.min(heatTemp, cfg.keepWarmTemp)
  void startKettleMode(target.id, {
    heatTemp,
    keepWarm: cfg.keepWarm,
    keepWarmTemp,
    keepWarmMins: cfg.keepWarmHours * 60
  })
}

function stopWork() {
  if (!stopButton.value || locked.value) return
  void pressButton(stopButton.value.id)
}

const hourPresets = [2, 6, 12, 24]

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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box kettle-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="k-head">
          <span class="k-icon">
            <DeviceGlyph kind="kettle" :active="isWorking"/>
          </span>
          <div class="k-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭电水壶面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Compact Water Temp Hero -->
      <section class="k-hero" :class="{heating: isBoiling, warm: isKeepWarm, lifted: isLifted}">
        <div class="k-hero-left">
          <div class="k-temp-line">
            <strong>{{currentTemp !== null ? currentTemp : '—'}}</strong>
            <span v-if="currentTemp !== null">°C</span>
          </div>
          <span class="k-eyebrow">当前水温</span>
        </div>
        <div class="k-hero-right">
          <span class="k-status-pill" :class="{heating: isBoiling, warm: isKeepWarm}">{{statusText}}</span>
          <span v-if="isLifted" class="k-pill warn">水壶已提起</span>
          <span v-else-if="warmingText" class="k-pill">{{warmingText}}</span>
        </div>
        <p v-if="faultText" class="k-fault">
          <AlertTriangle :size="14"/>
          <span>{{faultText}}</span>
        </p>
      </section>

      <!-- Universal Modes Only (加热 / 煮沸) -->
      <section v-if="heatModeText || boilModeText || stopButton" class="k-card">
        <div class="mode-seg" role="tablist" aria-label="通用模式">
          <button
            v-if="heatModeText"
            type="button"
            role="tab"
            class="seg-btn"
            :class="{active: modeTab === 'heat'}"
            :aria-selected="modeTab === 'heat'"
            @click="modeTab = 'heat'"
          >
            <Droplets :size="15" :stroke-width="2.1"/>
            <span>加热</span>
          </button>
          <button
            v-if="boilModeText"
            type="button"
            role="tab"
            class="seg-btn"
            :class="{active: modeTab === 'boil'}"
            :aria-selected="modeTab === 'boil'"
            @click="modeTab = 'boil'"
          >
            <Flame :size="15" :stroke-width="2.1"/>
            <span>煮沸</span>
          </button>
        </div>

        <!-- Heat target temp (only on 加热 tab) -->
        <div v-if="modeTab === 'heat'" class="ctrl-block first">
          <div class="ctrl-head">
            <div class="ctrl-title">
              <span>加热温度</span>
              <span class="sep">|</span>
              <b>{{heatCfg.heatTemp}}°C</b>
            </div>
            <div class="step-btns">
              <button type="button" class="step-btn" :disabled="locked || heatCfg.heatTemp <= 40" aria-label="降低加热温度" @click="setHeatTemp(heatCfg.heatTemp - 1)">
                <Minus :size="13"/>
              </button>
              <button type="button" class="step-btn" :disabled="locked || heatCfg.heatTemp >= 99" aria-label="升高加热温度" @click="setHeatTemp(heatCfg.heatTemp + 1)">
                <Plus :size="13"/>
              </button>
            </div>
          </div>
          <div class="slider-wrap" data-no-sheet-dismiss>
            <div class="pill-slider" :class="{disabled: locked}">
              <div class="pill-track" :style="{'--ratio': String(heatRatio)}">
                <div class="pill-fill"></div>
                <span class="bound left">40</span>
                <span class="bound right">99</span>
                <div class="pill-thumb"></div>
              </div>
              <input
                class="pill-native"
                type="range"
                min="40"
                max="99"
                step="1"
                :value="heatCfg.heatTemp"
                :disabled="locked"
                aria-label="加热温度"
                @input="setHeatTemp(Number(($event.target as HTMLInputElement).value))"
              >
            </div>
          </div>
        </div>

        <!-- Auto Keep-Warm Toggle -->
        <label class="toggle-row" :class="{first: modeTab === 'boil'}">
          <div class="toggle-copy">
            <b>到达后自动定温</b>
            <small>{{activeCfg.keepWarm ? `${activeCfg.keepWarmTemp}°C · ${activeCfg.keepWarmHours}小时` : '关闭'}}</small>
          </div>
          <span class="switch-wrap">
            <input
              class="switch-input"
              type="checkbox"
              :checked="activeCfg.keepWarm"
              :disabled="locked"
              @change="activeCfg.keepWarm = !activeCfg.keepWarm"
            >
          </span>
        </label>

        <!-- Keep-Warm Temp & Duration (only when auto keep-warm is enabled) -->
        <template v-if="activeCfg.keepWarm">
          <div class="ctrl-block">
            <div class="ctrl-head">
              <div class="ctrl-title">
                <span>定温温度</span>
                <span class="sep">|</span>
                <b>{{activeCfg.keepWarmTemp}}°C</b>
              </div>
              <div class="step-btns">
                <button type="button" class="step-btn" :disabled="locked || activeCfg.keepWarmTemp <= 40" aria-label="降低定温温度" @click="setKeepTemp(activeCfg.keepWarmTemp - 1)">
                  <Minus :size="13"/>
                </button>
                <button type="button" class="step-btn" :disabled="locked || activeCfg.keepWarmTemp >= maxKeepTemp" aria-label="升高定温温度" @click="setKeepTemp(activeCfg.keepWarmTemp + 1)">
                  <Plus :size="13"/>
                </button>
              </div>
            </div>
            <div class="slider-wrap" data-no-sheet-dismiss>
              <div class="pill-slider" :class="{disabled: locked}">
                <div class="pill-track" :style="{'--ratio': String(keepRatio)}">
                  <div class="pill-fill"></div>
                  <span class="bound left">40</span>
                  <span class="bound right">{{maxKeepTemp}}</span>
                  <div class="pill-thumb"></div>
                </div>
                <input
                  class="pill-native"
                  type="range"
                  min="40"
                  :max="maxKeepTemp"
                  step="1"
                  :value="activeCfg.keepWarmTemp"
                  :disabled="locked"
                  aria-label="定温温度"
                  @input="setKeepTemp(Number(($event.target as HTMLInputElement).value))"
                >
              </div>
            </div>
          </div>

          <div class="ctrl-block">
            <div class="ctrl-head">
              <div class="ctrl-title">
                <span>定温时长</span>
                <span class="sep">|</span>
                <b>{{activeCfg.keepWarmHours}} 小时</b>
              </div>
              <div class="step-btns">
                <button type="button" class="step-btn" :disabled="locked || activeCfg.keepWarmHours <= 1" aria-label="减少定温时长" @click="setKeepHours(activeCfg.keepWarmHours - 1)">
                  <Minus :size="13"/>
                </button>
                <button type="button" class="step-btn" :disabled="locked || activeCfg.keepWarmHours >= 24" aria-label="增加定温时长" @click="setKeepHours(activeCfg.keepWarmHours + 1)">
                  <Plus :size="13"/>
                </button>
              </div>
            </div>
            <div class="hour-chips">
              <button
                v-for="h in hourPresets"
                :key="h"
                type="button"
                class="hour-chip"
                :class="{active: activeCfg.keepWarmHours === h}"
                :disabled="locked"
                @click="setKeepHours(h)"
              >{{h}}小时</button>
            </div>
          </div>
        </template>

        <!-- Primary Action Button -->
        <button
          v-if="isWorking && stopButton"
          type="button"
          class="k-cta stop"
          :disabled="locked"
          @click="stopWork"
        >
          <Square :size="15" fill="currentColor"/>
          <span>停止工作</span>
        </button>

        <button
          v-else
          type="button"
          class="k-cta start"
          :disabled="!canStart"
          @click="startUniversal"
        >
          <Play :size="16" fill="currentColor"/>
          <span>{{isLifted ? '请先将水壶放回底座' : (modeTab === 'boil' ? '开始煮沸' : '开始加热')}}</span>
        </button>
      </section>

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
  z-index: 30;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.kettle-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 9px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(18px + env(safe-area-inset-bottom));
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

.k-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.k-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.k-meta {
  flex: 1;
  min-width: 0;
}

.k-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.k-meta small {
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

/* Compact Horizontal Temperature Hero */
.k-hero {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 13px 16px;
  border-radius: 18px;
  background: linear-gradient(135deg, #eef8f8 0%, #e4f3f2 100%);
}

.k-hero.heating {
  background: linear-gradient(135deg, #fff5eb 0%, #fcebd8 100%);
}

.k-hero.warm {
  background: linear-gradient(135deg, #e9f8f6 0%, #dcf1ee 100%);
}

.k-hero.lifted {
  background: linear-gradient(135deg, #f5f7f8 0%, #edf1f3 100%);
}

.k-hero-left {
  display: flex;
  align-items: baseline;
  gap: 9px;
}

.k-eyebrow {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}

.k-temp-line {
  display: inline-flex;
  align-items: flex-start;
  gap: 1px;
  color: var(--teal-800);
  font-variant-numeric: tabular-nums;
}

.k-hero.heating .k-temp-line {
  color: #d67422;
}

.k-temp-line strong {
  font-size: 36px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
}

.k-temp-line span {
  font-size: 15px;
  font-weight: 600;
  margin-top: 3px;
}

.k-hero-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.k-status-pill {
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.k-status-pill.heating {
  background: #fdebd6;
  color: #c96214;
}

.k-status-pill.warm {
  background: #d9f3ec;
  color: var(--teal-800);
}

.k-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--teal-800);
}

.k-pill.warn {
  background: #fdeae8;
  color: #c9382b;
}

.k-fault {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  margin: 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--danger-bg);
  color: var(--danger-text);
  font-size: 12px;
  font-weight: 600;
}

/* Universal Mode Card */
.k-card {
  flex: none;
  padding: 11px 13px 12px;
  border-radius: 18px;
  background: #f5f7f8;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.mode-seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 3px;
  border-radius: 13px;
  background: #e7ecef;
}

.seg-btn {
  height: 34px;
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  background: transparent;
  transition: background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.seg-btn.active {
  background: #ffffff;
  color: var(--teal-800);
  box-shadow: 0 2px 6px rgba(15, 28, 36, 0.08);
}

.ctrl-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.ctrl-block.first {
  padding-top: 2px;
  border-top: 0;
}

.ctrl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ctrl-title {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.ctrl-title .sep {
  color: #cdd5d9;
  font-weight: 400;
}

.ctrl-title b {
  color: var(--teal-700);
  font-variant-numeric: tabular-nums;
}

.step-btns {
  display: inline-flex;
  gap: 6px;
}

.step-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 28, 36, 0.08);
}

.step-btn:disabled {
  opacity: 0.4;
}

/* Compact Capsule Slider */
.slider-wrap {
  width: 100%;
}

.pill-slider {
  position: relative;
  height: 30px;
  display: flex;
  align-items: center;
}

.pill-slider.disabled {
  opacity: 0.48;
}

.pill-track {
  position: relative;
  width: 100%;
  height: 30px;
  border-radius: 999px;
  background: #e6ecef;
  overflow: hidden;
  --ratio: 0.5;
}

.pill-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: calc(30px + (100% - 30px) * var(--ratio));
  border-radius: 999px;
  background: linear-gradient(90deg, #1b937e, #2bb59d);
}

.bound {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  z-index: 1;
}

.bound.left {
  left: 11px;
  color: rgba(255, 255, 255, 0.88);
}

.bound.right {
  right: 11px;
  color: var(--ink-muted);
}

.pill-thumb {
  position: absolute;
  top: 3px;
  left: calc(3px + (100% - 30px) * var(--ratio));
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.16);
  z-index: 2;
  pointer-events: none;
}

.pill-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
  margin: 0;
  z-index: 3;
}

/* Toggle Switch */
.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
  cursor: pointer;
}

.toggle-row.first {
  padding-top: 2px;
  border-top: 0;
}

.toggle-copy {
  min-width: 0;
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.toggle-copy b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.toggle-copy small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.switch-wrap {
  position: relative;
  display: inline-block;
  width: 42px;
  height: 24px;
  flex: none;
}

.switch-input {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: #d3dce0;
  position: relative;
  cursor: pointer;
  transition: background-color 180ms ease;
  margin: 0;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  transition: transform 180ms var(--ease-out);
}

.switch-input:checked {
  background: #1b937e;
}

.switch-input:checked::after {
  transform: translateX(18px);
}

/* Duration Presets */
.hour-chips {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.hour-chip {
  height: 30px;
  border-radius: 9px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 600;
}

.hour-chip.active {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(23, 142, 121, 0.22);
}

/* CTA */
.k-cta {
  margin-top: 2px;
  width: 100%;
  height: 42px;
  border-radius: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  transition: transform 140ms var(--ease-out), opacity 160ms ease;
}

.k-cta:active:not(:disabled) {
  transform: scale(0.985);
}

.k-cta:disabled {
  opacity: 0.48;
  cursor: default;
}

.k-cta.start {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 4px 14px rgba(23, 142, 121, 0.24);
}

.k-cta.stop {
  background: #fdece8;
  color: #c84b31;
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
