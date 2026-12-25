<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {
  X, Power, Lightbulb, Wind, Flame, Soup, ChevronDown, Search
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {busy, status, toggle, type cards} from './home'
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

// Core switches (verified from Haier CXW-358-C5K90BGUD)
const powerSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(onoffstatus|开关机状态|电源)/i.test(i.id + ' ' + i.name))
)
const lightSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(lightingstatus|照明状态|照明)/i.test(i.id + ' ' + i.name))
)

const isOn = computed(() => online.value && powerSwitch.value?.value === 'on')
const lightOn = computed(() => online.value && lightSwitch.value?.value === 'on')
const ventOn = computed(() =>
  online.value && props.card.items.some(i => /(smartventilationstatus|智能换气)/i.test(i.id + ' ' + i.name) && i.value === 'on')
)

// Mode & Wind Level selects (keep choices even when value === 'unknown' while hood is off)
const workModeSelect = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(workingmode|工作模式)/i.test(i.id + ' ' + i.name))
)
const windLevelSelect = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(smartwindlevel|智慧风档位|风速档位)/i.test(i.id + ' ' + i.name))
)

function shortWorkMode(opt: string) {
  const map: Record<string, string> = {
    正常模式: '标准',
    低噪音模式: '静音',
    定制化风量模式: '自定义'
  }
  return map[opt] ?? opt.replace(/模式$/, '')
}

function shortWindLabel(opt: string) {
  return opt.replace(/档$/, '')
}

function windIcon(opt: string): 'stew' | 'smart' | 'stir' {
  if (/炖|慢|弱|低/.test(opt)) return 'stew'
  if (/爆炒|强|猛|高/.test(opt)) return 'stir'
  return 'smart'
}

const isCustomMode = computed(() =>
  !!workModeSelect.value && /定制|自定义/.test(workModeSelect.value.value)
)

// Custom air volume levels (all min/max/options read dynamically from live HA attributes)
const customVolumeItems = computed(() => {
  const order = ['炖煮档风量', '智慧风档风量', '爆炒档风量']
  return props.card.items
    .filter(i => i.id.startsWith('number.') && i.choices.length > 0 && /(风量|windvolume)/i.test(i.id + ' ' + i.name))
    .sort((a, b) => {
      const ia = order.findIndex(k => a.name.includes(k))
      const ib = order.findIndex(k => b.name.includes(k))
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
    .map(i => ({
      item: i,
      label: shortLabel(i.name).replace(/档风量$/, '档')
    }))
})

// Live status telemetry
const delayActive = computed(() =>
  online.value && props.card.items.some(i => i.id.startsWith('binary_sensor.') && /(delaystatus|延时状态)/i.test(i.id + ' ' + i.name) && i.value === 'on')
)
const windVolumeText = computed(() => {
  if (!isOn.value) return ''
  const item = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(rhwindvolume|风机风量)/i.test(i.id + ' ' + i.name))
  const n = item ? Number.parseFloat(item.value) : NaN
  return Number.isFinite(n) && n > 0 ? `风量 ${item!.display}` : ''
})
const pressureLevelText = computed(() => {
  if (!isOn.value) return ''
  const item = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(pressurelevel|风机风压档位)/i.test(i.id + ' ' + i.name))
  return item && item.value !== '关' ? `风压 ${item.display}` : ''
})

const heroWord = computed(() => {
  if (!online.value) return '未连接'
  if (isOn.value) {
    if (windLevelSelect.value && isValid(windLevelSelect.value)) {
      return `${shortWindLabel(windLevelSelect.value.value)}运行中`
    }
    return '已开机'
  }
  if (ventOn.value) return '智能换气中'
  if (lightOn.value) return '照明已开'
  return '已关机'
})

