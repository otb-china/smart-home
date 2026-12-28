<script setup lang="ts">
import DeviceRules from './DeviceRules.vue'
import {computed, onMounted, ref, watch} from 'vue'
import {Lightbulb, Power, PowerOff, Radio, ChevronDown, Search, Zap} from 'lucide-vue-next'
import {
  busy,
  status,
  setWallPower,
  toggle,
  fetchRelatedAutomations,
  resolveAutomation,
  type cards,
  type Rocker,
  type RelatedAutomationsResult
} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{back: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !!busy.value || !online.value)
const wiredKeys = computed(() => props.card.rockers.filter(k => k.toggle))
const hasWirelessKey = computed(() => props.card.rockers.some(k => k.rocker?.mode === '无线开关'))

function keyTitle(key: Rocker) {
  return key.rocker?.title || key.rocker!.label
}

function plateSub(key: Rocker) {
  const hasTitle = !!key.rocker?.title && key.rocker.label !== '按键'
  if (key.rocker?.mode === '无线开关') return hasTitle ? `${key.rocker.label} · 无线` : '无线'
  return hasTitle ? key.rocker!.label : room(key)
}

function room(key: Rocker) {
  return key.rocker?.room || props.card.room
}

function description(key: Rocker) {
  if (key.rocker?.mode === '无线开关') return '已转无线开关'
  if (key.value !== 'on' && key.value !== 'off') return key.display
  return key.toggle ? key.display : '模式待确认'
}

function shortLabel(raw: string) {
  const prefix = props.card.name + ' '
  let s = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if (props.card.room && s.startsWith(props.card.room + ' ')) s = s.slice(props.card.room.length + 1)
  return s.replace(/^\*+\s*/, '').trim() || raw
}

// Auto-read HA automations linked to wireless-key event entities (hidden when none are bound)
const wirelessEvents = computed(() => {
  if (!hasWirelessKey.value) return []
  return props.card.items
    .filter(i => {
      if (!i.id.startsWith('event.')) return false
      const clean = shortLabel(i.name)
      return !/(设备被重置|重置|reset|升级|绑定|电池|电量|低电|故障|告警|报警|battery|low)/i.test(clean) &&
        /(单击|双击|三击|长按|同时按|旋转)/.test(clean)
    })
    .map(i => ({
      id: i.id,
      label: shortLabel(i.name).replace(/(?:BLE专用|无线)?开关传感器\s*/g, '').trim() || shortLabel(i.name)
    }))
})
const wirelessEventKey = computed(() => wirelessEvents.value.map(e => e.id).join(','))
const related = ref<RelatedAutomationsResult>({byEntity: {}, byDevice: [], ok: false})
let loadSeq = 0

async function loadWirelessAutomations() {
  if (!online.value || !wirelessEvents.value.length) return
  const seq = ++loadSeq
  const res = await fetchRelatedAutomations('', wirelessEvents.value.map(e => e.id))
  if (seq === loadSeq) related.value = res
}

onMounted(() => { void loadWirelessAutomations() })
watch([() => props.card.id, online, wirelessEventKey], ([id, isOnline], [prevId]) => {
  if (id !== prevId) related.value = {byEntity: {}, byDevice: [], ok: false}
  if (isOnline) void loadWirelessAutomations()
})

