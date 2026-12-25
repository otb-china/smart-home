<script setup lang="ts">
import {computed, ref} from 'vue'
import {
  ShieldCheck, ShieldAlert, X, ChevronDown,
  Battery, BatteryWarning, Search
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import {status, type cards} from './home'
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

function cleanBasicLabel(raw: string) {
  let s = shortLabel(raw)
  s = s.replace(/^(?:\*\s*)?(?:设置自定义\s*wifi\s*服务|wifi自定义服务|自定义\s*wifi\s*服务)\s*/i, '')
  s = s.replace(/^门\s+(?=门)/, '')
  return s.replace(/\s+/g, ' ').trim() || shortLabel(raw)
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
    const label = cleanBasicLabel(i.name)
    const warn = /(防撬|虚掩|未关|异常)/.test(label + i.display) && (i.value === 'on' || /异常|未关|虚掩/.test(i.display))
    list.push({id: i.id, label, value: i.display, warn})
  }
  return list.slice(0, 6)
})

// 4. Optional collapsible all entities with search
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
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>

        <!-- Header -->
        <div class="l-head">
          <span class="l-icon">
            <DeviceGlyph kind="lock" :active="heroStatus.tone === 'safe'"/>
          </span>
          <div class="l-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}} · 只读</small>
          </div>
          <button class="sheet-close" aria-label="关闭门锁面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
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

      <!-- Slim Collapsible All Attributes -->
      <details class="all-entities">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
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

.l-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.l-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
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

/* Collapsible Raw Entities */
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

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { opacity: 0; transform: translateY(36px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
