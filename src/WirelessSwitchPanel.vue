<script setup lang="ts">
import {computed, onMounted, ref, watch, type Component} from 'vue'
import {X, Battery, BatteryWarning, ChevronDown, RefreshCw, Zap} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {
  status,
  fetchRelatedAutomations,
  resolveAutomation,
  type cards,
  type RelatedAutomationsResult
} from './home'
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

const modeText = computed(() => {
  if (!online.value) return '未连接'
  const item = props.card.items.find(i => !i.id.startsWith('event.') && isValid(i) && i.name.endsWith('模式'))
  return item?.display || '无线按键'
})

const GESTURE_RE = /(左键单击|左键双击|左键长按|右键单击|右键双击|右键长按|中键单击|中键双击|中键长按|同时单击|同时双击|同时长按|同时按|单击|双击|三击|长按|旋转)/
const GESTURE_ORDER = [
  '单击', '双击', '三击', '长按',
  '左键单击', '左键双击', '左键长按',
  '中键单击', '中键双击', '中键长按',
  '右键单击', '右键双击', '右键长按',
  '同时单击', '同时双击', '同时长按', '同时按', '旋转'
]

const gestures = computed(() => {
  const found: {id: string, label: string, time: number | null}[] = []
  for (const item of props.card.items) {
    if (!item.id.startsWith('event.')) continue
    const clean = shortLabel(item.name)
    if (/(设备被重置|重置|reset|升级|绑定)/i.test(clean)) continue
    const match = clean.match(GESTURE_RE)
    const label = match
      ? match[1]!
      : clean.replace(/^(?:BLE专用开关传感器|无线开关传感器|开关传感器)\s*/, '').trim()
    if (!label) continue
    const ts = online.value && isValid(item) ? Date.parse(item.value) : NaN
    found.push({id: item.id, label, time: Number.isFinite(ts) ? ts : null})
  }
  return found.sort((a, b) => {
    const ia = GESTURE_ORDER.indexOf(a.label)
    const ib = GESTURE_ORDER.indexOf(b.label)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return 0
  })
})

const latestAction = computed(() => {
  let best: {id: string, label: string, time: number} | null = null
  for (const g of gestures.value) {
    if (g.time !== null && (!best || g.time > best.time)) {
      best = {id: g.id, label: g.label, time: g.time}
    }
  }
  return best
})

// Auto-read HA related automations per gesture entity and device
const related = ref<RelatedAutomationsResult>({byEntity: {}, byDevice: [], ok: false})
const loadingAuto = ref(false)
const loadedAuto = ref(false)
let loadSeq = 0

const gestureIdsKey = computed(() => gestures.value.map(g => g.id).join(','))

async function loadAutomations() {
  if (!online.value) return
  const seq = ++loadSeq
  loadingAuto.value = true
  try {
    const res = await fetchRelatedAutomations(props.card.id, gestures.value.map(g => g.id))
    if (seq !== loadSeq) return
    related.value = res
    loadedAuto.value = true
  } finally {
    if (seq === loadSeq) loadingAuto.value = false
  }
}

onMounted(() => { void loadAutomations() })
watch([() => props.card.id, online, gestureIdsKey], ([id, isOnline], [prevId]) => {
  if (id !== prevId) {
    related.value = {byEntity: {}, byDevice: [], ok: false}
    loadedAuto.value = false
  }
  if (isOnline) void loadAutomations()
})

const gestureRows = computed(() =>
  gestures.value.map(g => ({
    ...g,
    automations: (related.value.byEntity[g.id] ?? []).map(resolveAutomation)
  }))
)

const deviceAutomations = computed(() =>
  related.value.byDevice.map(resolveAutomation)
)

const totalAutoCount = computed(() => {
  const ids = new Set<string>()
  for (const row of gestureRows.value) for (const a of row.automations) ids.add(a.id)
  for (const a of deviceAutomations.value) ids.add(a.id)
  return ids.size
})

