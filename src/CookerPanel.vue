<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {
  X, Sparkles, Zap, Soup, Square, Play, ChevronDown, Search, AlertTriangle
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {busy, status, pressButton, startRiceCooker, type cards} from './home'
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

function formatDuration(value: number, unit: string) {
  const u = unit.toLowerCase()
  const totalMins = u === 's' || u === 'sec' || u === '秒'
    ? (value < 60 ? 0 : Math.ceil(value / 60))
    : Math.round(value)
  if ((u === 's' || u === 'sec' || u === '秒') && value > 0 && value < 60) {
    return `${Math.round(value)}秒`
  }
  if (totalMins <= 0) return ''
  const h = Math.floor(totalMins / 60)
  const m = totalMins % 60
  if (h && m) return `${h}小时${m}分钟`
  if (h) return `${h}小时`
  return `${m}分钟`
}

// Core status entities
const statusItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && /工作状态|运行状态|烹饪状态/.test(shortLabel(i.name)))
)
const statusText = computed(() => {
  if (!online.value) return '未连接'
  return statusItem.value && isValid(statusItem.value) ? statusItem.value.display : '待机中'
})
const isCooking = computed(() => online.value && /烹饪中/.test(statusText.value))
const isWarming = computed(() => online.value && /保温中/.test(statusText.value))
const isScheduled = computed(() => online.value && /预约中/.test(statusText.value))
const isFinished = computed(() => online.value && /烹饪完成/.test(statusText.value))
const isError = computed(() => online.value && /错误|故障/.test(statusText.value))
const isWorking = computed(() => isCooking.value || isWarming.value || isScheduled.value)

const heroTone = computed<'idle' | 'cooking' | 'warming' | 'done' | 'error'>(() => {
  if (!online.value) return 'idle'
  if (isError.value) return 'error'
  if (isCooking.value || isScheduled.value) return 'cooking'
  if (isWarming.value) return 'warming'
  if (isFinished.value) return 'done'
  return 'idle'
})

// Pan presence (HavePan / NoPan)
const panItem = computed(() =>
  props.card.items.find(i => /no_pan|有锅|无锅/.test(i.id + ' ' + i.name) && isValid(i))
)
const noPan = computed(() =>
  online.value && !!panItem.value && /NoPan|无锅|^1$/i.test(panItem.value.value)
)
const hasPan = computed(() =>
  online.value && !!panItem.value && /HavePan|有锅|^0$/i.test(panItem.value.value)
)

// Remaining / warming / reservation duration
const durationPill = computed(() => {
  if (!online.value) return ''
  if (isCooking.value) {
    const rem = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /left_time|剩余时长|剩余时间/.test(i.id + ' ' + i.name) && !/预约|pre_/.test(i.id + ' ' + i.name))
    const num = rem ? Number.parseFloat(rem.value) : NaN
    if (rem && Number.isFinite(num) && num > 0) return `剩余 ${formatDuration(num, rem.unit)}`
  }
  if (isScheduled.value) {
    const pre = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /pre_left_time|预约剩余/.test(i.id + ' ' + i.name))
    const num = pre ? Number.parseFloat(pre.value) : NaN
    if (pre && Number.isFinite(num) && num > 0) return `预约剩余 ${formatDuration(num, pre.unit)}`
  }
  if (isWarming.value) {
    const kw = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /keepwarm_time|保温计时/.test(i.id + ' ' + i.name))
    const num = kw ? Number.parseFloat(kw.value) : NaN
    if (kw && Number.isFinite(num) && num > 0) return `已保温 ${formatDuration(num, kw.unit)}`
  }
  return ''
})

// Auto keep-warm flag & taste
const autoKeepWarm = computed(() => {
  const item = props.card.items.find(i => /auto_keepwarm|自动保温/.test(i.id + ' ' + i.name) && isValid(i))
  return item?.value === 'on'
})

const tasteLabel = computed(() => {
  if (!online.value) return ''
  const item = props.card.items.find(i => i.id.startsWith('sensor.') && /taste|口感/.test(i.id + ' ' + i.name) && isValid(i))
  if (!item) return ''
  const map: Record<string, string> = {soft: '偏软', fit: '适中', hard: '偏硬'}
  return map[item.value.toLowerCase()] ?? item.display
})

