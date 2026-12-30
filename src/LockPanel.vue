<script setup lang="ts">
import {computed} from 'vue'
import {ShieldCheck, ShieldAlert, Battery, BatteryWarning} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import {alertThresholds} from './alertThresholds'
import {isValidEntity} from './entityQuirks'
import {lockState} from './homeTools'
import type {DeviceGlyphKind} from './deviceGlyph'
import {status, type cards} from './home'

type Card = (typeof cards.value)[number] & {glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')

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

const batteries = computed(() => {
  const list = props.card.items.filter(i =>
    (i.battery || /(电池电量|电池百分比|锂电池|干电池|猫眼电量|电量)$/.test(shortLabel(i.name))) &&
    !/(低电量|电量低|报警|告警|开关|阈值)/.test(i.name) &&
    isValidEntity(i)
  )
  return list.map(i => {
    const raw = shortLabel(i.name)
    const isLithium = /锂|猫眼/.test(raw)
    const label = isLithium ? '猫眼锂电池' : list.length > 1 ? '门锁干电池' : '电池电量'
    const num = Number.parseFloat(i.value)
    const pct = Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : null
    const limit = isLithium ? alertThresholds.value.lithium : alertThresholds.value.dry
    return {
      id: i.id,
      label,
      display: i.display,
      pct,
      low: pct !== null && pct <= Math.max(limit, 1)
    }
  })
})

const lowBatteryAlert = computed(() =>
  batteries.value.some(b => b.low) ||
  props.card.items.some(i => isValidEntity(i) && /(低电量|电量低)/.test(i.name) && i.value === 'on')
)

const alarmItem = computed(() =>
  props.card.items.find(i =>
    !i.id.startsWith('event.') &&
    /(防撬|异常告警|门锁异常|报警状态|强行|试错)/.test(i.name) &&
    isValidEntity(i) &&
    (i.value === 'on' || /告警|异常|报警/.test(i.display))
  )
)

const heroStatus = computed<{title: string, sub: string, tone: 'safe' | 'warn' | 'neutral'}>(() => {
  if (!online.value) return {title: status.value, sub: '连接中枢后查看实时状态', tone: 'neutral'}
  if (alarmItem.value) {
    return {title: shortLabel(alarmItem.value.name), sub: '检测到门锁异常，请及时核实', tone: 'warn'}
  }
  const lock = lockState(props.card)
  if (lock.attention) {
    return {title: lock.text, sub: '请核实房门和上锁状态', tone: lock.text === '锁定状态未知' ? 'neutral' : 'warn'}
  }
  return {title: lock.text, sub: lowBatteryAlert.value ? '电量偏低，请及时充电或更换电池' : '只读监测中', tone: lowBatteryAlert.value ? 'warn' : 'safe'}
})

const basicInfoCards = computed(() => {
  const batIds = new Set(batteries.value.map(b => b.id))
  const seen = new Set<string>()
  const list: {id: string, label: string, value: string, warn?: boolean}[] = []
  for (const i of props.card.items) {
    if (batIds.has(i.id) || seen.has(i.id) || !isValidEntity(i) || i.id.startsWith('event.')) continue
    if (!/(门状态|门开关|门磁|锁舌|反锁|童锁|离家|布防|勿扰|防撬|虚掩|充电)/.test(i.name)) continue
    seen.add(i.id)
    const label = cleanBasicLabel(i.name)
    const warn = /(防撬|虚掩|未关|异常)/.test(label + i.display) && (i.value === 'on' || /异常|未关|虚掩/.test(i.display))
    list.push({id: i.id, label, value: i.display, warn})
  }
  return list.slice(0, 6)
})

const drawerItems = computed(() =>
  props.card.items.map(i => ({
    id: i.id,
    name: shortLabel(i.name),
    display: i.display,
    eventDetails: i.eventDetails
  }))
)
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="heroStatus.tone === 'safe'"
    :subtitle="`${card.room} · ${card.brand} · 只读`"
    :show-rules="false"
    sheet-class="lock-sheet"
    @close="emit('close')"
  >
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

    <AllEntitiesDrawer :items="drawerItems" :card-name="card.name" always-search/>
  </DeviceSheetShell>
</template>

<style scoped>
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
</style>
