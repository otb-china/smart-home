<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {
  X, Power, Play, Pause, DoorOpen, DoorClosed, Zap, ShieldCheck,
  AlertTriangle, ChevronDown, Search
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

function fmtMins(mins: number) {
  if (mins <= 0) return ''
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h && m) return `${h}小时${m}分钟`
  if (h) return `${h}小时`
  return `${m}分钟`
}

// Core entities (verified from Haier CGS 10FLX7EU1)
const powerSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(onoffstatus|开关机状态|电源)/i.test(i.id + ' ' + i.name))
)
const runModeSelect = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(runningmode_sel|运行状态)/i.test(i.id + ' ' + i.name))
)
const dryCycleSelect = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(drycycle_sel|干燥程序)/i.test(i.id + ' ' + i.name))
)
const cyclePhaseItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(cyclephase|程序运行节点)/i.test(i.id + ' ' + i.name))
)
const remainDryItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(remainingdrytime|剩余定时时间)/i.test(i.id + ' ' + i.name))
)
const remainResnItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(remainingresntime|剩余预约时间)/i.test(i.id + ' ' + i.name))
)
const remainAntiCreaseItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(remaininganticreasetime|剩余防皱时间)/i.test(i.id + ' ' + i.name))
)
const tempLevelItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(templevel|温度等级)/i.test(i.id + ' ' + i.name))
)
const dryLevelItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(drylevel|干燥程度)/i.test(i.id + ' ' + i.name))
)
const doorSwitchItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('binary_sensor.') && /(doorswitchstatus|门开关状态)/i.test(i.id + ' ' + i.name))
)
const messageItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(^|_)message$|提示信息/i.test(i.id + ' ' + i.name))
)

const isOn = computed(() => online.value && powerSwitch.value?.value === 'on')
const isRunning = computed(() => isOn.value && runModeSelect.value?.value === '启动')
const doorOpen = computed(() => online.value && doorSwitchItem.value?.value === 'on')

const phaseWord = computed(() => {
  if (!online.value) return '未连接'
  if (!isOn.value) return '已关机'
  const p = cyclePhaseItem.value?.display ?? ''
  if (p && !/待机/.test(p)) return p
  return isRunning.value ? '烘干中' : '待机中'
})

const heroTone = computed<'off' | 'running' | 'done' | 'warn'>(() => {
  if (!online.value || !isOn.value) return 'off'
  if (doorOpen.value) return 'warn'
  if (/结束/.test(phaseWord.value)) return 'done'
  if (isRunning.value || /加热|冷风|预烘|护理|防皱|预约/.test(phaseWord.value)) return 'running'
  return 'off'
})

const remainText = computed(() => {
  if (!isOn.value) return ''
  const resn = remainResnItem.value ? Number.parseFloat(remainResnItem.value.value) : 0
  if (Number.isFinite(resn) && resn > 0) return `预约剩余 ${fmtMins(Math.round(resn))}`
  const anti = remainAntiCreaseItem.value ? Number.parseFloat(remainAntiCreaseItem.value.value) : 0
  if (Number.isFinite(anti) && anti > 0 && /防皱/.test(phaseWord.value)) return `防皱剩余 ${fmtMins(Math.round(anti))}`
  const dry = remainDryItem.value ? Number.parseFloat(remainDryItem.value.value) : 0
  if (Number.isFinite(dry) && dry > 0) return `${isRunning.value ? '剩余' : '预计'} ${fmtMins(Math.round(dry))}`
  return ''
})

const dryLevelShort = computed(() => {
  const raw = dryLevelItem.value?.display ?? ''
  if (!raw || /不支持/.test(raw)) return ''
  const m = raw.match(/（(.+?)）|\((.+?)\)/)
  return m ? (m[1] || m[2] || raw) : raw
})

const currentProgram = computed(() => {
  if (!online.value) return ''
  if (dryCycleSelect.value && isValid(dryCycleSelect.value)) return dryCycleSelect.value.value
  const s = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /drycycle$|干燥程序/.test(i.id + ' ' + i.name))
  return s?.display ?? ''
})

const alertMessage = computed(() => {
  if (!online.value || !messageItem.value) return ''
  const msg = messageItem.value.display.trim()
  if (!msg || /^(无提示信息|无|正常|none)$/i.test(msg)) return ''
  return msg
})

