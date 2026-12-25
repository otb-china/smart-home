<script setup lang="ts">
import {computed, onMounted, ref, watch, type Component} from 'vue'
import {X, ChevronDown, Search, RefreshCw, Sun, Battery, BatteryWarning} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {status, fetchPresenceLogs, type cards, type PresenceLogEntry} from './home'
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

// Primary occupancy status (strictly from the verified presence binary_sensor)
const presenceItem = computed(() => props.card.items.find(i => i.presence))
const stateLabel = computed(() => {
  if (!online.value) return '未连接'
  return props.card.presence || presenceItem.value?.display || '未知'
})
const isOccupied = computed(() => online.value && stateLabel.value === '有人')
const isEmpty = computed(() => online.value && stateLabel.value === '无人')

// Illuminance (lux + brightness tier matching Mi Home: 黑暗 / 适宜 / 明亮)
const illuminance = computed(() => {
  if (!online.value) return null
  const luxItem = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    (i.deviceClass === 'illuminance' || /光照度|照度|亮度/.test(shortLabel(i.name))) &&
    !/开关|报警|告警|阈值|模式/.test(shortLabel(i.name))
  )
  if (!luxItem) return null
  const num = Number.parseFloat(luxItem.value)
  if (!Number.isFinite(num)) {
    return {tier: luxItem.display, lux: '', tone: 'mid' as const}
  }
  const rounded = Math.round(num)
  const tier = rounded <= 50 ? '黑暗' : rounded <= 300 ? '适宜' : '明亮'
  const tone = rounded <= 50 ? 'dark' as const : rounded <= 300 ? 'mid' as const : 'bright' as const
  return {tier, lux: `${rounded} (lux)`, tone}
})

// Informational duration matching the current live occupancy state
const durationHint = computed(() => {
  if (!online.value || (!isOccupied.value && !isEmpty.value)) return ''
  const targetSuffix = isOccupied.value ? '有人持续时长' : '无人持续时长'
  const item = props.card.items.find(i => isValid(i) && i.name.endsWith(targetSuffix))
  if (!item) return ''
  const num = Number.parseFloat(item.value)
  if (Number.isFinite(num) && num <= 0) return ''
  return /(有人|无人)/.test(item.display)
    ? item.display
    : `已持续${isOccupied.value ? '有人' : '无人'} ${item.display}`
})

// Battery info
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
  return {
    pct,
    display: item?.display ?? (low ? '偏低' : '正常'),
    low
  }
})

// Sensing timeline logs (defaults to today's latest records; optional 24h view)
const logs = ref<PresenceLogEntry[]>([])
const loadingLogs = ref(false)
const showAllLogs = ref(false)
const show24h = ref(false)

function startOfTodayMs() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

const historyTargets = computed(() => {
  const targets: Item[] = []
  if (presenceItem.value) targets.push(presenceItem.value)
  for (const item of props.card.items) {
    if (item.id === presenceItem.value?.id) continue
    const label = shortLabel(item.name)
    if (item.id.startsWith('event.') && !/(光照|亮度|变亮|变暗|电量|电池|按键|点击|重置|reset)/i.test(label)) {
      targets.push(item)
    } else if (item.id.startsWith('sensor.') && /(无人持续时长|有人持续时长)/.test(label)) {
      targets.push(item)
    }
  }
  return targets
})

const fallbackLogs = computed<PresenceLogEntry[]>(() => {
  if (!online.value) return []
  const list: PresenceLogEntry[] = []
  for (const item of historyTargets.value) {
    if (!isValid(item)) continue
    if (item.id.startsWith('event.')) {
      const ts = Date.parse(item.value)
      if (!Number.isFinite(ts)) continue
      const label = shortLabel(item.name)
      list.push({
        id: `fb:${item.id}`,
        time: ts,
        title: label,
        active: /有人|移动|进入|接近/.test(label) && !/无人/.test(label)
      })
    } else if (item.id === presenceItem.value?.id && item.lastChanged) {
      const ts = Date.parse(item.lastChanged)
      if (!Number.isFinite(ts)) continue
      list.push({
        id: `fb:${item.id}`,
        time: ts,
        title: item.value === 'on' ? '检测到有人' : '变为无人',
        active: item.value === 'on'
      })
    }
  }
  return list.sort((a, b) => b.time - a.time)
})

