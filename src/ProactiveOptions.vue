<script setup lang="ts">
import {computed, onMounted, ref, watch} from 'vue'
import {
  BellRing, WashingMachine, Clock, BatteryLow, Wrench, WifiOff, Zap,
  Moon, Repeat, Check, ChevronDown, RefreshCw
} from 'lucide-vue-next'
import {cards, electricityAccounts, haSendWsMessage, status} from './home'
import {alertThresholds, type AlertThresholds} from './alertThresholds'

const props = defineProps<{embedded?: boolean}>()
const emit = defineEmits<{summary: [text: string]}>()

const names = {
  done: '洗衣、干衣完成',
  running: '家电长时间运行',
  battery: '设备低电量',
  supply: '耗材到期',
  offline: '设备长时间离线',
  energy: '异常耗电'
}
type Kind = keyof typeof names

type Config = {
  enabled: boolean
  start: string
  end: string
  interval: number
  running: number
  offline: number
  lithium?: number
  dry?: number
  supply?: number
  groups: Record<Kind, {enabled: boolean; targets: string[]}>
}

interface Reply {
  config: Config
  targets: Record<Kind, string[]>
  revision: number
}

const limits = {running: [60, 120, 180, 240], offline: [30, 60, 120, 360]}
const hints = computed<Partial<Record<Kind, string>>>(() => {
  const t = alertThresholds.value
  return {
    battery: `锂电池 ≤ ${t.lithium}%、干电池 ≤ ${t.dry}% 时推送`,
    supply: `耗材余量 ${t.supply === 0 ? '归零' : `≤ ${t.supply}%`} 或设备提示更换时推送`,
    energy: '沿用能耗页阈值，已单独开启推送的电表不重复提醒'
  }
})

const reply = ref<Reply>()
const settings = computed(() => reply.value?.config)
const busy = ref(false)
const error = ref('')
const expanded = ref<Kind>()

const labels = computed(() => {
  const result = new Map(cards.value.map(c => [c.id, c.room === '未分区' ? c.name : c.room + ' · ' + c.name]))
  for (const meter of electricityAccounts.value) {
    for (const id of meter.entityIds) result.set(id, meter.shortName)
  }
  return result
})

function available(k: Kind) {
  return reply.value?.targets[k].filter(id => labels.value.has(id)) ?? []
}

function options(k: Kind) {
  const choices = available(k)
  const g = settings.value?.groups[k]
  return [...new Set([...choices, ...(g?.enabled ? g.targets : [])])]
}

type GroupState = 'none' | 'partial' | 'all'

function groupState(k: Kind): GroupState {
  const g = settings.value?.groups[k]
  if (!g?.enabled || !g.targets.length) return 'none'
  const choices = available(k)
  if (choices.length > 0 && choices.every(id => g.targets.includes(id))) return 'all'
  return 'partial'
}

function isTargetSelected(k: Kind, id: string) {
  const g = settings.value?.groups[k]
  return !!g?.enabled && g.targets.includes(id)
}

function fmtLimit(minutes: number) {
  return minutes < 60 ? `${minutes}分` : `${minutes / 60}小时`
}

function groupMeta(k: Kind): {text: string; partial?: boolean} | null {
  if (!settings.value) return null
  const state = groupState(k)
  if (state === 'none') return null
  const g = settings.value.groups[k]
  const total = available(k).length
  const count = state === 'partial' && total > 0 ? `${g.targets.length}/${total} 台` : `${g.targets.length} 台`
  if (k === 'running' || k === 'offline') {
    return {text: `${count} · ${fmtLimit(settings.value[k])}`, partial: state === 'partial'}
  }
  return {text: count, partial: state === 'partial'}
}

async function sync(change?: (s: Config) => void) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const request: Record<string, unknown> = {type: 'qiguang_energy/proactive'}
  if (change && settings.value) {
    const draft: Config = JSON.parse(JSON.stringify(settings.value))
    if (typeof draft.lithium === 'number') {
      draft.lithium = alertThresholds.value.lithium
      draft.dry = alertThresholds.value.dry
      draft.supply = alertThresholds.value.supply
    }
    change(draft)
    request.config = draft
    request.revision = reply.value?.revision
  }
  try {
    reply.value = await haSendWsMessage<Reply>(request)
  } catch (e) {
    error.value = (e as {code?: string})?.code === 'unauthorized'
      ? '仅家庭管理员可设置'
      : change ? '保存未确认，请重新读取' : '主动提醒暂不可用'
  } finally {
    busy.value = false
  }
}

