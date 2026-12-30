<script setup lang="ts">
import {computed, onMounted, ref, watch, type Component} from 'vue'
import {Sun} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapTimeline, {type TimelineEntry} from './cap/CapTimeline.vue'
import CapBatteryCard from './cap/CapBatteryCard.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {isValidEntity, shortEntityLabel} from './entityQuirks'
import {status, fetchPresenceLogs, type cards, type PresenceLogEntry} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
type Item = Card['items'][number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')

function shortLabel(raw: string) {
  return shortEntityLabel(raw, props.card.name, props.card.room)
}

const presenceItem = computed(() => props.card.items.find(i => i.presence))
const stateLabel = computed(() => {
  if (!online.value) return '未连接'
  return props.card.presence || presenceItem.value?.display || '未知'
})
const isOccupied = computed(() => online.value && stateLabel.value === '有人')
const isEmpty = computed(() => online.value && stateLabel.value === '无人')

const illuminance = computed(() => {
  if (!online.value) return null
  const luxItem = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValidEntity(i) &&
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

const durationHint = computed(() => {
  if (!online.value || (!isOccupied.value && !isEmpty.value)) return ''
  const targetSuffix = isOccupied.value ? '有人持续时长' : '无人持续时长'
  const item = props.card.items.find(i => isValidEntity(i) && i.name.endsWith(targetSuffix))
  if (!item) return ''
  const num = Number.parseFloat(item.value)
  if (Number.isFinite(num) && num <= 0) return ''
  return /(有人|无人)/.test(item.display)
    ? item.display
    : `已持续${isOccupied.value ? '有人' : '无人'} ${item.display}`
})

const logs = ref<PresenceLogEntry[]>([])
const loadingLogs = ref(false)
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
    if (!isValidEntity(item)) continue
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
const activeEntries = computed<TimelineEntry[]>(() =>
  (show24h.value ? displayLogs.value : todayLogs.value).map(item => ({
    id: item.id,
    time: item.time,
    title: item.title,
    tone: item.active ? 'active' : 'muted'
  }))
)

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
  show24h.value = false
  void loadLogs()
})
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="isOccupied"
    :subtitle="`${card.room} · ${card.brand} · 只读`"
    sheet-class="presence-sheet"
    @close="emit('close')"
  >
    <!-- Concentric Radar Hero -->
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

    <CapTimeline
      :title="show24h ? '近 24 小时感应记录' : '今日感应记录'"
      :entries="activeEntries"
      :loading="loadingLogs"
      :online="online"
      :default-visible="4"
      :range-toggle-label="hasEarlierLogs ? (show24h ? '仅看今日' : `近24h (${displayLogs.length})`) : ''"
      :reset-key="card.id"
      loading-text="正在读取今日感应记录…"
      empty-text="今日暂无感应记录"
      @toggle-range="show24h = !show24h"
      @refresh="loadLogs"
    />

    <CapBatteryCard :card="card" :online="online"/>
    <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>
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
</style>