const linkedWirelessRows = computed(() =>
  wirelessEvents.value
    .map(e => ({
      ...e,
      automations: (related.value.byEntity[e.id] ?? []).map(resolveAutomation)
    }))
    .filter(r => r.automations.length > 0)
)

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
  <div class="sheet-mask device-sheet-mask" @click.self="emit('back')">
    <div v-sheet-dismiss="() => emit('back')" class="sheet-box wall-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="w-head">
          <span class="mini-plate" aria-hidden="true">
            <span v-for="k in card.rockers" :key="k.id" class="mini-key" :class="{on: k.toggle && k.value === 'on'}"><i/></span>
          </span>
          <div class="w-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <DeviceRules :card="card"/>
        </div>
      </div>

      <!-- Matte ceramic physical switch plate -->
      <section class="plate-stage">
        <div class="face-shell">
          <div class="face">
            <button
              v-for="key in card.rockers"
              :key="key.id"
              class="rocker"
              :class="{on: key.toggle && key.value === 'on', wireless: key.rocker?.mode === '无线开关'}"
              :aria-pressed="key.toggle && key.value === 'on'"
              :disabled="locked || !key.toggle"
              @click="toggle(key.id)"
            >
              <i class="led" aria-hidden="true"/>
              <span class="rocker-copy">
                <b>{{keyTitle(key)}}</b>
                <small>{{plateSub(key)}}</small>
              </span>
            </button>
          </div>
        </div>
      </section>

      <!-- Rocker keys list -->
      <section class="w-card">
        <h4 class="w-card-title">按键状态</h4>
        <div class="key-rows">
          <div v-for="key in card.rockers" :key="key.id" class="key-row">
            <span
              class="key-icon"
              :class="{on: key.toggle && key.value === 'on', wireless: key.rocker?.mode === '无线开关'}"
              aria-hidden="true"
            >
              <Radio v-if="key.rocker?.mode === '无线开关'" :size="17" :stroke-width="2"/>
              <Lightbulb v-else :size="18" :fill="key.toggle && key.value === 'on' ? 'currentColor' : 'none'" :stroke-width="1.9"/>
            </span>
            <div class="key-info">
              <b>{{keyTitle(key)}}</b>
              <small><template v-if="key.rocker?.title && key.rocker.label !== '按键'">{{key.rocker.label}} · </template>{{room(key)}} · <em :class="{wireless: key.rocker!.mode === '无线开关', on: key.toggle && key.value === 'on'}">{{description(key)}}</em></small>
            </div>
            <button
              v-if="key.toggle"
              class="key-power"
              :class="{on: key.value === 'on'}"
              :aria-label="keyTitle(key) + key.display"
              :aria-pressed="key.value === 'on'"
              :disabled="locked"
              @click="toggle(key.id)"
            >
              <Power :size="17" :stroke-width="2.1"/>
            </button>
            <span v-else-if="key.rocker?.mode === '无线开关'" class="wireless-pill">无线</span>
          </div>
        </div>
      </section>

      <!-- Auto-Read HA Automations for Wireless Keys (shown only when linked) -->
      <section v-if="linkedWirelessRows.length" class="w-card auto-card">
        <h4 class="w-card-title">无线按键联动</h4>
        <div v-for="row in linkedWirelessRows" :key="row.id" class="auto-row">
          <span class="auto-trigger">{{row.label}}</span>
          <div class="auto-chips">
            <span v-for="a in row.automations" :key="a.id" class="auto-chip" :class="{off: !a.enabled}">
              <Zap :size="12" aria-hidden="true"/>
              <span>{{a.name}}</span>
              <em v-if="!a.enabled">停用</em>
            </span>
          </div>
        </div>
      </section>

      <!-- Batch All On / All Off (only when 2+ controllable wired keys exist) -->
      <div v-if="wiredKeys.length >= 2" class="batch">
        <button
          v-for="target in (['on', 'off'] as const)"
          :key="target"
          class="batch-card"
          :class="target"
          :disabled="locked || !wiredKeys.some(k => k.value !== target)"
          @click="setWallPower(card.id, target)"
        >
          <span class="batch-icon" :class="target" aria-hidden="true">
            <Power v-if="target === 'on'" :size="17" :stroke-width="2.1"/>
            <PowerOff v-else :size="17" :stroke-width="2"/>
          </span>
          <span>{{target === 'on' ? '总开' : '总关'}}</span>
        </button>
      </div>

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

.wall-sheet {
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

.w-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.mini-plate {
  display: flex;
  gap: 2px;
  width: 40px;
  height: 40px;
  padding: 3.5px;
  border-radius: 11px;
  background: #e7eaee;
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.05);
  flex: none;
}