const hmFmt = new Intl.DateTimeFormat('zh-CN', {hour: '2-digit', minute: '2-digit', hour12: false})
const mdHmFmt = new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
function formatTime(ts: number) {
  const now = new Date()
  const d = new Date(ts)
  const sameDay = now.getFullYear() === d.getFullYear() && now.getMonth() === d.getMonth() && now.getDate() === d.getDate()
  return sameDay ? hmFmt.format(d) : mdHmFmt.format(d)
}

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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box ws-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="ws-head">
          <span class="ws-icon">
            <DeviceGlyph :kind="card.glyph" :active="false"/>
          </span>
          <div class="ws-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}} · 只读</small>
          </div>
          <button class="sheet-close" aria-label="关闭无线开关面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Tactile Wireless Button Hero -->
      <section class="ws-hero">
        <div class="keycap" aria-hidden="true">
          <span class="keycap-inner"><i/></span>
        </div>
        <strong class="ws-mode">{{modeText}}</strong>
        <p class="ws-sub">
          <template v-if="latestAction">
            最近触发：{{latestAction.label}} · {{formatTime(latestAction.time)}}
          </template>
          <template v-else>
            无线触发按键 · 仅用于联动自动化，无远程开关
          </template>
        </p>
      </section>

      <!-- Gesture Triggers & Auto-Read HA Automations -->
      <section v-if="gestureRows.length || deviceAutomations.length || loadingAuto" class="ws-card auto-card">
        <div class="card-head">
          <h4>按键联动</h4>
          <div class="head-right">
            <span v-if="totalAutoCount" class="auto-count">{{totalAutoCount}} 条</span>
            <button
              type="button"
              class="icon-btn"
              :disabled="!online || loadingAuto"
              aria-label="刷新关联自动化"
              @click="loadAutomations"
            >
              <RefreshCw :size="14" :class="{spinning: loadingAuto}"/>
            </button>
          </div>
        </div>

        <div class="gesture-list">
          <div v-for="g in gestureRows" :key="g.id" class="gesture-item">
            <div class="g-left">
              <span
                class="g-badge"
                :class="{lit: latestAction?.id === g.id, bound: g.automations.some(a => a.enabled)}"
              >{{g.label}}</span>
              <small v-if="g.time !== null" class="g-time">{{formatTime(g.time)}}</small>
            </div>

            <div class="g-right">
              <span v-if="loadingAuto && !loadedAuto" class="auto-muted">读取中…</span>
              <span v-else-if="!online" class="auto-muted">未连接</span>
              <template v-else-if="g.automations.length">
                <span
                  v-for="a in g.automations"
                  :key="a.id"
                  class="auto-chip"
                  :class="{off: !a.enabled}"
                >
                  <Zap :size="12" aria-hidden="true"/>
                  <span class="auto-name">{{a.name}}</span>
                  <em v-if="!a.enabled">停用</em>
                </span>
              </template>
              <span v-else-if="loadedAuto && !related.ok" class="auto-muted">读取失败</span>
              <span v-else class="auto-muted">未关联</span>
            </div>
          </div>

          <div v-if="deviceAutomations.length" class="gesture-item">
            <div class="g-left">
              <span class="g-badge dev">设备联动</span>
            </div>
            <div class="g-right">
              <span
                v-for="a in deviceAutomations"
                :key="a.id"
                class="auto-chip"
                :class="{off: !a.enabled}"
              >
                <Zap :size="12" aria-hidden="true"/>
                <span class="auto-name">{{a.name}}</span>
                <em v-if="!a.enabled">停用</em>
              </span>
            </div>
          </div>
        </div>

        <p v-if="loadedAuto && online && related.ok && !totalAutoCount" class="auto-foot">
          仅自动读取 HA 中的自动化，米家 App 内联动不会同步
        </p>
        <p v-else-if="loadedAuto && online && !related.ok" class="auto-foot">
          暂未能读取 HA 关联自动化，可点右上角重试
        </p>
      </section>

      <!-- Battery Card -->
      <section v-if="batteryInfo" class="ws-card bat-card" :class="{low: batteryInfo.low}">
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
  z-index: 30;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.ws-sheet {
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

.ws-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.ws-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.ws-meta {
  flex: 1;
  min-width: 0;
}

.ws-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.ws-meta small {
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

/* Tactile Hero */
.ws-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 18px 16px 17px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f8 0%, #eef2f4 100%);
  text-align: center;
}

.keycap {
  width: 74px;
  height: 74px;
  padding: 6px;
  border-radius: 22px;
  background: linear-gradient(155deg, #ffffff 0%, #e9edf1 100%);
  box-shadow:
    0 10px 24px rgba(15, 28, 36, 0.08),
    0 2px 6px rgba(15, 28, 36, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.95);
  display: grid;
  place-items: center;
}

.keycap-inner {
  width: 100%;
  height: 100%;
  border-radius: 16px;
  background: linear-gradient(180deg, #fafbfc 0%, #f1f4f7 100%);
  box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.9), 0 1px 3px rgba(15, 28, 36, 0.06);
  display: grid;
  place-items: center;
}

.keycap-inner i {
  display: block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #cbd4db;
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.12);
}

.ws-mode {
  margin-top: 12px;
  font-size: 17.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.ws-sub {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--ink-muted);
}

/* Shared Cards */
.ws-card {
  flex: none;
  padding: 14px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

/* Gesture Automation Card */
.auto-card {
  padding: 13px 15px 12px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.card-head h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.head-right {
  display: flex;
  align-items: center;
  gap: 7px;
}

.auto-count {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--teal-700);
  background: #e1f4f0;
  padding: 2px 8px;
  border-radius: 999px;
}

.icon-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-secondary);
}

.icon-btn:disabled {
  opacity: 0.45;
}

.spinning {
  animation: spin 0.9s linear infinite;
}

.gesture-list {
  display: flex;
  flex-direction: column;
}

.gesture-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.gesture-item:first-child {
  border-top: 0;
  padding-top: 6px;
}

.g-left {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  flex: none;
}

.g-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 52px;
  padding: 4px 11px;
  border-radius: 999px;
  background: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 28, 36, 0.04);
}

.g-badge.bound {
  background: #e6f5f2;
  color: var(--teal-800);
}

.g-badge.lit {
  background: var(--teal-600);
  color: #ffffff;
}

.g-badge.dev {
  background: #edf1f4;
  color: var(--ink-secondary);
  font-size: 12px;
}

.g-time {
  padding-left: 3px;
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.g-right {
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
  gap: 5px;
  max-width: 100%;
  padding: 5px 10px;
  border-radius: 10px;
  background: #ffffff;
  color: var(--ink-primary);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
  box-shadow: 0 1px 2px rgba(15, 28, 36, 0.05);
}

.auto-chip svg {
  color: var(--teal-600);
  flex: none;
}

.auto-chip .auto-name {
  min-width: 0;
  overflow-wrap: anywhere;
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
  font-style: normal;
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(15, 28, 36, 0.07);
  color: var(--ink-muted);
  flex: none;
}

.auto-muted {
  font-size: 12px;
  color: var(--ink-muted);
  opacity: 0.78;
}

.auto-foot {
  margin: 6px 0 0;
  padding-top: 8px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
  font-size: 11.5px;
  color: var(--ink-muted);
  opacity: 0.85;
  text-align: center;
}

/* Battery Card */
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

@keyframes spin {
  to { transform: rotate(360deg); }
}
</style>