function toggle(k: Kind) {
  if (!settings.value) return
  const state = groupState(k)
  const choices = available(k)
  if (state === 'all') {
    void sync(s => {
      s.groups[k].enabled = false
      s.groups[k].targets = []
    })
    return
  }
  if (!choices.length) {
    expanded.value = k
    return
  }
  void sync(s => {
    s.groups[k].enabled = true
    s.groups[k].targets = [...choices]
  })
}

function select(k: Kind, id: string) {
  void sync(s => {
    const group = s.groups[k]
    const current = group.enabled ? group.targets : []
    const next = current.includes(id)
      ? current.filter(t => t !== id)
      : [...current, id]
    group.targets = next
    group.enabled = next.length > 0
  })
}

function time(field: 'start' | 'end', event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value
  input.value = settings.value![field]
  if (value) void sync(s => { s[field] = value })
}

function syncThresholds(next: AlertThresholds) {
  if (!settings.value || typeof settings.value.lithium !== 'number') return
  if (
    settings.value.lithium === next.lithium &&
    settings.value.dry === next.dry &&
    settings.value.supply === next.supply
  ) return
  void sync(s => {
    s.lithium = next.lithium
    s.dry = next.dry
    s.supply = next.supply
  })
}

const summary = computed(() => {
  if (error.value) return '读取失败 · 展开重试'
  const s = settings.value
  if (!s) return '读取中…'
  if (!s.enabled) return '已关闭 · 家庭共享推送'
  const active = (Object.keys(names) as Kind[]).filter(k => groupState(k) !== 'none').length
  const quiet = s.start === s.end ? '' : ` · 免打扰 ${s.start}–${s.end}`
  return active ? `已开 ${active} 项${quiet}` : '已开启 · 未选提醒项'
})

watch(summary, text => emit('summary', text), {immediate: true})

defineExpose({syncThresholds})

onMounted(() => void sync())
watch(status, v => { if (v === '已连接') void sync() })
</script>