const faultText = computed(() => {
  if (!online.value) return ''
  const item = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /电饭煲\s*故障|fault_p_2_2/.test(i.id + ' ' + i.name))
  if (!item) return ''
  if (/^(no faults|无故障|正常|0|none)$/i.test(item.value.trim())) return ''
  return item.display
})

// Control entities (verified from chunmi.cooker.cmwy3)
const startNotify = computed(() =>
  props.card.items.find(i => i.id.startsWith('notify.') && /(start_cook_a_2_1|电饭煲\s*开始烹饪)/.test(i.id + ' ' + i.name)) ??
  props.card.items.find(i => i.id.startsWith('notify.') && /start_cook/.test(i.id))
)

const stopButton = computed(() =>
  props.card.items.find(i => i.id.startsWith('button.') && i.pressable && /(cancel_cooking_a_2_2|停止烹饪)/.test(i.id + ' ' + i.name)) ??
  props.card.items.find(i => i.id.startsWith('button.') && i.pressable && /(cooking_cancel|取消烹饪)/.test(i.id + ' ' + i.name))
)

const modes = [
  {id: 1 as const, label: '精煮饭', hint: '约 1 小时', icon: 'fine' as const, tone: 'amber' as const},
  {id: 2 as const, label: '快煮饭', hint: '约 30 分钟', icon: 'quick' as const, tone: 'blue' as const},
  {id: 3 as const, label: '煮粥', hint: '约 1.5 小时', icon: 'porridge' as const, tone: 'green' as const}
]

const selectedModeId = ref<1 | 2 | 3>(1)
const selectedMode = computed(() => modes.find(m => m.id === selectedModeId.value) ?? modes[0]!)

const stopLabel = computed(() =>
  isWarming.value ? '结束保温' : isScheduled.value ? '取消预约' : '停止烹饪'
)

function startSelected() {
  if (!startNotify.value || locked.value || noPan.value || isWorking.value) return
  void startRiceCooker(startNotify.value.id, selectedModeId.value)
}

