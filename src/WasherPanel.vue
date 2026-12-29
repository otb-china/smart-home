<script setup lang="ts">
import {features} from './features'
import DeviceRules from './DeviceRules.vue'
import {computed, onMounted, ref, watch, type Component} from 'vue'
import {
  Power, Play, Pause, DoorOpen, DoorClosed, Zap, Moon, Sparkles, Wind,
  AlertTriangle, ChevronDown, Search
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {busy, haSendWsMessage, status, toggle, type cards} from './home'
import {fmt, todayCN, type EnergyData, type Wash} from './energyAnalysis'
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

// Core entities (verified from Haier C1 D10LX7ELU1)
const powerSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(onoffstatus|开关机状态|电源)/i.test(i.id + ' ' + i.name))
)
const runModeSelect = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(runningmode_sel|运行状态)/i.test(i.id + ' ' + i.name))
)
const cyclePhaseItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(cyclephase|洗涤阶段)/i.test(i.id + ' ' + i.name))
)
const laundryCycleItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(laundrycycle$|洗衣程序)/i.test(i.id + ' ' + i.name))
)
const remainHItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(remainingtimehh|时间小时)/i.test(i.id + ' ' + i.name))
)
const remainMItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(remainingtimemm|时间分钟)/i.test(i.id + ' ' + i.name))
)
const washTempItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(washtemp|洗涤水温)/i.test(i.id + ' ' + i.name))
)
const spinSpeedItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(spinspeed|脱水转速)/i.test(i.id + ' ' + i.name))
)
const doorStatusItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('binary_sensor.') && /(doorstatus$|筒门状态)/i.test(i.id + ' ' + i.name))
)
const messageItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(^|_)message$|提示信息/i.test(i.id + ' ' + i.name))
)

const isOn = computed(() => online.value && powerSwitch.value?.value === 'on')
const isRunning = computed(() => isOn.value && runModeSelect.value?.value === '启动')
const doorOpen = computed(() => online.value && doorStatusItem.value?.value === 'on')

const phaseWord = computed(() => {
  if (!online.value) return '未连接'
  if (!isOn.value) return '已关机'
  const p = cyclePhaseItem.value?.display ?? ''
  if (p && !/待机|未启动/.test(p)) return p
  return isRunning.value ? '洗涤中' : '待机中'
})

const heroTone = computed<'off' | 'running' | 'done' | 'warn'>(() => {
  if (!online.value || !isOn.value) return 'off'
  if (doorOpen.value) return 'warn'
  if (/结束/.test(phaseWord.value)) return 'done'
  if (isRunning.value || /洗涤|漂洗|脱水|进水|排水|烘干|称重|预约|护理|抖散/.test(phaseWord.value)) return 'running'
  return 'off'
})

const remainText = computed(() => {
  if (!isOn.value) return ''
  const h = remainHItem.value ? Math.max(0, Math.round(Number.parseFloat(remainHItem.value.value) || 0)) : 0
  const m = remainMItem.value ? Math.max(0, Math.round(Number.parseFloat(remainMItem.value.value) || 0)) : 0
  if (!h && !m) return ''
  const dur = h && m ? `${h}小时${m}分钟` : h ? `${h}小时` : `${m}分钟`
  return `${isRunning.value ? '剩余' : '预计'} ${dur}`
})

const washParamsText = computed(() => {
  if (!online.value) return ''
  const parts: string[] = []
  if (washTempItem.value) {
    const t = Number.parseFloat(washTempItem.value.value)
    if (Number.isFinite(t)) parts.push(t <= 0 ? '冷水' : `${Math.round(t)}°C`)
  }
  if (spinSpeedItem.value) {
    const s = Number.parseFloat(spinSpeedItem.value.value)
    if (Number.isFinite(s) && s > 0) parts.push(`${Math.round(s)}转`)
  }
  return parts.join(' · ')
})

