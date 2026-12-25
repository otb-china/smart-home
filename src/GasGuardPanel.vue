<script setup lang="ts">
import {computed, onMounted, ref, watch, type Component} from 'vue'
import {X, ChevronDown, RefreshCw, ShieldCheck, AlertTriangle} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {status, fetchGasGuardLogs, type cards, type GasGuardLogEntry} from './home'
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

const statusItem = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('sensor.') &&
    /(工作状态|监测状态|运行状态|状态$)/.test(shortLabel(i.name)) &&
    !/(电池|自检|故障)/.test(shortLabel(i.name))
  )
)

const concItem = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('sensor.') &&
    /(天然气浓度|燃气浓度|浓度|%LEL|烟雾浓度)/i.test(shortLabel(i.name))
  )
)

const statusText = computed(() => {
  if (!online.value) return '未连接'
  if (statusItem.value && isValid(statusItem.value)) return statusItem.value.display
  return props.card.active ? '监测异常' : '监测正常'
})

const concentrationNum = computed<number | null>(() => {
  if (!online.value || !concItem.value || !isValid(concItem.value)) return null
  const n = Number.parseFloat(concItem.value.value)
  return Number.isFinite(n) ? Math.max(0, n) : null
})

const concentrationText = computed(() => {
  if (!online.value || !concItem.value || !isValid(concItem.value)) return ''
  const raw = concItem.value.display.trim()
  if (/lel/i.test(raw)) return raw
  const isLel = /lel/i.test(concItem.value.name) || /lel/i.test(concItem.value.unit)
  return isLel ? `${raw} LEL` : raw
})

// Visual fill on a 0~20% LEL safety scale (Xiaomi gas guard alarms around 8~10% LEL)
const concMeterPct = computed(() => {
  if (concentrationNum.value === null) return 0
  return Math.max(4, Math.min(100, Math.round((concentrationNum.value / 20) * 100)))
})

const heroTone = computed<'ok' | 'warn' | 'alert' | 'off'>(() => {
  if (!online.value) return 'off'
  const text = statusText.value
  if (props.card.active || /(报警|告警|泄漏|超标|高浓度|故障|alarm|leak|fault)/i.test(text)) return 'alert'
  if (/(预热|自检|测试|异常|离线|preheat|warm|check)/i.test(text)) return 'warn'
  return 'ok'
})

const heroSubLabel = computed(() => {
  if (!online.value) return '当前未连接中枢'
  if (heroTone.value === 'alert') return '请立即关闭气阀并开窗通风'
  if (heroTone.value === 'warn') return '设备状态检测中'
  return '实时守护中'
})

// Recent sensing records (show latest HA recorded transitions directly; gas guards rarely change state daily)
const logs = ref<GasGuardLogEntry[]>([])
const loadingLogs = ref(false)
const showAllLogs = ref(false)
let loadSeq = 0

const fallbackLogs = computed<GasGuardLogEntry[]>(() => {
  if (!online.value || !statusItem.value || !isValid(statusItem.value) || !statusItem.value.lastChanged) return []
  const ts = Date.parse(statusItem.value.lastChanged)
  if (!Number.isFinite(ts)) return []
  return [{
    id: `fb:${statusItem.value.id}`,
    time: ts,
    title: statusText.value,
    tone: heroTone.value === 'off' ? 'ok' : heroTone.value
  }]
})

const allLogs = computed(() => (logs.value.length ? logs.value : fallbackLogs.value))
const visibleLogs = computed(() => showAllLogs.value ? allLogs.value : allLogs.value.slice(0, 5))

async function loadLogs() {
  if (!online.value || !statusItem.value) return
  const seq = ++loadSeq
  loadingLogs.value = true
  try {
    const res = await fetchGasGuardLogs([statusItem.value.id], 240)
    if (seq === loadSeq) logs.value = res
  } finally {
    if (seq === loadSeq) loadingLogs.value = false
  }
}

onMounted(() => { void loadLogs() })
watch([() => props.card.id, online], ([id, isOnline], [prevId]) => {
  if (id !== prevId) {
    logs.value = []
    showAllLogs.value = false
  }
  if (isOnline) void loadLogs()
})

const hmsFmt = new Intl.DateTimeFormat('zh-CN', {hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false})
const mdHmFmt = new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
function formatLogTime(ts: number) {
  const now = new Date()
  const d = new Date(ts)
  const sameDay = now.getFullYear() === d.getFullYear() && now.getMonth() === d.getMonth() && now.getDate() === d.getDate()
  if (sameDay) return hmsFmt.format(d)
  const yest = new Date(now)
  yest.setDate(now.getDate() - 1)
  const isYesterday = yest.getFullYear() === d.getFullYear() && yest.getMonth() === d.getMonth() && yest.getDate() === d.getDate()
  return isYesterday ? `昨天 ${hmsFmt.format(d)}` : mdHmFmt.format(d)
}

