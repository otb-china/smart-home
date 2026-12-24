<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {
  Lock, LockOpen, ShieldCheck, ShieldAlert, X, ChevronDown,
  Battery, BatteryWarning, RefreshCw, Bell, Search
} from 'lucide-vue-next'
import {
  status, fetchLockLogs,
  type cards, type LockLogEntry
} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number]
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
  s = s.replace(/^.*?(?:智能)?门锁\s*/, '').trim()
  return s || raw
}

// 1. Batteries (supports dual batteries: 干电池 + 锂电池)
const batteries = computed(() => {
  const list = props.card.items.filter(i =>
    (i.battery || /(电池电量|电池百分比|锂电池|干电池|猫眼电量|电量)$/.test(shortLabel(i.name))) &&
    !/(低电量|电量低|报警|告警|开关|阈值)/.test(i.name) &&
    isValid(i)
  )
  return list.map(i => {
    const raw = shortLabel(i.name)
    const label = /锂|猫眼/.test(raw)
      ? '猫眼锂电池'
      : list.length > 1
        ? '门锁干电池'
        : '电池电量'
    const num = Number.parseFloat(i.value)
    const pct = Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : null
    return {
      id: i.id,
      label,
      display: i.display,
      pct,
      low: pct !== null && pct <= 20
    }
  })
})

const lowBatteryAlert = computed(() =>
  batteries.value.some(b => b.low) ||
  props.card.items.some(i => isValid(i) && /(低电量|电量低)/.test(i.name) && i.value === 'on')
)

// 2. Hero status (strictly read-only)
const lockEntity = computed(() => props.card.items.find(i => i.id.startsWith('lock.') && isValid(i)))
const doorStateItem = computed(() =>
  props.card.items.find(i =>
    !i.id.startsWith('event.') &&
    /(门状态|门开关|门磁|门未关|虚掩|开门状态|关门状态)/.test(i.name) &&
    isValid(i)
  )
)
const boltStateItem = computed(() =>
  props.card.items.find(i =>
    !i.id.startsWith('event.') &&
    /(反锁|锁舌|门锁状态|锁状态|上锁状态)/.test(i.name) &&
    isValid(i)
  )
)
const alarmItem = computed(() =>
  props.card.items.find(i =>
    !i.id.startsWith('event.') &&
    /(防撬|异常告警|门锁异常|报警状态|强行|试错)/.test(i.name) &&
    isValid(i) &&
    (i.value === 'on' || /告警|异常|报警/.test(i.display))
  )
)

const heroStatus = computed<{title: string, sub: string, tone: 'safe' | 'warn' | 'neutral'}>(() => {
  if (!online.value) return {title: status.value, sub: '连接中枢后查看实时状态', tone: 'neutral'}
  if (alarmItem.value) {
    return {title: shortLabel(alarmItem.value.name), sub: '检测到门锁异常，请及时核实', tone: 'warn'}
  }
  if (lockEntity.value) {
    const v = lockEntity.value.value
    if (v === 'locked') {
      return {title: '已上锁', sub: lowBatteryAlert.value ? '电量偏低，请及时充电或更换电池' : '安全守护中', tone: lowBatteryAlert.value ? 'warn' : 'safe'}
    }
    if (v === 'unlocked' || v === 'jammed') {
      return {title: lockEntity.value.display, sub: '请确认房门已关好上锁', tone: 'warn'}
    }
  }
  const doorVal = doorStateItem.value?.display ?? ''
  const boltVal = boltStateItem.value?.display ?? ''
  if (/未关|打开|开启|虚掩|异常|超时|撬/.test(doorVal + ' ' + boltVal)) {
    return {title: doorVal || boltVal, sub: '请确认房门已关好上锁', tone: 'warn'}
  }
  if (/已关|关闭|已上锁|上锁|落锁|正常/.test(doorVal + ' ' + boltVal)) {
    return {
      title: /上锁|落锁/.test(boltVal) ? boltVal : '已上锁',
      sub: lowBatteryAlert.value ? '电量偏低，请及时充电或更换电池' : '安全守护中',
      tone: lowBatteryAlert.value ? 'warn' : 'safe'
    }
  }
  return {
    title: '门锁在线',
    sub: lowBatteryAlert.value ? '电量偏低，请及时充电或更换电池' : '只读监测中',
    tone: lowBatteryAlert.value ? 'warn' : 'safe'
  }
})