<template>
  <section class="proactive" :class="{embedded: props.embedded}">
    <!-- Master Card -->
    <div class="pro-card pro-master">
      <div class="pro-master-left">
        <span v-if="!props.embedded" class="pro-master-ico" :class="{on: !!settings?.enabled && !error}" aria-hidden="true">
          <BellRing :size="14.5" :stroke-width="2"/>
        </span>
        <div class="pro-master-copy">
          <b>{{props.embedded ? '开启主动提醒' : '主动提醒'}}</b>
          <small v-if="!error">家庭共享 · 仅推至随手开手机</small>
        </div>
      </div>

      <button v-if="error" type="button" class="pro-retry" :disabled="busy" @click="sync()">
        <RefreshCw :size="12" :stroke-width="2.2"/>
        <span>{{error}}</span>
      </button>
      <button
        v-else-if="settings"
        type="button"
        class="pro-switch"
        role="switch"
        aria-label="主动提醒"
        :aria-checked="settings.enabled"
        :disabled="busy"
        @click="sync(s => s.enabled = !s.enabled)"
      />
      <small v-else class="pro-loading">读取中…</small>
    </div>

    <template v-if="settings?.enabled && !error">
      <!-- Grouped Categories Card -->
      <div class="pro-card pro-list-card">
        <div v-for="(name, k) in names" :key="k" class="pro-item">
          <div class="pro-row">
            <button
              type="button"
              class="pro-expand"
              :aria-expanded="expanded === k"
              @click="expanded = expanded === k ? undefined : k"
            >
              <span class="pro-row-ico" :class="{on: groupState(k) !== 'none'}" aria-hidden="true">
                <WashingMachine v-if="k === 'done'" :size="14.5" :stroke-width="1.95"/>
                <Clock v-else-if="k === 'running'" :size="14.5" :stroke-width="1.95"/>
                <BatteryLow v-else-if="k === 'battery'" :size="14.5" :stroke-width="1.95"/>
                <Wrench v-else-if="k === 'supply'" :size="14" :stroke-width="1.95"/>
                <WifiOff v-else-if="k === 'offline'" :size="14" :stroke-width="1.95"/>
                <Zap v-else :size="14.5" :stroke-width="1.95"/>
              </span>
              <span class="pro-row-title">{{name}}</span>
              <span
                v-if="groupMeta(k)"
                class="pro-row-meta"
                :class="{partial: groupMeta(k)?.partial}"
              >{{groupMeta(k)?.text}}</span>
              <ChevronDown
                :size="14"
                :stroke-width="2"
                class="pro-caret"
                :class="{open: expanded === k}"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              class="pro-switch sub"
              role="checkbox"
              :aria-label="name"
              :aria-checked="groupState(k) === 'all' ? 'true' : groupState(k) === 'partial' ? 'mixed' : 'false'"
              :data-state="groupState(k)"
              :disabled="busy"
              @click="toggle(k)"
            />
          </div>

          <div v-if="expanded === k" class="pro-drawer">
            <p v-if="hints[k]" class="pro-hint">{{hints[k]}}</p>

            <div v-if="k === 'running' || k === 'offline'" class="pro-pills">
              <button
                v-for="n in limits[k]"
                :key="n"
                type="button"
                class="pro-pill"
                :class="{on: settings[k] === n}"
                :disabled="busy"
                :aria-pressed="settings[k] === n"
                @click="sync(s => { if (k === 'running' || k === 'offline') s[k] = n })"
              >{{fmtLimit(n)}}</button>
            </div>

            <div v-if="options(k).length" class="pro-targets">
              <button
                v-for="id in options(k)"
                :key="id"
                type="button"
                class="pro-target"
                :class="{on: isTargetSelected(k, id)}"
                :disabled="busy"
                :aria-pressed="isTargetSelected(k, id)"
                @click="select(k, id)"
              >
                <span class="pro-target-name">{{labels.get(id) ?? '已不可用，点击移除'}}</span>
                <Check v-if="isTargetSelected(k, id)" :size="13.5" :stroke-width="2.5" class="pro-target-chk"/>
              </button>
            </div>
            <p v-else class="pro-empty">暂无支持的设备</p>
          </div>
        </div>
      </div>

      <!-- Quiet Hours & Repeat Interval Card -->
      <div class="pro-card pro-pref-card">
        <div class="pro-quiet-row">
          <span class="pro-pref-head">
            <Moon :size="14" :stroke-width="2" class="pro-pref-ico" aria-hidden="true"/>
            <b>推送免打扰</b>
            <small v-if="settings.start === settings.end" class="pro-muted-tag">已关闭</small>
          </span>
          <div class="pro-time-range">
            <input
              type="time"
              class="pro-time-input"
              :disabled="busy"
              aria-label="主动免打扰开始"
              :value="settings.start"
              @change="time('start', $event)"
            />
            <span class="pro-time-sep" aria-hidden="true">–</span>
            <input
              type="time"
              class="pro-time-input"
              :disabled="busy"
              aria-label="主动免打扰结束"
              :value="settings.end"
              @change="time('end', $event)"
            />
          </div>
        </div>

        <div class="pro-interval-block">
          <span class="pro-pref-head">
            <Repeat :size="13.5" :stroke-width="2" class="pro-pref-ico" aria-hidden="true"/>
            <b>持续异常重复提醒</b>
          </span>
          <div class="pro-pills">
            <button
              v-for="n in [6, 12, 24, 72]"
              :key="n"
              type="button"
              class="pro-pill"
              :class="{on: settings.interval === n}"
              :disabled="busy"
              :aria-pressed="settings.interval === n"
              @click="sync(s => s.interval = n)"
            >{{n < 24 ? `${n}小时` : `${n / 24}天`}}</button>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.proactive {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.proactive.embedded {
  gap: 0;
}

.pro-card {
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.proactive.embedded .pro-card {
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.proactive.embedded .pro-card + .pro-card {
  border-top: 1px solid var(--border-subtle);
}

/* Master Toggle Card */
.pro-master {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 16px;
}

.pro-master-left {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.pro-master-ico {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: var(--surface-soft);
  color: var(--ink-muted);
  flex: none;
  transition: background-color 160ms ease, color 160ms ease;
}

.pro-master-ico.on {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.pro-master-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pro-master-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.25;
}

.pro-master-copy small {
  font-size: 11.5px;
  color: var(--ink-muted);
  line-height: 1.3;
}

.pro-retry {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--warn-text);
  font-size: 11.5px;
  font-weight: 600;
  flex: none;
}

.pro-loading {
  font-size: 12px;
  color: var(--ink-muted);
  flex: none;
}

/* Grouped Categories Card */
.pro-item {
  position: relative;
}

.pro-item + .pro-item::before {
  content: '';
  position: absolute;
  top: 0;
  left: 44px;
  right: 16px;
  height: 1px;
  background: var(--border-subtle);
}

.pro-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-right: 16px;
}

.pro-expand {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 50px;
  padding: 10px 2px 10px 16px;
  text-align: left;
  color: var(--ink-primary);
}

.pro-expand:active {
  transform: none;
}

.pro-row-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  color: var(--ink-muted);
  opacity: 0.78;
  flex: none;
  transition: color 160ms ease, opacity 160ms ease;
}

.pro-row-ico.on {
  color: var(--ok-text);
  opacity: 1;
}

.pro-row-title {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pro-row-meta {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}

.pro-row-meta.partial {
  color: var(--ink-secondary);
}

.pro-caret {
  color: var(--ink-muted);
  opacity: 0.52;
  flex: none;
  transition: transform 180ms var(--ease-out);
}

.pro-caret.open {
  transform: rotate(180deg);
}

/* Expanded Sub-Drawer */
.pro-drawer {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px 16px 14px;
  border-top: 1px solid var(--border-subtle);
  background: rgba(18, 42, 46, 0.018);
}

.pro-hint,
.pro-empty {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-muted);
}

.pro-pills {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.pro-pill {
  height: 32px;
  border-radius: 10px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.pro-pill:active {
  transform: none;
}

.pro-pill.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.pro-targets {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.pro-target {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 36px;
  padding: 7px 10px;
  border-radius: 10px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  color: var(--ink-primary);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.pro-target:active {
  transform: none;
}

.pro-target.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.pro-target-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  line-height: 1.3;
}

.pro-target-chk {
  flex: none;
}

/* Quiet Hours & Repeat Interval Card (unified with ReminderOptions) */
.pro-quiet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 50px;
  padding: 8px 12px 8px 16px;
}

.pro-pref-head {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--ink-primary);
  font-size: 14px;
  white-space: nowrap;
}

.pro-pref-head b {
  font-weight: 500;
}

.pro-pref-ico {
  flex: none;
  opacity: 0.78;
}

.pro-muted-tag {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
}

.pro-time-range {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 9px;
  background: var(--surface-soft);
}

.pro-time-input {
  width: 58px;
  padding: 3px 4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--teal-700);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.pro-time-input::-webkit-calendar-picker-indicator {
  display: none;
  -webkit-appearance: none;
}

.pro-time-sep {
  color: var(--ink-muted);
  font-size: 12px;
}

.pro-interval-block {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px 16px 14px;
  border-top: 1px solid var(--border-subtle);
}

.pro-interval-block .pro-pill:not(.on) {
  background: var(--surface-soft);
  box-shadow: none;
}

/* Master vs Child Switch Hierarchy */
.pro-switch {
  position: relative;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  background: #dfe5e6;
  flex: none;
  transition: background-color 180ms ease;
}

.pro-switch:active {
  transform: none;
}

.pro-switch::before {
  content: '';
  position: absolute;
  inset: -8px -4px;
}

.pro-switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  transition: transform 180ms var(--ease-out);
}

.pro-switch[aria-checked="true"] {
  background: var(--teal-700);
}

.pro-switch[aria-checked="true"]::after {
  transform: translateX(18px);
}

.pro-switch.sub {
  width: 36px;
  height: 20px;
  background: #e3e9e9;
}

.pro-switch.sub::after {
  top: 2.5px;
  left: 2.5px;
  width: 15px;
  height: 15px;
  box-shadow: 0 1px 2.5px rgba(0, 0, 0, 0.14);
}

.pro-switch.sub[data-state="partial"] {
  background: rgba(114, 168, 162, 0.46);
}

.pro-switch.sub[data-state="partial"]::after {
  transform: translateX(8px);
}

.pro-switch.sub[data-state="all"] {
  background: #72a8a2;
}

.pro-switch.sub[data-state="all"]::after {
  transform: translateX(16px);
}
</style>