const heroTone = computed<'off' | 'on' | 'light'>(() => {
  if (!online.value) return 'off'
  if (isOn.value || ventOn.value) return 'on'
  if (lightOn.value) return 'light'
  return 'off'
})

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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box hood-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="h-head">
          <span class="h-icon">
            <DeviceGlyph kind="hood" :active="isOn || lightOn || ventOn"/>
          </span>
          <div class="h-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭油烟机面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Compact Hero Status -->
      <section class="h-hero" :class="heroTone">
        <div class="h-status-word">{{heroWord}}</div>
        <div class="h-pills">
          <span v-if="online && workModeSelect && isValid(workModeSelect)" class="h-pill">
            {{shortWorkMode(workModeSelect.value)}}模式
          </span>
          <span v-if="windVolumeText" class="h-pill accent">{{windVolumeText}}</span>
          <span v-if="pressureLevelText" class="h-pill">{{pressureLevelText}}</span>
          <span v-if="delayActive" class="h-pill accent">延时关机中</span>
          <span v-if="isOn && lightOn" class="h-pill warm">照明开</span>
          <span v-if="isOn && ventOn" class="h-pill accent">智能换气开</span>
        </div>
      </section>

      <!-- Wind Speed Gears & Working Mode Card -->
      <section v-if="windLevelSelect || workModeSelect" class="h-card">
        <div class="gear-head">
          <h4>风速档位</h4>
          <div v-if="workModeSelect" class="mode-seg" role="tablist" aria-label="工作模式">
            <button
              v-for="opt in workModeSelect.choices"
              :key="opt"
              type="button"
              role="tab"
              :class="{active: workModeSelect.value === opt}"
              :aria-selected="workModeSelect.value === opt"
              :disabled="locked"
              @click="toggle(workModeSelect.id, opt)"
            >{{shortWorkMode(opt)}}</button>
          </div>
        </div>

        <div v-if="windLevelSelect" class="gear-grid">
          <button
            v-for="opt in windLevelSelect.choices"
            :key="opt"
            type="button"
            class="gear-btn"
            :class="[windIcon(opt), {active: isOn && windLevelSelect.value === opt}]"
            :disabled="locked"
            @click="toggle(windLevelSelect.id, opt)"
          >
            <span class="gear-orb">
              <Soup v-if="windIcon(opt) === 'stew'" :size="21" :stroke-width="2"/>
              <Flame v-else-if="windIcon(opt) === 'stir'" :size="21" :stroke-width="2"/>
              <Wind v-else :size="21" :stroke-width="2"/>
            </span>
            <b>{{shortWindLabel(opt)}}</b>
          </button>
        </div>

        <!-- Custom Volume Levels (shown only when 定制化风量模式 is selected) -->
        <div v-if="isCustomMode && customVolumeItems.length" class="custom-vols">
          <div v-for="cv in customVolumeItems" :key="cv.item.id" class="vol-row">
            <span class="vol-label">{{cv.label}}</span>
            <div class="vol-chips">
              <button
                v-for="opt in cv.item.choices"
                :key="opt"
                type="button"
                class="vol-chip"
                :class="{active: Number(cv.item.value) === Number(opt)}"
                :disabled="locked"
                @click="toggle(cv.item.id, opt)"
              >{{opt}}</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Bottom Primary Controls: Power + Light -->
      <section v-if="powerSwitch || lightSwitch" class="h-card action-dock" :class="{single: !powerSwitch || !lightSwitch}">
        <button
          v-if="powerSwitch"
          type="button"
          class="dock-btn power"
          :class="{on: isOn}"
          :disabled="locked"
          :aria-pressed="isOn"
          @click="toggle(powerSwitch.id)"
        >
          <span class="dock-orb"><Power :size="21" :stroke-width="2.1"/></span>
          <span>{{isOn ? '已开机' : '已关机'}}</span>
        </button>

        <button
          v-if="lightSwitch"
          type="button"
          class="dock-btn light"
          :class="{on: lightOn}"
          :disabled="locked"
          :aria-pressed="lightOn"
          @click="toggle(lightSwitch.id)"
        >
          <span class="dock-orb">
            <Lightbulb :size="21" :fill="lightOn ? 'currentColor' : 'none'" :stroke-width="2"/>
          </span>
          <span>{{lightOn ? '照明已开' : '照明'}}</span>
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