// 3. Concise core info tiles (non-battery meaningful read-only states)
const basicInfoCards = computed(() => {
  const batIds = new Set(batteries.value.map(b => b.id))
  const seen = new Set<string>()
  const list: {id: string, label: string, value: string, warn?: boolean}[] = []
  for (const i of props.card.items) {
    if (batIds.has(i.id) || seen.has(i.id) || !isValid(i) || i.id.startsWith('event.')) continue
    if (!/(门状态|门开关|门磁|锁舌|反锁|童锁|离家|布防|勿扰|防撬|虚掩|充电)/.test(i.name)) continue
    seen.add(i.id)
    const label = shortLabel(i.name).replace(/\s+/g, ' ')
    const warn = /(防撬|虚掩|未关|异常)/.test(label + i.display) && (i.value === 'on' || /异常|未关|虚掩/.test(i.display))
    list.push({id: i.id, label, value: i.display, warn})
  }
  return list.slice(0, 6)
})

// 4. Concise Door Lock Logs (Today / 3d / 7d)
const logDays = ref<1 | 3 | 7>(1)
const logsLoading = ref(false)
const fetchedLogs = ref<LockLogEntry[]>([])
let logReqSeq = 0

const logSourceItems = computed(() =>
  props.card.items.filter(i => {
    const domain = i.id.split('.')[0]
    if (domain === 'event' || domain === 'lock') return true
    if (domain !== 'binary_sensor' && domain !== 'sensor') return false
    if (/(电量|电池|电压|信号|RSSI|温度|音量|亮度|版本|固件|SSID|IP)/.test(i.name)) return false
    return /(门|锁|开|关|访客|逗留|门铃|按铃|告警|报警|异常|指纹|人脸|密码|NFC|钥匙|反锁|童锁|布防|徘徊|防撬|敲门)/.test(i.name)
  })
)

async function loadLogs() {
  if (!online.value || !logSourceItems.value.length) {
    fetchedLogs.value = []
    return
  }
  const seq = ++logReqSeq
  logsLoading.value = true
  const nameMap: Record<string, string> = {}
  for (const item of logSourceItems.value) nameMap[item.id] = item.name
  const res = await fetchLockLogs(logSourceItems.value.map(i => i.id), nameMap, logDays.value)
  if (seq !== logReqSeq) return
  fetchedLogs.value = res
  logsLoading.value = false
}

watch([online, logDays, () => props.card.id], () => {
  void loadLogs()
}, {immediate: true})

const mergedLogs = computed(() => {
  const start = new Date()
  if (logDays.value > 1) start.setDate(start.getDate() - (logDays.value - 1))
  start.setHours(0, 0, 0, 0)
  const startMs = start.getTime()

  const combined = [...fetchedLogs.value]
  for (const item of props.card.items) {
    if (!item.id.startsWith('event.') || !isValid(item)) continue
    const ts = Date.parse(item.value)
    if (!Number.isFinite(ts) || ts < startMs) continue
    if (combined.some(e => e.entityId === item.id && Math.abs(e.time - ts) <= 3000)) continue
    const base = shortLabel(item.name)
    const title = item.eventType && !/^(unknown|unavailable|triggered)$/i.test(item.eventType)
      ? (base && !item.eventType.includes(base) ? `${base} · ${item.eventType}` : item.eventType)
      : base
    const kind: LockLogEntry['kind'] = /(告警|报警|异常|撬|试错|胁迫|未关|虚掩)/.test(title + item.eventDetails)
      ? 'alert'
      : /(访客|逗留|门铃|按铃|徘徊)/.test(title + item.eventDetails)
        ? 'visitor'
        : /(开锁|解锁|人脸|指纹|密码|NFC|蓝牙|钥匙|上锁|反锁)/.test(title + item.eventDetails)
          ? 'unlock'
          : /(开门|关门)/.test(title)
            ? 'door'
            : 'other'
    combined.push({
      id: `live:${item.id}:${ts}`,
      time: ts,
      entityId: item.id,
      title,
      detail: item.eventDetails || '',
      kind
    })
  }
  return combined.sort((a, b) => b.time - a.time)
})

const timeFmt = new Intl.DateTimeFormat('zh-CN', {hour: '2-digit', minute: '2-digit', hour12: false})
const dateFmt = new Intl.DateTimeFormat('zh-CN', {month: 'numeric', day: 'numeric'})

function dayHeading(ts: number) {
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterdayStart = todayStart - 86400000
  if (ts >= todayStart) return '今天'
  if (ts >= yesterdayStart) return '昨天'
  return dateFmt.format(ts)
}

const groupedLogs = computed(() => {
  const groups: {day: string, items: (LockLogEntry & {clock: string})[]}[] = []
  const byDay = new Map<string, (LockLogEntry & {clock: string})[]>()
  for (const log of mergedLogs.value) {
    const day = dayHeading(log.time)
    let bucket = byDay.get(day)
    if (!bucket) {
      bucket = []
      byDay.set(day, bucket)
      groups.push({day, items: bucket})
    }
    bucket.push({...log, clock: timeFmt.format(log.time)})
  }
  return groups
})