const alertMessage = computed(() => {
  if (!online.value || !messageItem.value) return ''
  const msg = messageItem.value.display.trim()
  if (!msg || /^(无|无提示信息|正常|none)$/i.test(msg)) return ''
  return msg
})

// Real hardware cumulative telemetry reported directly by the washer
const cycleStats = computed(() => {
  if (!online.value) return []
  return props.card.items.flatMap(i => {
    if (!i.id.startsWith('sensor.') || !isValid(i)) return []
    if (/currentwaterused|本次用水量/i.test(i.id+i.name)) return [{label:'本次用水',value:i.display}]
    if (/currentelectricityused|本次用电量/i.test(i.id+i.name)) return [{label:'本次用电',value:i.display}]
    return []
  })
})
const hardwareStats = computed(() => {
  if (!online.value) return []
  const out: {label: string, value: string}[] = []
  const cycles = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /totalwashcycle|累计洗涤周期/i.test(i.id + ' ' + i.name))
  const water = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /totalwaterused|累计用水量/i.test(i.id + ' ' + i.name))
  const elec = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /totalelectricityused|累计用电量/i.test(i.id + ' ' + i.name))
  if (cycles) {
    const n = Number.parseFloat(cycles.value)
    if (Number.isFinite(n)) out.push({label: '累计洗涤', value: `${Math.round(n)} 次`})
  }
  if (water) {
    const n = Number.parseFloat(water.value)
    if (Number.isFinite(n)) out.push({label: '累计用水', value: n >= 1000 ? `${(n / 1000).toFixed(1)} 吨` : `${Math.round(n)} L`})
  }
  if (elec) {
    const n = Number.parseFloat(elec.value)
    if (Number.isFinite(n)) out.push({label: '累计用电', value: `${n.toFixed(1)} 度`})
  }
  return out
})

// Focused daily switches: 加速洗, 夜间洗, 蒸汽洗, 新风防皱
const quickToggles = computed(() => {
  const list: {id: string, kind: 'speed' | 'night' | 'steam' | 'fresh', label: string, on: boolean}[] = []
  const pick = (re: RegExp) =>
    props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && re.test(i.id + ' ' + i.name))

  const speed = pick(/(speedupstatus|加速洗)/i)
  if (speed) list.push({id: speed.id, kind: 'speed', label: '加速洗', on: speed.value === 'on'})

  const night = pick(/(nightwashstatus|夜间洗)/i)
  if (night) list.push({id: night.id, kind: 'night', label: '夜间洗', on: night.value === 'on'})

  const steam = pick(/(steamwashstatus|蒸汽洗)/i)
  if (steam) list.push({id: steam.id, kind: 'steam', label: '蒸汽洗', on: steam.value === 'on'})

  const fresh = pick(/(freshair|新风功能)/i)
  if (fresh) list.push({id: fresh.id, kind: 'fresh', label: '新风防皱', on: fresh.value === 'on'})

  return list
})

function toggleRun() {
  if (!runModeSelect.value || locked.value || !isOn.value || doorOpen.value) return
  const target = isRunning.value ? '暂停' : '启动'
  if (runModeSelect.value.choices.includes(target)) {
    void toggle(runModeSelect.value.id, target)
  }
}

const washRows = ref<Wash[]>([])
const washHistoryOpen = ref(false)
const monthPrefix = computed(() => todayCN().slice(0, 7))
const monthWashes = computed(() => washRows.value.filter(r => r.at.startsWith(monthPrefix.value)))
const monthWashCount = computed(() => monthWashes.value.reduce((s, r) => s + r.count, 0))
const monthWashWater = computed(() => monthWashes.value.reduce((s, r) => s + r.water, 0))
const monthWashPower = computed(() => monthWashes.value.reduce((s, r) => s + r.power, 0))

async function loadWashHistory() {
  if (!features.electricity) return
  if (!online.value) return
  try {
    const res = await haSendWsMessage<EnergyData>({type: 'qiguang_energy/summary'})
    washRows.value = res.washers?.[props.card.id] ?? []
  } catch {
    // 后端未启用能耗记录时静默跳过
  }
}