const displayLogs = computed(() => (logs.value.length ? logs.value : fallbackLogs.value))
const todayLogs = computed(() => {
  const todayStart = startOfTodayMs()
  return displayLogs.value.filter(item => item.time >= todayStart)
})
const hasEarlierLogs = computed(() => displayLogs.value.length > todayLogs.value.length)
const activeLogs = computed(() => show24h.value ? displayLogs.value : todayLogs.value)
const visibleLogs = computed(() => showAllLogs.value ? activeLogs.value : activeLogs.value.slice(0, 4))

async function loadLogs() {
  if (!online.value || !historyTargets.value.length) return
  loadingLogs.value = true
  try {
    const ids = historyTargets.value.map(i => i.id)
    const nameMap: Record<string, string> = {}
    for (const i of historyTargets.value) nameMap[i.id] = i.name
    logs.value = await fetchPresenceLogs(props.card.name, ids, nameMap, presenceItem.value?.id, 24)
  } finally {
    loadingLogs.value = false
  }
}

onMounted(() => { void loadLogs() })
watch(() => props.card.id, () => {
  logs.value = []
  showAllLogs.value = false
  show24h.value = false
  void loadLogs()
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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box presence-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="p-head">
          <span class="p-icon">
            <DeviceGlyph kind="presence" :active="isOccupied"/>
          </span>
          <div class="p-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}} · 只读</small>
          </div>
          <button class="sheet-close" aria-label="关闭人在传感器面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Concentric Radar Hero (Mi Home inspired) -->
      <section class="p-hero" :class="{occupied: isOccupied, empty: isEmpty}">
        <div class="radar-halo" aria-hidden="true">
          <span class="halo r3"></span>
          <span class="halo r2"></span>
          <span class="halo r1"></span>
          <strong class="radar-word">{{stateLabel}}</strong>
        </div>

        <div v-if="illuminance" class="lux-block">
          <b class="lux-tier" :class="illuminance.tone">
            <Sun v-if="illuminance.tone === 'bright'" :size="16" :stroke-width="2.1"/>
            <span>{{illuminance.tier}}</span>
          </b>
          <small v-if="illuminance.lux">{{illuminance.lux}}</small>
        </div>

        <span v-if="durationHint" class="dur-pill">{{durationHint}}</span>
      </section>

      <!-- Sensing Timeline Card -->
      <section class="p-card">
        <div class="card-head">
          <h4>{{show24h ? '近 24 小时感应记录' : '今日感应记录'}}</h4>
          <div class="head-right">
            <button
              v-if="hasEarlierLogs"
              type="button"
              class="text-btn"
              @click="show24h = !show24h; showAllLogs = false"
            >{{show24h ? '仅看今日' : `近24h (${displayLogs.length})`}}</button>
            <button
              v-if="activeLogs.length > 4"
              type="button"
              class="text-btn"
              @click="showAllLogs = !showAllLogs"
            >{{showAllLogs ? '收起' : `全部 (${activeLogs.length})`}}</button>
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

        <p v-if="loadingLogs && !activeLogs.length" class="log-empty">正在读取今日感应记录…</p>
        <p v-else-if="!activeLogs.length" class="log-empty">今日暂无感应记录</p>

        <ol v-else class="timeline">
          <li v-for="(item, idx) in visibleLogs" :key="item.id" class="tl-row">
            <time class="tl-time">{{formatLogTime(item.time)}}</time>
            <span class="tl-axis" :class="{last: idx === visibleLogs.length - 1}" aria-hidden="true">
              <i class="tl-dot" :class="{active: item.active}"></i>
            </span>
            <span class="tl-title" :class="{active: item.active}">{{item.title}}</span>
          </li>
        </ol>
      </section>

      <!-- Battery Card -->
      <section v-if="batteryInfo" class="p-card bat-card" :class="{low: batteryInfo.low}">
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

      <!-- Collapsible All Raw Entities -->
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

.presence-sheet {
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

.p-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.p-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.p-meta {
  flex: 1;
  min-width: 0;
}

.p-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.p-meta small {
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

/* Concentric Radar Hero */
.p-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 16px 18px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f8 0%, #f7f9fa 100%);
  text-align: center;
}

.p-hero.occupied {
  background: linear-gradient(180deg, #ebf9f5 0%, #f4fbf9 100%);
}

.p-hero.empty {
  background: linear-gradient(180deg, #eff5fa 0%, #f6f9fb 100%);
}

.radar-halo {
  position: relative;
  width: 158px;
  height: 158px;
  display: grid;
  place-items: center;
}

.halo {
  position: absolute;
  border-radius: 50%;
}

.halo.r3 {
  inset: 0;
  background: radial-gradient(circle, rgba(164, 194, 218, 0.22) 0%, rgba(164, 194, 218, 0.04) 70%, transparent 100%);
}

.halo.r2 {
  inset: 16px;
  background: rgba(214, 232, 246, 0.45);
}

.halo.r1 {
  inset: 34px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 4px 16px rgba(24, 62, 82, 0.06);
}

.p-hero.occupied .halo.r3 {
  background: radial-gradient(circle, rgba(29, 161, 139, 0.26) 0%, rgba(29, 161, 139, 0.05) 70%, transparent 100%);
}

.p-hero.occupied .halo.r2 {
  background: rgba(182, 236, 224, 0.55);
}

.radar-word {
  position: relative;
  z-index: 1;
  font-size: 27px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ink-primary);
}

.p-hero.occupied .radar-word {
  color: var(--teal-800);
}

.lux-block {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.lux-tier {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 18px;
  font-weight: 600;
  color: var(--ink-primary);
}

.lux-tier.bright svg {
  color: #e09a24;
}

.lux-tier.dark {
  color: var(--ink-secondary);
}

.lux-block small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.dur-pill {
  margin-top: 10px;
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-secondary);
}

/* Cards */
.p-card {
  flex: none;
  padding: 14px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.card-head h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink-primary);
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
  padding: 2px 4px;
}

.icon-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #e9eff1;
  color: var(--ink-secondary);
}

.spinning {
  animation: p-spin 0.9s linear infinite;
}

.log-empty {
  margin: 4px 0 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
}

/* Sensing Timeline */
.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
}

.tl-row {
  display: grid;
  grid-template-columns: auto 18px minmax(0, 1fr);
  align-items: stretch;
  gap: 0 10px;
}

.tl-time {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
  padding: 2px 0 14px;
  white-space: nowrap;
}

.tl-row:last-child .tl-time,
.tl-row:last-child .tl-title {
  padding-bottom: 2px;
}

.tl-axis {
  position: relative;
  display: flex;
  justify-content: center;
  padding-top: 8px;
}

.tl-axis:not(.last)::after {
  content: '';
  position: absolute;
  top: 15px;
  bottom: -6px;
  left: 50%;
  width: 1.5px;
  transform: translateX(-50%);
  background: #dce3e6;
}

.tl-dot {
  position: relative;
  z-index: 1;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #c5cfd4;
}

.tl-dot.active {
  background: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(31, 133, 120, 0.16);
}

.tl-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
  padding: 2px 0 14px;
  overflow-wrap: anywhere;
}

.tl-title.active {
  color: var(--teal-800);
  font-weight: 600;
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

@keyframes p-spin {
  to { transform: rotate(360deg); }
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