// 5. Optional collapsible all entities with search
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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box lock-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-grabber" aria-hidden="true"></div>

      <!-- Header -->
      <div class="l-head">
        <span class="l-icon" :class="heroStatus.tone">
          <Lock v-if="heroStatus.tone !== 'warn'" :size="19" :stroke-width="1.95"/>
          <LockOpen v-else :size="19" :stroke-width="1.95"/>
        </span>
        <div class="l-meta">
          <h3>{{card.name}}</h3>
          <small>{{card.room}} · {{card.brand}} · 只读</small>
        </div>
        <button class="sheet-close" aria-label="关闭门锁面板" @click="emit('close')">
          <X :size="18"/>
        </button>
      </div>

      <!-- Hero Status + Dual Battery Overview -->
      <section class="hero-card" :class="heroStatus.tone">
        <div class="hero-state">
          <ShieldCheck v-if="heroStatus.tone === 'safe'" :size="20"/>
          <ShieldAlert v-else-if="heroStatus.tone === 'warn'" :size="20"/>
          <strong>{{heroStatus.title}}</strong>
        </div>
        <p class="hero-sub">{{heroStatus.sub}}</p>

        <div v-if="online && batteries.length" class="battery-row" :class="{single: batteries.length === 1}">
          <div v-for="b in batteries" :key="b.id" class="bat-card" :class="{low: b.low}">
            <div class="bat-top">
              <span class="bat-label">
                <BatteryWarning v-if="b.low" :size="14"/>
                <Battery v-else :size="14"/>
                {{b.label}}
              </span>
              <b>{{b.display}}</b>
            </div>
            <div v-if="b.pct !== null" class="bat-bar">
              <i :style="{width: b.pct + '%'}"/>
            </div>
          </div>
        </div>
      </section>

      <!-- Core Read-Only Info -->
      <section v-if="online && basicInfoCards.length" class="block-card">
        <h4 class="block-title">基础状态</h4>
        <div class="info-grid">
          <div v-for="item in basicInfoCards" :key="item.id" class="info-tile" :class="{warn: item.warn}">
            <span class="info-name">{{item.label}}</span>
            <b class="info-val">{{item.value}}</b>
          </div>
        </div>
      </section>

      <!-- Concise Activity Timeline -->
      <section class="block-card">
        <div class="logs-head">
          <h4 class="block-title">门锁记录</h4>
          <div class="logs-actions">
            <div class="day-tabs" role="tablist" aria-label="记录时间范围">
              <button
                v-for="d in ([{v: 1, l: '今天'}, {v: 3, l: '近3天'}, {v: 7, l: '近7天'}] as const)"
                :key="d.v"
                type="button"
                class="day-tab"
                :class="{active: logDays === d.v}"
                @click="logDays = d.v"
              >{{d.l}}</button>
            </div>
            <button
              type="button"
              class="icon-refresh"
              :disabled="!online || logsLoading"
              aria-label="刷新记录"
              @click="loadLogs"
            >
              <RefreshCw :size="13" :class="{spinning: logsLoading}"/>
            </button>
          </div>
        </div>

        <div v-if="logsLoading && !groupedLogs.length" class="logs-empty">正在读取记录…</div>
        <div v-else-if="!groupedLogs.length" class="logs-empty">
          {{logDays === 1 ? '今天暂无记录，可切换「近3天 / 近7天」查看' : `近 ${logDays} 天暂无记录`}}
        </div>
        <div v-else class="timeline-groups">
          <div v-for="g in groupedLogs" :key="g.day" class="timeline-group">
            <div class="day-label">{{g.day}}</div>
            <div class="timeline-list">
              <div v-for="entry in g.items" :key="entry.id" class="t-row" :class="entry.kind">
                <span class="t-time">{{entry.clock}}</span>
                <span class="t-axis" aria-hidden="true"><i class="t-dot"/></span>
                <div class="t-content">
                  <div class="t-title">
                    <Bell v-if="entry.kind === 'visitor'" :size="13" class="t-kind-icon"/>
                    <ShieldAlert v-else-if="entry.kind === 'alert'" :size="13" class="t-kind-icon"/>
                    <b>{{entry.title}}</b>
                  </div>
                  <small v-if="entry.detail" class="t-detail">{{entry.detail}}</small>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Slim Collapsible All Attributes -->
      <details class="all-entities">
        <summary>全部状态（{{card.items.length}} 项）<ChevronDown :size="16"/></summary>
        <label class="entity-search" data-no-sheet-dismiss>
          <Search :size="14"/>
          <input v-model="entityFilter" type="search" placeholder="筛选状态（如 电池、反锁、门铃）">
        </label>
        <div class="raw-list">
          <div v-for="i in filteredItems" :key="i.id" class="raw-row">
            <span class="raw-name">
              {{shortLabel(i.name)}}
              <small v-if="i.eventDetails" class="raw-sub">{{i.eventDetails}}</small>
            </span>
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