function stopCurrent() {
  if (!stopButton.value || locked.value) return
  void pressButton(stopButton.value.id)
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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box cooker-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="c-head">
          <span class="c-icon">
            <DeviceGlyph kind="cooker" :active="isWorking"/>
          </span>
          <div class="c-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭电饭锅面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Minimalist Status Hero -->
      <section class="c-hero" :class="heroTone">
        <div class="c-status-word">{{statusText}}</div>
        <div class="c-pills">
          <span v-if="durationPill" class="c-pill accent">{{durationPill}}</span>
          <span v-if="noPan" class="c-pill warn">未放内胆</span>
          <span v-else-if="hasPan" class="c-pill">已放内胆</span>
          <span v-if="online && autoKeepWarm" class="c-pill">自动保温开</span>
          <span v-if="tasteLabel" class="c-pill">口感 {{tasteLabel}}</span>
        </div>
        <p v-if="faultText" class="c-fault">
          <AlertTriangle :size="14"/>
          <span>{{faultText}}</span>
        </p>
      </section>

      <!-- Core Modes (精煮饭 / 快煮饭 / 煮粥 / 保温) -->
      <section v-if="startNotify || stopButton" class="c-card">
        <div class="c-card-head">
          <h4>烹饪模式</h4>
          <span class="c-hint">{{selectedMode.label}} · {{selectedMode.hint}}</span>
        </div>

        <div class="mode-grid">
          <button
            v-for="m in modes"
            :key="m.id"
            type="button"
            class="mode-btn"
            :class="[m.tone, {selected: selectedModeId === m.id}]"
            :disabled="locked || isWorking"
            @click="selectedModeId = m.id"
          >
            <span class="mode-orb">
              <Sparkles v-if="m.icon === 'fine'" :size="20" :stroke-width="2.1"/>
              <Zap v-else-if="m.icon === 'quick'" :size="20" :stroke-width="2.1"/>
              <Soup v-else :size="20" :stroke-width="2"/>
            </span>
            <b>{{m.label}}</b>
            <small>{{m.hint}}</small>
          </button>
        </div>

        <button
          v-if="isWorking && stopButton"
          type="button"
          class="c-cta stop"
          :disabled="locked"
          @click="stopCurrent"
        >
          <Square :size="15" fill="currentColor"/>
          <span>{{stopLabel}}</span>
        </button>

        <button
          v-else-if="startNotify"
          type="button"
          class="c-cta start"
          :disabled="locked || noPan || isWorking"
          @click="startSelected"
        >
          <Play :size="16" fill="currentColor"/>
          <span>{{noPan ? '请先放入内胆' : `开始${selectedMode.label}`}}</span>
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

.cooker-sheet {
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

.c-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.c-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.c-meta {
  flex: 1;
  min-width: 0;
}

.c-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.c-meta small {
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
.c-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 22px 16px 18px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f7 0%, #edf2f4 100%);
  text-align: center;
}

.c-hero.cooking {
  background: linear-gradient(180deg, #fff6ea 0%, #faf3e8 100%);
}

.c-hero.warming {
  background: linear-gradient(180deg, #fef9ec 0%, #f9f3e2 100%);
}

.c-hero.done {
  background: linear-gradient(180deg, #effaf6 0%, #e7f6f1 100%);
}

.c-hero.error {
  background: linear-gradient(180deg, #fef2f1 0%, #fde5e3 100%);
}

.c-status-word {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--ink-primary);
}

.c-hero.cooking .c-status-word {
  color: #d67422;
}

.c-hero.warming .c-status-word {
  color: #c28016;
}

.c-hero.done .c-status-word {
  color: var(--teal-800);
}

.c-hero.error .c-status-word {
  color: #c9382b;
}

.c-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 12px;
}

.c-pill {
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.c-pill.accent {
  background: #fdebd4;
  color: #b85d12;
}

.c-pill.warn {
  background: #fdeae8;
  color: #c9382b;
}

.c-fault {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 10px 0 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--danger-bg);
  color: var(--danger-text);
  font-size: 12px;
  font-weight: 600;
}

/* Modes Card */
.c-card {
  flex: none;
  padding: 14px 15px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.c-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.c-card-head h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.c-hint {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.mode-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.mode-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px 6px 11px;
  border-radius: 15px;
  background: #ffffff;
  color: var(--ink-secondary);
  box-shadow: inset 0 0 0 1.5px transparent;
  transition: transform 140ms var(--ease-out), box-shadow 180ms ease, background-color 180ms ease;
}

.mode-btn:active:not(:disabled) {
  transform: scale(0.95);
}

.mode-btn:disabled {
  opacity: 0.55;
}

.mode-btn b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.mode-btn small {
  font-size: 10.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.mode-orb {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: #eef2f4;
  color: #617078;
  transition: background 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.mode-btn.amber .mode-orb {
  background: #fef3dc;
  color: #e0911b;
}

.mode-btn.blue .mode-orb {
  background: #e5f2fe;
  color: #2f8de4;
}

.mode-btn.green .mode-orb {
  background: #e7f6e6;
  color: #4aa83b;
}

.mode-btn.selected {
  background: #ffffff;
  box-shadow: inset 0 0 0 1.8px var(--teal-600), 0 4px 12px rgba(23, 142, 121, 0.1);
}

.mode-btn.selected.amber .mode-orb {
  background: linear-gradient(135deg, #f3a628, #f7bd4a);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(243, 166, 40, 0.32);
}

.mode-btn.selected.blue .mode-orb {
  background: linear-gradient(135deg, #3294ed, #57b0f8);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(50, 148, 237, 0.3);
}

.mode-btn.selected.green .mode-orb {
  background: linear-gradient(135deg, #4db53d, #70ca58);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(77, 181, 61, 0.3);
}

.c-cta {
  margin-top: 13px;
  width: 100%;
  height: 46px;
  border-radius: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  transition: transform 140ms var(--ease-out), opacity 160ms ease;
}

.c-cta:active:not(:disabled) {
  transform: scale(0.985);
}

.c-cta:disabled {
  opacity: 0.48;
  cursor: default;
}

.c-cta.start {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 4px 14px rgba(23, 142, 121, 0.24);
}

.c-cta.stop {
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
