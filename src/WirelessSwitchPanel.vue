<script setup lang="ts">
import {computed, onMounted, ref, watch, type Component} from 'vue'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapLinkedRules, {type LinkedRuleGroup} from './cap/CapLinkedRules.vue'
import CapBatteryCard from './cap/CapBatteryCard.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {isValidEntity, shortEntityLabel} from './entityQuirks'
import {
  status,
  fetchRelatedAutomations,
  resolveAutomation,
  type cards,
  type RelatedAutomationsResult
} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')

function shortLabel(raw: string) {
  return shortEntityLabel(raw, props.card.name, props.card.room)
}

const modeText = computed(() => {
  if (!online.value) return '未连接'
  const item = props.card.items.find(i => !i.id.startsWith('event.') && isValidEntity(i) && i.name.endsWith('模式'))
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
    if (/(设备被重置|重置|reset|升级|绑定|电池|电量|低电|充电|故障|告警|报警|battery|low)/i.test(clean)) continue
    const match = clean.match(GESTURE_RE)
    if (!match) continue
    const label = match[1]!
    const ts = online.value && isValidEntity(item) ? Date.parse(item.value) : NaN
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

const hmFmt = new Intl.DateTimeFormat('zh-CN', {hour: '2-digit', minute: '2-digit', hour12: false})
const mdHmFmt = new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
function formatTime(ts: number) {
  const now = new Date()
  const d = new Date(ts)
  const sameDay = now.getFullYear() === d.getFullYear() && now.getMonth() === d.getMonth() && now.getDate() === d.getDate()
  return sameDay ? hmFmt.format(d) : mdHmFmt.format(d)
}

const related = ref<RelatedAutomationsResult>({byEntity: {}, byDevice: [], ok: false})
const loadingAuto = ref(false)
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
  } finally {
    if (seq === loadSeq) loadingAuto.value = false
  }
}

onMounted(() => { void loadAutomations() })
watch([() => props.card.id, online, gestureIdsKey], ([id, isOnline], [prevId]) => {
  if (id !== prevId) related.value = {byEntity: {}, byDevice: [], ok: false}
  if (isOnline) void loadAutomations()
})

const ruleGroups = computed<LinkedRuleGroup[]>(() => {
  const out: LinkedRuleGroup[] = []
  for (const g of gestures.value) {
    const autos = (related.value.byEntity[g.id] ?? []).map(resolveAutomation)
    if (!autos.length) continue
    out.push({
      id: g.id,
      badge: g.label,
      timeText: g.time !== null ? formatTime(g.time) : undefined,
      lit: latestAction.value?.id === g.id,
      automations: autos
    })
  }
  const devAutos = related.value.byDevice.map(resolveAutomation)
  if (devAutos.length) {
    out.push({
      id: '__device__',
      badge: '设备联动',
      isDevice: true,
      automations: devAutos
    })
  }
  return out
})

const totalAutoCount = computed(() => {
  const ids = new Set<string>()
  for (const group of ruleGroups.value) for (const a of group.automations) ids.add(a.id)
  return ids.size
})

const gestureSummary = computed(() => gestures.value.map(g => g.label).join(' · '))
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="false"
    :subtitle="`${card.room} · ${card.brand} · 只读`"
    sheet-class="ws-sheet"
    @close="emit('close')"
  >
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
        <template v-else-if="gestureSummary">
          无线触发按键 · 支持 {{gestureSummary}}
        </template>
        <template v-else>
          无线触发按键 · 仅用于联动自动化，无远程开关
        </template>
      </p>
    </section>

    <CapLinkedRules
      title="按键联动"
      :groups="ruleGroups"
      :total-count="totalAutoCount"
      :loading="loadingAuto"
      :online="online"
      @refresh="loadAutomations"
    />

    <CapBatteryCard :card="card" :online="online"/>
    <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>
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
</style>