.lock-sheet {
  width: min(100%, 600px);
  max-height: 86dvh;
  display: flex;
  flex-direction: column;
  gap: 11px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 10px 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sheet-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 2px;
  flex: none;
}

.l-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.l-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: #eef4f6;
  color: var(--teal-700);
  flex: none;
}

.l-icon.warn {
  background: #fef3e2;
  color: #c27803;
}

.l-meta {
  flex: 1;
  min-width: 0;
}

.l-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.l-meta small {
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

/* Hero Status + Batteries */
.hero-card {
  padding: 16px 14px 14px;
  border-radius: 18px;
  background: linear-gradient(180deg, #eff7f7 0%, #f5f9f9 100%);
  text-align: center;
}

.hero-card.warn {
  background: linear-gradient(180deg, #fef6e8 0%, #fdfaf3 100%);
}

.hero-card.neutral {
  background: #f4f6f7;
}

.hero-state {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: var(--teal-700);
}

.hero-card.warn .hero-state {
  color: #c27803;
}

.hero-card.neutral .hero-state {
  color: var(--ink-secondary);
}

.hero-state strong {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 0.4px;
}

.hero-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--ink-secondary);
}

.battery-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
  text-align: left;
}

.battery-row.single {
  grid-template-columns: minmax(0, 1fr);
}

.bat-card {
  padding: 10px 11px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.92);
}

.bat-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.bat-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
  white-space: nowrap;
}

.bat-card b {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.bat-card.low .bat-label,
.bat-card.low b {
  color: #c27803;
}

.bat-bar {
  height: 5px;
  border-radius: 999px;
  background: #eaeff1;
  margin-top: 7px;
  overflow: hidden;
}

.bat-bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--teal-600), var(--teal-400));
}

.bat-card.low .bat-bar i {
  background: linear-gradient(90deg, #e59d28, #f2be5c);
}

/* Blocks */
.block-card {
  padding: 13px 14px;
  border-radius: 18px;
  background: #f5f7f8;
}

.block-title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-primary);
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.info-tile {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 11px;
  border-radius: 12px;
  background: #ffffff;
}

.info-name {
  font-size: 12px;
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.info-val {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink-primary);
  flex: none;
}

.info-tile.warn .info-val {
  color: #c27803;
}

/* Timeline Logs */
.logs-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.logs-head .block-title {
  margin: 0;
}

.logs-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.day-tabs {
  display: inline-flex;
  padding: 2px;
  border-radius: 999px;
  background: #e7ecee;
  gap: 2px;
}

.day-tab {
  padding: 3.5px 9px;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.day-tab.active {
  background: #ffffff;
  color: var(--teal-800);
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.08);
}

.icon-refresh {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-secondary);
}

.spinning {
  animation: lock-spin 0.9s linear infinite;
}

.logs-empty {
  padding: 16px 8px;
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.timeline-groups {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.day-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-muted);
  margin-bottom: 6px;
}

.timeline-list {
  display: flex;
  flex-direction: column;
}

.t-row {
  display: grid;
  grid-template-columns: 44px 16px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  padding-bottom: 11px;
  position: relative;
}

.t-row:last-child {
  padding-bottom: 2px;
}

.t-time {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
  line-height: 1.45;
}

.t-axis {
  position: relative;
  display: flex;
  justify-content: center;
  height: 100%;
  padding-top: 6px;
}

.t-row:not(:last-child) .t-axis::after {
  content: '';
  position: absolute;
  top: 13px;
  bottom: -13px;
  width: 1.5px;
  background: #dce3e5;
}

.t-dot {
  display: block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #a5b4b8;
  position: relative;
  z-index: 1;
}

.t-row.unlock .t-dot {
  background: var(--teal-600);
}

.t-row.visitor .t-dot {
  background: #3b82f6;
}

.t-row.alert .t-dot {
  background: #d97706;
}

.t-content {
  min-width: 0;
}

.t-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13.5px;
  line-height: 1.4;
  color: var(--ink-primary);
}

.t-title b {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.t-kind-icon {
  flex: none;
  color: var(--teal-700);
}

.t-row.alert .t-kind-icon {
  color: #d97706;
}

.t-detail {
  display: block;
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--ink-muted);
  overflow-wrap: anywhere;
}

/* Collapsible Raw Entities */
.all-entities {
  border-radius: 16px;
  background: #f5f7f8;
  padding: 11px 13px;
}

.all-entities summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
  cursor: pointer;
  list-style: none;
}

.all-entities summary::-webkit-details-marker {
  display: none;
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

.raw-sub {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--ink-muted);
}

.raw-val {
  color: var(--ink-primary);
  font-weight: 600;
  text-align: right;
  flex-shrink: 0;
  max-width: 52%;
  word-break: break-word;
}

@keyframes lock-spin {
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