.hood-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(20px + env(safe-area-inset-bottom));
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

.h-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.h-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.h-meta {
  flex: 1;
  min-width: 0;
}

.h-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.h-meta small {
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

/* Hero */
.h-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 16px 17px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f2f4f7 0%, #eaeef3 100%);
  text-align: center;
}

.h-hero.on {
  background: linear-gradient(180deg, #edf8f6 0%, #e2f3ef 100%);
}

.h-hero.light {
  background: linear-gradient(180deg, #fffaf0 0%, #faf3e1 100%);
}

.h-status-word {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 1.2;
  color: var(--ink-primary);
}

.h-hero.on .h-status-word {
  color: var(--teal-800);
}

.h-hero.light .h-status-word {
  color: #b87814;
}

.h-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 10px;
}

.h-pills:empty {
  display: none;
}

.h-pill {
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.h-pill.accent {
  background: #daf3ed;
  color: var(--teal-800);
}

.h-pill.warm {
  background: #fcefd2;
  color: #b37212;
}

/* Cards */
.h-card {
  flex: none;
  padding: 14px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.gear-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.gear-head h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink-primary);
}

.mode-seg {
  display: inline-flex;
  padding: 3px;
  border-radius: 10px;
  background: #e8edf0;
}

.mode-seg button {
  padding: 4px 10px;
  border-radius: 8px;
  background: transparent;
  color: var(--ink-muted);
  font-size: 12px;
  font-weight: 600;
  transition: background-color 160ms ease, color 160ms ease, box-shadow 160ms ease;
}

.mode-seg button.active {
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 3px rgba(15, 28, 36, 0.08);
}

.gear-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.gear-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 10px 6px;
  border-radius: 15px;
  background: #ffffff;
  color: var(--ink-secondary);
  transition: transform 140ms var(--ease-out), box-shadow 180ms ease;
}

.gear-btn:active:not(:disabled) {
  transform: scale(0.95);
}

.gear-btn b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.gear-orb {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #f1f4f6;
  color: #5b6970;
  transition: background 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.gear-btn.active {
  box-shadow: inset 0 0 0 1.6px var(--teal-600), 0 4px 12px rgba(23, 142, 121, 0.1);
}

.gear-btn.active .gear-orb {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.28);
}

.gear-btn.active.stir {
  box-shadow: inset 0 0 0 1.6px #df8628, 0 4px 12px rgba(223, 134, 40, 0.12);
}

.gear-btn.active.stir .gear-orb {
  background: linear-gradient(135deg, #e28524, #f0a444);
  box-shadow: 0 3px 10px rgba(226, 133, 36, 0.3);
}

/* Custom Volume Steppers */
.custom-vols {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vol-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.vol-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  flex: none;
}

.vol-chips {
  display: flex;
  gap: 5px;
}

.vol-chip {
  min-width: 34px;
  height: 28px;
  padding: 0 8px;
  border-radius: 8px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.vol-chip.active {
  background: var(--teal-600);
  color: #ffffff;
}

/* Bottom Action Dock (Power + Light) */
.action-dock {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  padding: 12px 14px;
}

.action-dock.single {
  grid-template-columns: 1fr;
}

.dock-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 8px 6px;
  border-radius: 14px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 600;
  transition: transform 140ms var(--ease-out), background-color 180ms ease;
}

.dock-btn:active:not(:disabled) {
  transform: scale(0.96);
}

.dock-orb {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #f1f4f6;
  color: #46535a;
  transition: background 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.dock-btn.power.on {
  color: var(--teal-800);
}

.dock-btn.power.on .dock-orb {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.26);
}

.dock-btn.light.on {
  color: #b57314;
}

.dock-btn.light.on .dock-orb {
  background: linear-gradient(135deg, #e59d28, #f0b84b);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(229, 157, 40, 0.28);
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