onMounted(() => { void loadWashHistory() })
watch([online, () => props.card.id], ([isOnline]) => {
  if (isOnline) void loadWashHistory()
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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box washer-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="w-head">
          <span class="w-icon">
            <DeviceGlyph kind="washer" :active="isRunning || isOn"/>
          </span>
          <div class="w-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <DeviceRules :card="card"/>
        </div>
      </div>

      <!-- Compact Hero Status -->
      <section class="w-hero" :class="heroTone">
        <div class="w-status-word">{{phaseWord}}</div>
        <div class="w-pills">
          <span v-if="online && laundryCycleItem" class="w-pill">{{laundryCycleItem.display}}</span>
          <span v-if="remainText" class="w-pill accent">{{remainText}}</span>
          <span v-if="washParamsText" class="w-pill">{{washParamsText}}</span>
          <span v-if="doorOpen" class="w-pill warn">
            <DoorOpen :size="13"/>
            <span>筒门未关</span>
          </span>
          <span v-else-if="online && doorStatusItem" class="w-pill">
            <DoorClosed :size="13"/>
            <span>门已关好</span>
          </span>
        </div>
        <p v-if="alertMessage" class="w-alert">
          <AlertTriangle :size="14"/>
          <span>{{alertMessage}}</span>
        </p>
      </section>

      <!-- Focused Helper Switches -->
      <section v-if="quickToggles.length" class="w-card">
        <h4 class="card-title">常用选项</h4>
        <div class="opt-grid">
          <button
            v-for="t in quickToggles"
            :key="t.id"
            type="button"
            class="opt-pill"
            :class="{on: t.on}"
            :disabled="locked || !isOn"
            :aria-pressed="t.on"
            @click="toggle(t.id)"
          >
            <Zap v-if="t.kind === 'speed'" :size="15"/>
            <Moon v-else-if="t.kind === 'night'" :size="15"/>
            <Sparkles v-else-if="t.kind === 'steam'" :size="15"/>
            <Wind v-else :size="15"/>
            <span>{{t.label}}</span>
            <em>{{t.on ? '已开' : '关'}}</em>
          </button>
        </div>
      </section>

      <!-- Primary Power + Start/Pause Controls -->
      <section v-if="powerSwitch || runModeSelect" class="w-card dock-card">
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
          <span>{{doorOpen ? '请先关门' : !isOn ? '开机后启动' : isRunning ? '暂停洗涤' : '开始洗涤'}}</span>
        </button>
      </section>

      <section v-if="cycleStats.length && isOn" class="w-card totals-bar">
        <div v-for="(s, idx) in cycleStats" :key="s.label" class="total-item" :class="{bordered: idx > 0}">
          <b>{{s.value}}</b><small>{{s.label}}</small>
        </div>
      </section>
      <!-- Real Cumulative Hardware Totals (from machine sensors) -->
      <section v-if="hardwareStats.length" class="w-card totals-bar">
        <div v-for="(s, idx) in hardwareStats" :key="s.label" class="total-item" :class="{bordered: idx > 0}">
          <b>{{s.value}}</b>
          <small>{{s.label}}</small>
        </div>
      </section>

      <!-- Monthly Water & Electricity Wash Records (from qiguang_energy) -->
      <section v-if="washRows.length" class="w-card wash-log-card">
        <div class="wash-log-head">
          <h4 class="card-title">本月洗衣统计</h4>
          <small class="wash-log-cnt">{{monthWashCount}} 次</small>
        </div>
        <div v-if="monthWashCount" class="wash-metrics">
          <div class="wash-metric">
            <b>{{fmt(monthWashWater)}} 升</b>
            <small>本月用水 · 均 {{fmt(monthWashWater / monthWashCount)}} 升/次</small>
          </div>
          <div class="wash-metric bordered">
            <b>{{fmt(monthWashPower)}} 度</b>
            <small>本月用电 · 均 {{fmt(monthWashPower / monthWashCount)}} 度/次</small>
          </div>
        </div>
        <button type="button" class="wash-fold-btn" :aria-expanded="washHistoryOpen" @click="washHistoryOpen = !washHistoryOpen">
          <span>逐次记录 ({{washRows.length}})</span>
          <ChevronDown :size="14" class="wash-fold-ico" :class="{open: washHistoryOpen}"/>
        </button>
        <div v-if="washHistoryOpen" class="wash-rows">
          <div v-for="r in washRows" :key="r.at" class="wash-row">
            <span class="wash-row-time">
              {{r.at.slice(5, 16).replace('T', ' ')}}
              <em v-if="r.count > 1">{{r.count}}次</em>
            </span>
            <b class="wash-row-val">{{fmt(r.water)}} 升 · {{fmt(r.power)}} 度</b>
          </div>
        </div>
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

.washer-sheet {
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

.w-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.w-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.w-meta {
  flex: 1;
  min-width: 0;
}

.w-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.w-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

/* Hero */
.w-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 16px 17px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f2f6f9 0%, #eaf0f5 100%);
  text-align: center;
}

.w-hero.running {
  background: linear-gradient(180deg, #eaf6fb 0%, #dfeef7 100%);
}

.w-hero.done {
  background: linear-gradient(180deg, #edf9f5 0%, #e4f5ef 100%);
}

.w-hero.warn {
  background: linear-gradient(180deg, #fef3f1 0%, #fde7e4 100%);
}

.w-status-word {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 1.2;
  color: var(--ink-primary);
}

.w-hero.running .w-status-word {
  color: #1f74a3;
}

.w-hero.done .w-status-word {
  color: var(--teal-800);
}

.w-hero.warn .w-status-word {
  color: #c9382b;
}

.w-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 11px;
}

.w-pill {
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

.w-pill.accent {
  background: #d9eef8;
  color: #1c6b96;
}

.w-pill.warn {
  background: #fde5e2;
  color: #c9382b;
}

.w-alert {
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
.w-card {
  flex: none;
  padding: 13px 14px;
  border-radius: 18px;
  background: #f5f7f8;
}

.card-title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.opt-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.opt-pill {
  height: 38px;
  padding: 0 12px;
  border-radius: 12px;
  background: #ffffff;
  color: var(--ink-secondary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
}

.opt-pill em {
  margin-left: auto;
  font-style: normal;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
}

.opt-pill.on {
  background: #e1f1f9;
  color: #1c6e9c;
}

.opt-pill.on em {
  color: #1c6e9c;
  font-weight: 600;
}

.opt-pill:disabled {
  opacity: 0.48;
}

/* Primary Dock */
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
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(23, 142, 121, 0.24);
}

.dock-btn.run.running {
  background: #fdece8;
  color: #c84b31;
  box-shadow: none;
}

/* Cumulative Hardware Totals */
.totals-bar {
  display: flex;
  align-items: center;
  padding: 11px 8px;
}

.total-item {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.total-item.bordered {
  border-left: 1px solid rgba(20, 56, 60, 0.07);
}

.total-item b {
  font-size: 14.5px;
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.total-item small {
  font-size: 11px;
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

.wash-log-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.wash-log-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.wash-log-head .card-title {
  margin: 0;
}

.wash-log-cnt {
  font-size: 12px;
  font-weight: 600;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
}

.wash-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.wash-metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.wash-metric.bordered {
  padding-left: 10px;
  border-left: 1px solid var(--border-subtle);
}

.wash-metric b {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.wash-metric small {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.wash-fold-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.wash-fold-btn:active {
  transform: none;
}

.wash-fold-ico {
  color: var(--ink-muted);
  transition: transform 180ms ease;
}

.wash-fold-ico.open {
  transform: rotate(180deg);
}

.wash-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wash-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.wash-row-time {
  color: var(--ink-muted);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.wash-row-time em {
  font-style: normal;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 10.5px;
}

.wash-row-val {
  font-weight: 600;
  color: var(--ink-primary);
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