// Quick favorite drying programs (only from real HA options)
const FAVORITE_PROGRAMS = ['智慧', '快速', '夜间烘', '棉麻', '除菌螨', '空气洗']
const quickPrograms = computed(() => {
  const choices = dryCycleSelect.value?.choices ?? []
  if (!choices.length) return []
  const hits = FAVORITE_PROGRAMS.filter(p => choices.includes(p))
  return hits.length ? hits : choices.slice(0, 6)
})

// Two high-frequency helper toggles: 快烘 + 除菌
const helperToggles = computed(() => {
  const list: {id: string, kind: 'fast' | 'sterilize', label: string, on: boolean}[] = []
  const fast = props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(fastdrystatus|快烘)/i.test(i.id + ' ' + i.name))
  if (fast) list.push({id: fast.id, kind: 'fast', label: '快烘', on: fast.value === 'on'})
  const ster = props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(sterilizationstatus|除菌)/i.test(i.id + ' ' + i.name))
  if (ster) list.push({id: ster.id, kind: 'sterilize', label: '除菌', on: ster.value === 'on'})
  return list
})

function toggleRun() {
  if (!runModeSelect.value || locked.value || !isOn.value || doorOpen.value) return
  const target = isRunning.value ? '暂停' : '启动'
  if (runModeSelect.value.choices.includes(target)) {
    void toggle(runModeSelect.value.id, target)
  }
}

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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box dryer-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="d-head">
          <span class="d-icon">
            <DeviceGlyph kind="dryer" :active="isRunning || isOn"/>
          </span>
          <div class="d-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭干衣机面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Compact Hero Status -->
      <section class="d-hero" :class="heroTone">
        <div class="d-status-word">{{phaseWord}}</div>
        <div class="d-pills">
          <span v-if="currentProgram" class="d-pill">{{currentProgram}}</span>
          <span v-if="remainText" class="d-pill accent">{{remainText}}</span>
          <span v-if="online && tempLevelItem && dryLevelShort" class="d-pill">
            {{tempLevelItem.display}} · {{dryLevelShort}}
          </span>
          <span v-if="doorOpen" class="d-pill warn">
            <DoorOpen :size="13"/>
            <span>舱门未关</span>
          </span>
          <span v-else-if="online && doorSwitchItem" class="d-pill">
            <DoorClosed :size="13"/>
            <span>门已关好</span>
          </span>
        </div>
        <p v-if="alertMessage" class="d-alert">
          <AlertTriangle :size="14"/>
          <span>{{alertMessage}}</span>
        </p>
      </section>

      <!-- Favorite Programs + Full Dropdown -->
      <section v-if="dryCycleSelect" class="d-card">
        <div class="prog-head">
          <h4>常用程序</h4>
          <label class="more-select" data-no-sheet-dismiss>
            <span>全部 ({{dryCycleSelect.choices.length}})</span>
            <ChevronDown :size="13"/>
            <select
              :value="dryCycleSelect.value"
              :disabled="locked || !isOn || isRunning"
              aria-label="选择全部干燥程序"
              @change="toggle(dryCycleSelect.id, ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="opt in dryCycleSelect.choices" :key="opt" :value="opt">{{opt}}</option>
            </select>
          </label>
        </div>

        <div class="prog-grid">
          <button
            v-for="p in quickPrograms"
            :key="p"
            type="button"
            class="prog-chip"
            :class="{active: dryCycleSelect.value === p}"
            :disabled="locked || !isOn || isRunning"
            @click="toggle(dryCycleSelect.id, p)"
          >{{p}}</button>
        </div>

        <div v-if="helperToggles.length" class="helper-row">
          <button
            v-for="h in helperToggles"
            :key="h.id"
            type="button"
            class="helper-pill"
            :class="{on: h.on}"
            :disabled="locked || !isOn"
            :aria-pressed="h.on"
            @click="toggle(h.id)"
          >
            <Zap v-if="h.kind === 'fast'" :size="14"/>
            <ShieldCheck v-else :size="14"/>
            <span>{{h.label}}</span>
            <em>{{h.on ? '已开' : '关'}}</em>
          </button>
        </div>
      </section>

      <!-- Primary Power + Start/Pause Controls -->
      <section v-if="powerSwitch || runModeSelect" class="d-card dock-card">
        <button
          v-if="powerSwitch"
          type="button"
          class="dock-btn power"
          :class="{on: isOn}"
          :disabled="locked"
          :aria-pressed="isOn"
          @click="toggle(powerSwitch.id)"
        >
          <Power :size="18" :stroke-width="2.1"/>
          <span>{{isOn ? '关机' : '开机'}}</span>
        </button>

        <button
          v-if="runModeSelect"
          type="button"
          class="dock-btn run"
          :class="{running: isRunning}"
          :disabled="locked || !isOn || doorOpen"
          @click="toggleRun"
        >
          <Pause v-if="isRunning" :size="17" fill="currentColor"/>
          <Play v-else :size="17" fill="currentColor"/>
          <span>{{doorOpen ? '请先关门' : !isOn ? '开机后启动' : isRunning ? '暂停烘干' : '开始烘干'}}</span>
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