.mini-key {
  flex: 1;
  display: flex;
  justify-content: center;
  padding-top: 5px;
  border-radius: 5px;
  background: linear-gradient(180deg, #ffffff 0%, #f3f5f7 100%);
  box-shadow: 0 1px 1.5px rgba(0, 0, 0, 0.08);
}

.mini-key i {
  display: block;
  width: 5px;
  height: 2px;
  border-radius: 2px;
  background: #d0d5dc;
}

.mini-key.on i {
  background: var(--teal-600);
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

/* Matte Ceramic Physical Switch Panel */
.plate-stage {
  flex: none;
  padding: 18px 14px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f5f7 0%, #eceff2 100%);
}

.face-shell {
  width: min(82%, 272px);
  height: clamp(188px, 52vw, 232px);
  margin: 0 auto;
  padding: 7px;
  border-radius: 22px;
  background: linear-gradient(160deg, #ffffff 0%, #eff1f4 100%);
  box-shadow:
    0 10px 26px rgba(15, 23, 42, 0.08),
    0 2px 6px rgba(15, 23, 42, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.95);
}

.face {
  display: flex;
  width: 100%;
  height: 100%;
  gap: 4px;
  padding: 4px;
  border-radius: 16px;
  background: #dfe3e8;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.08);
}

.rocker {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 18px 6px 20px;
  border-radius: 12px;
  background: linear-gradient(180deg, #fafbfc 0%, #ffffff 74%, #f0f2f5 100%);
  box-shadow:
    0 4px 0 #d2d7de,
    0 6px 10px rgba(0, 0, 0, 0.06),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  color: #2c333d;
  opacity: 1;
  transition: transform 140ms var(--ease-out), box-shadow 160ms ease, background 160ms ease;
}

.rocker:disabled {
  opacity: 1;
}

.rocker.on {
  background: linear-gradient(180deg, #eff2f6 0%, #f9fafb 35%, #ffffff 100%);
  box-shadow:
    inset 0 3px 6px rgba(15, 23, 42, 0.06),
    0 1px 0 #d5dae0;
  transform: translateY(2px);
}

.rocker.wireless {
  color: #6b7684;
}

.led {
  display: block;
  width: 18px;
  height: 3.5px;
  border-radius: 999px;
  background: #d8dde3;
  transition: background-color 200ms ease, box-shadow 200ms ease;
}

.rocker.on .led {
  background: var(--teal-500);
  box-shadow: 0 0 10px rgba(41, 155, 139, 0.65);
}

.rocker-copy {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  max-width: 100%;
}

.rocker-copy b {
  font-size: 13.5px;
  font-weight: 600;
  color: #1f242c;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.rocker-copy small {
  font-size: 11.5px;
  color: #8c8e94;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* Keys Card */
.w-card {
  flex: none;
  padding: 13px 15px 4px;
  border-radius: 18px;
  background: #f5f7f8;
}

.w-card-title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.key-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 0;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.key-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: #ffffff;
  color: #6b7280;
  flex: none;
  transition: background-color 180ms ease, color 180ms ease;
}

.key-icon.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.key-icon.wireless {
  background: var(--teal-50);
  color: var(--teal-600);
}

.key-info {
  flex: 1;
  min-width: 0;
}

.key-info b {
  display: block;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.key-info small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

em {
  font-style: normal;
}

em.on {
  color: var(--teal-700);
  font-weight: 500;
}

em.wireless {
  color: var(--teal-600);
}

.key-power {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: #e5eaee;
  color: var(--ink-primary);
  flex: none;
}

.key-power.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.wireless-pill {
  font-size: 12px;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--teal-100);
  color: var(--teal-700);
  flex: none;
}

/* Wireless Key HA Automations */
.auto-card {
  padding-bottom: 10px;
}

.auto-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 0;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.auto-trigger {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  flex: none;
}

.auto-chips {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.auto-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 4px 9px;
  border-radius: 9px;
  background: #ffffff;
  color: var(--ink-primary);
  font-size: 12px;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 28, 36, 0.05);
}

.auto-chip svg {
  color: var(--teal-600);
  flex: none;
}

.auto-chip.off {
  background: #eef1f3;
  color: var(--ink-muted);
  font-weight: 500;
  box-shadow: none;
}

.auto-chip.off svg {
  color: var(--ink-muted);
}

.auto-chip em {
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(15, 28, 36, 0.07);
  color: var(--ink-muted);
}

/* Batch All On / All Off */
.batch {
  flex: none;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}

.batch-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 16px;
  background: #f5f7f8;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.batch-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  flex: none;
}

.batch-icon.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.batch-icon.off {
  background: #ffffff;
  color: #5c6570;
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
