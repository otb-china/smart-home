<script setup lang="ts">
import {computed, onMounted, ref, watch, type Component} from 'vue'
import {ShieldCheck, AlertTriangle} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapTimeline, {type TimelineEntry} from './cap/CapTimeline.vue'
import CapBatteryCard from './cap/CapBatteryCard.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {isValidEntity, shortEntityLabel} from './entityQuirks'
import {status, fetchGasGuardLogs, type cards, type GasGuardLogEntry} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')

function shortLabel(raw: string) {
  return shortEntityLabel(raw, props.card.name, props.card.room)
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
  if (statusItem.value && isValidEntity(statusItem.value)) return statusItem.value.display
  return props.card.active ? '监测异常' : '监测正常'
})

const concentrationNum = computed<number | null>(() => {
  if (!online.value || !concItem.value || !isValidEntity(concItem.value)) return null
  const n = Number.parseFloat(concItem.value.value)
  return Number.isFinite(n) ? Math.max(0, n) : null
})

const concentrationText = computed(() => {
  if (!online.value || !concItem.value || !isValidEntity(concItem.value)) return ''
  const raw = concItem.value.display.trim()
  if (/lel/i.test(raw)) return raw
  const isLel = /lel/i.test(concItem.value.name) || /lel/i.test(concItem.value.unit)
  return isLel ? `${raw} LEL` : raw
})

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

const logs = ref<GasGuardLogEntry[]>([])
const loadingLogs = ref(false)
let loadSeq = 0

const fallbackLogs = computed<GasGuardLogEntry[]>(() => {
  if (!online.value || !statusItem.value || !isValidEntity(statusItem.value) || !statusItem.value.lastChanged) return []
  const ts = Date.parse(statusItem.value.lastChanged)
  if (!Number.isFinite(ts)) return []
  return [{
    id: `fb:${statusItem.value.id}`,
    time: ts,
    title: statusText.value,
    tone: heroTone.value === 'off' ? 'ok' : heroTone.value
  }]
})

const timelineEntries = computed<TimelineEntry[]>(() =>
  (logs.value.length ? logs.value : fallbackLogs.value).map(item => ({
    id: item.id,
    time: item.time,
    title: item.title,
    tone: item.tone
  }))
)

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
  if (id !== prevId) logs.value = []
  if (isOnline) void loadLogs()
})
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="heroTone === 'alert'"
    :subtitle="`${card.room} · ${card.brand} · 只读`"
    sheet-class="gas-sheet"
    @close="emit('close')"
  >
    <!-- Safety Status Hero -->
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

    <CapTimeline
      title="感应记录"
      :entries="timelineEntries"
      :loading="loadingLogs"
      :online="online"
      :default-visible="5"
      :reset-key="card.id"
      loading-text="正在读取感应记录…"
      empty-text="暂无状态变化记录"
      @refresh="loadLogs"
    />

    <CapBatteryCard :card="card" :online="online"/>
    <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>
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
</style>