const showRaw = ref(false)
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box gas-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="g-head">
          <span class="g-icon" :class="{alert: heroTone === 'alert'}">
            <DeviceGlyph kind="gas" :active="heroTone === 'alert'"/>
          </span>
          <div class="g-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}} · 只读</small>
          </div>
          <button class="sheet-close" aria-label="关闭天然气卫士面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Clean Architectural Status Hero -->
      <section class="g-hero" :class="heroTone">
        <div class="hero-top">
          <span class="status-badge" :class="heroTone">
            <AlertTriangle v-if="heroTone === 'alert' || heroTone === 'warn'" :size="13"/>
            <ShieldCheck v-else :size="13"/>
            <span>{{heroSubLabel}}</span>
          </span>
        </div>

        <strong class="guard-word">{{statusText}}</strong>

        <div v-if="concentrationText" class="conc-panel">
          <div class="conc-row">
            <span class="conc-label">当前燃气浓度</span>
            <b class="conc-val" :class="heroTone">{{concentrationText}}</b>
          </div>
          <div class="conc-track" aria-hidden="true">
            <span class="conc-fill" :class="heroTone" :style="{width: concMeterPct + '%'}"></span>
          </div>
        </div>
      </section>

      <!-- Sensing Records Card -->
      <section class="g-card">
        <div class="card-head">
          <h4>感应记录</h4>
          <div class="head-right">
            <button
              v-if="allLogs.length > 5"
              type="button"
              class="text-btn"
              @click="showAllLogs = !showAllLogs"
            >{{showAllLogs ? '收起' : `全部 (${allLogs.length})`}}</button>
            <button
              type="button"
              class="icon-btn"
              :disabled="!online || loadingLogs"
              aria-label="刷新感应记录"
              @click="loadLogs"
            >
              <RefreshCw :size="14" :class="{spinning: loadingLogs}"/>
            </button>
          </div>
        </div>

        <p v-if="loadingLogs && !allLogs.length" class="log-empty">正在读取感应记录…</p>
        <p v-else-if="!allLogs.length" class="log-empty">暂无状态变化记录</p>

        <ol v-else class="timeline">
          <li v-for="(item, idx) in visibleLogs" :key="item.id" class="tl-row">
            <time class="tl-time">{{formatLogTime(item.time)}}</time>
            <span class="tl-axis" :class="{last: idx === visibleLogs.length - 1}" aria-hidden="true">
              <i class="tl-dot" :class="item.tone"></i>
            </span>
            <span class="tl-title" :class="item.tone">{{item.title}}</span>
          </li>
        </ol>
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

.gas-sheet {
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

.g-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.g-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.g-meta {
  flex: 1;
  min-width: 0;
}

.g-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.g-meta small {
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

/* Clean Architectural Status Hero */
.g-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 18px 16px 15px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f2f9f7 0%, #e9f3f0 100%);
  text-align: center;
}

.g-hero.warn {
  background: linear-gradient(180deg, #fdf8ee 0%, #f8eed8 100%);
}

.g-hero.alert {
  background: linear-gradient(180deg, #fef2f1 0%, #fde3e0 100%);
}

.g-hero.off {
  background: linear-gradient(180deg, #f3f5f7 0%, #eceff2 100%);
}

.hero-top {
  display: flex;
  justify-content: center;
}

.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  color: var(--teal-700);
  font-size: 12px;
  font-weight: 600;
}

.status-badge.warn {
  color: #b56a12;
}

.status-badge.alert {
  background: rgba(220, 56, 44, 0.12);
  color: #c9382b;
}

.status-badge.off {
  color: var(--ink-muted);
}

.guard-word {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--ink-primary);
  line-height: 1.2;
}

.g-hero.warn .guard-word {
  color: #b56a12;
}

.g-hero.alert .guard-word {
  color: #c9382b;
}

.g-hero.off .guard-word {
  color: var(--ink-muted);
}

.conc-panel {
  width: 100%;
  margin-top: 4px;
  padding: 10px 13px 11px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.86);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.conc-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.conc-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.conc-val {
  font-size: 14px;
  font-weight: 700;
  color: var(--teal-700);
  font-variant-numeric: tabular-nums;
}

.conc-val.warn {
  color: #b56a12;
}

.conc-val.alert {
  color: #c9382b;
}

.conc-track {
  height: 5px;
  border-radius: 999px;
  background: rgba(20, 56, 60, 0.08);
  overflow: hidden;
}

.conc-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #27a893, #177b6f);
  transition: width 240ms ease;
}

.conc-fill.warn {
  background: linear-gradient(90deg, #e5a031, #cf7a15);
}

.conc-fill.alert {
  background: linear-gradient(90deg, #e55c4e, #c9382b);
}

/* Timeline Card */
.g-card {
  flex: none;
  padding: 13px 15px 12px;
  border-radius: 18px;
  background: #f5f7f8;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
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
  gap: 8px;
}

.text-btn {
  font-size: 12px;
  font-weight: 600;
  color: var(--teal-700);
  padding: 2px 6px;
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

.log-empty {
  margin: 4px 0 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
  text-align: center;
  padding: 10px 0;
}

.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
}

.tl-row {
  display: grid;
  grid-template-columns: 76px 18px 1fr;
  align-items: stretch;
  min-height: 32px;
}

.tl-time {
  font-size: 12.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  padding-top: 2px;
}

.tl-axis {
  position: relative;
  display: flex;
  justify-content: center;
}

.tl-axis::after {
  content: '';
  position: absolute;
  top: 13px;
  bottom: -6px;
  width: 1.5px;
  background: #dde3e7;
}

.tl-axis.last::after {
  display: none;
}

.tl-dot {
  position: relative;
  z-index: 1;
  margin-top: 6px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--teal-500);
  flex: none;
}

.tl-dot.warn {
  background: #df9627;
}

.tl-dot.alert {
  background: #dc4c3e;
}

.tl-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
  padding: 1px 0 10px 6px;
}

.tl-title.warn {
  color: #a96310;
}

.tl-title.alert {
  color: #c9382b;
  font-weight: 600;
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