.dryer-sheet {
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

.d-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.d-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.d-meta {
  flex: 1;
  min-width: 0;
}

.d-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.d-meta small {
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
.d-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 16px 17px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f5f7 0%, #eceff2 100%);
  text-align: center;
}

.d-hero.running {
  background: linear-gradient(180deg, #fff6eb 0%, #faeedc 100%);
}

.d-hero.done {
  background: linear-gradient(180deg, #edf9f5 0%, #e4f5ef 100%);
}

.d-hero.warn {
  background: linear-gradient(180deg, #fef3f1 0%, #fde7e4 100%);
}

.d-status-word {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 1.2;
  color: var(--ink-primary);
}

.d-hero.running .d-status-word {
  color: #c96c18;
}

.d-hero.done .d-status-word {
  color: var(--teal-800);
}

.d-hero.warn .d-status-word {
  color: #c9382b;
}

.d-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 11px;
}

.d-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.d-pill.accent {
  background: #fde9d0;
  color: #b45e12;
}

.d-pill.warn {
  background: #fde5e2;
  color: #c9382b;
}

.d-alert {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 10px 0 0;
  padding: 5px 11px;
  border-radius: 999px;
  background: #fff1db;
  color: #b56612;
  font-size: 12px;
  font-weight: 600;
}

/* Cards */
.d-card {
  flex: none;
  padding: 13px 14px;
  border-radius: 18px;
  background: #f5f7f8;
}

.prog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 11px;
}

.prog-head h4 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink-muted);
}

.more-select {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.more-select select {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
  width: 100%;
  height: 100%;
}

.prog-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}

.prog-chip {
  height: 36px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-primary);
  font-size: 13px;
  font-weight: 600;
  transition: transform 140ms var(--ease-out), background 160ms ease, color 160ms ease;
}

.prog-chip:active:not(:disabled) {
  transform: scale(0.96);
}

.prog-chip.active {
  background: linear-gradient(135deg, #de872c, #eea44a);
  color: #ffffff;
  box-shadow: 0 3px 9px rgba(222, 135, 44, 0.26);
}

.prog-chip:disabled {
  opacity: 0.5;
}

.helper-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.helper-pill {
  height: 36px;
  padding: 0 12px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
}

.helper-pill em {
  margin-left: auto;
  font-style: normal;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
}

.helper-pill.on {
  background: #fdf0df;
  color: #b56114;
}

.helper-pill.on em {
  color: #b56114;
  font-weight: 600;
}

.helper-pill:disabled {
  opacity: 0.48;
}

/* Primary Action Dock */
.dock-card {
  display: grid;
  grid-template-columns: 1fr 1.6fr;
  gap: 9px;
  padding: 11px 12px;
}

.dock-btn {
  height: 44px;
  border-radius: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  font-size: 14.5px;
  font-weight: 600;
  transition: transform 140ms var(--ease-out), opacity 160ms ease;
}

.dock-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.dock-btn:disabled {
  opacity: 0.46;
  cursor: default;
}

.dock-btn.power {
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 3px rgba(15, 28, 36, 0.08);
}

.dock-btn.power.on {
  background: #eef2f4;
  color: var(--ink-secondary);
}

.dock-btn.run {
  background: linear-gradient(135deg, #de872c, #eea44a);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(222, 135, 44, 0.25);
}

.dock-btn.run.running {
  background: #fdece8;
  color: #c84b31;
  box-shadow: none;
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
