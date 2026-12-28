<script setup lang="ts">
import {computed, onMounted, ref, watch} from 'vue'
import {
  WashingMachine, Clock, BatteryLow, Wrench, WifiOff, Zap,
  Moon, Repeat, Check, ChevronRight, RefreshCw, Search, X
} from 'lucide-vue-next'
import {cards, electricityAccounts, haSendWsMessage, status} from './home'
import {alertThresholds, type AlertThresholds} from './alertThresholds'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'

const SEARCH_THRESHOLD = 8

export interface ProactiveHeaderState {
  summary: string
  ready: boolean
  enabled: boolean
  busy: boolean
  error: string
}

const emit = defineEmits<{state: [value: ProactiveHeaderState]}>()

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

interface DeviceMeta {
  room: string
  name: string
  full: string
}

const limits = {running: [60, 120, 180, 240], offline: [30, 60, 120, 360]}
const hints = computed<Partial<Record<Kind, string>>>(() => {
  const t = alertThresholds.value
  return {
    battery: `锂电池 ≤ ${t.lithium}%、干电池 ≤ ${t.dry}% 时推送`,
    supply: `耗材余量 ${t.supply === 0 ? '归零' : `≤ ${t.supply}%`} 或设备提示更换时推送`,
    energy: '沿用家庭用电预警阈值，已单独开启推送的电表不重复提醒'
  }
})

const reply = ref<Reply>()
const settings = computed(() => reply.value?.config)
const busy = ref(false)
const error = ref('')

const deviceMap = computed(() => {
  const result = new Map<string, DeviceMeta>()
  for (const c of cards.value) {
    const room = c.room || '未分区'
    result.set(c.id, {room, name: c.name, full: room === '未分区' ? c.name : `${room} · ${c.name}`})
  }
  for (const meter of electricityAccounts.value) {
    for (const id of meter.entityIds) {
      result.set(id, {room: '家庭用电', name: meter.shortName, full: meter.shortName})
    }
  }
  return result
})

function metaOf(id: string): DeviceMeta {
  return deviceMap.value.get(id) ?? {room: '已不可用', name: '已不可用，点击移除', full: '已不可用，点击移除'}
}

function available(k: Kind) {
  return reply.value?.targets[k].filter(id => deviceMap.value.has(id)) ?? []
}

function selectedIds(k: Kind) {
  const g = settings.value?.groups[k]
  return g?.enabled ? g.targets : []
}

type GroupState = 'none' | 'partial' | 'all'

function groupState(k: Kind): GroupState {
  const g = settings.value?.groups[k]
  if (!g?.enabled || !g.targets.length) return 'none'
  const choices = available(k)
  if (choices.length > 0 && choices.every(id => g.targets.includes(id))) return 'all'
  return 'partial'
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

function toggleMaster() {
  if (!settings.value || busy.value) return
  const nextEnabled = !settings.value.enabled
  void sync(s => { s.enabled = nextEnabled })
}

function toggleGroup(k: Kind) {
  if (!settings.value || busy.value) return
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
    openPicker(k)
    return
  }
  void sync(s => {
    s.groups[k].enabled = true
    s.groups[k].targets = [...choices]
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

// Unified Bottom Sheet for ALL 6 Categories
const pickerKind = ref<Kind | null>(null)
const pickerOpen = computed(() => pickerKind.value !== null)
const pickerQuery = ref('')
const draftSet = ref<Set<string>>(new Set())
const initialSelectedSet = ref<Set<string>>(new Set())
const draftLimit = ref<number>(60)

useBackLayer(pickerOpen, () => closePicker())

function openPicker(k: Kind) {
  if (busy.value || !settings.value) return
  const current = selectedIds(k)
  draftSet.value = new Set(current)
  initialSelectedSet.value = new Set(current)
  if (k === 'running' || k === 'offline') draftLimit.value = settings.value[k]
  pickerQuery.value = ''
  pickerKind.value = k
}

function toggleDraft(id: string) {
  const next = new Set(draftSet.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  draftSet.value = next
}

const pickerChoices = computed(() => (pickerKind.value ? available(pickerKind.value) : []))
const pickerAllIds = computed(() => {
  if (!pickerKind.value) return []
  return [...new Set([...pickerChoices.value, ...draftSet.value])]
})
const pickerIsLarge = computed(() => pickerChoices.value.length > SEARCH_THRESHOLD)
const draftAllSelected = computed(() =>
  pickerChoices.value.length > 0 && pickerChoices.value.every(id => draftSet.value.has(id))
)

function toggleDraftAll() {
  draftSet.value = draftAllSelected.value ? new Set() : new Set(pickerChoices.value)
}

const pickerSelectedIds = computed(() => pickerAllIds.value.filter(id => draftSet.value.has(id)))

// Small list (≤ 8 items): selected at open sorted on top, stable while toggling
const pickerFlatItems = computed(() => {
  const list = pickerAllIds.value.map(id => {
    const meta = metaOf(id)
    return {
      id,
      name: meta.name,
      sub: meta.room !== '未分区' && meta.room !== '家庭用电' && meta.room !== '已不可用' ? meta.room : '',
      selected: draftSet.value.has(id),
      wasSelected: initialSelectedSet.value.has(id)
    }
  })
  return list.sort((a, b) => Number(b.wasSelected) - Number(a.wasSelected))
})

// Large list (> 8 items): grouped by room, filtered by query
const pickerGroups = computed(() => {
  const q = pickerQuery.value.trim().toLowerCase()
  const grouped = new Map<string, {room: string, items: {id: string, name: string, selected: boolean}[]}>()
  for (const id of pickerAllIds.value) {
    const meta = metaOf(id)
    if (q && !meta.name.toLowerCase().includes(q) && !meta.room.toLowerCase().includes(q)) continue
    let entry = grouped.get(meta.room)
    if (!entry) {
      entry = {room: meta.room, items: []}
      grouped.set(meta.room, entry)
    }
    entry.items.push({id, name: meta.name, selected: draftSet.value.has(id)})
  }
  return [...grouped.values()].map(g => ({
    room: g.room,
    items: q ? [...g.items].sort((a, b) => Number(b.selected) - Number(a.selected)) : g.items,
    selectedCount: g.items.filter(i => i.selected).length
  }))
})

function closePicker() {
  const k = pickerKind.value
  if (!k || !settings.value) {
    pickerKind.value = null
    return
  }
  pickerKind.value = null
  const prev = selectedIds(k)
  const next = [...draftSet.value]
  const targetsChanged = prev.length !== next.length || prev.some(id => !draftSet.value.has(id))
  const limitChanged = (k === 'running' || k === 'offline') && settings.value[k] !== draftLimit.value
  if (targetsChanged || limitChanged) {
    void sync(s => {
      s.groups[k].targets = next
      s.groups[k].enabled = next.length > 0
      if (k === 'running' || k === 'offline') s[k] = draftLimit.value
    })
  }
}

const headerState = computed<ProactiveHeaderState>(() => {
  if (error.value) {
    return {summary: error.value, ready: !!settings.value, enabled: false, busy: busy.value, error: error.value}
  }
  const s = settings.value
  if (!s) return {summary: '读取中…', ready: false, enabled: false, busy: busy.value, error: ''}
  if (!s.enabled) return {summary: '已关闭 · 家庭共享推送', ready: true, enabled: false, busy: busy.value, error: ''}
  const active = (Object.keys(names) as Kind[]).filter(k => groupState(k) !== 'none').length
  const quiet = s.start === s.end ? '' : ` · 免打扰 ${s.start}–${s.end}`
  return {
    summary: active ? `已开 ${active} 项${quiet}` : '已开启 · 未选提醒项',
    ready: true,
    enabled: true,
    busy: busy.value,
    error: ''
  }
})

watch(headerState, v => emit('state', v), {immediate: true})

defineExpose({syncThresholds, toggleMaster, retry: () => sync()})

onMounted(() => void sync())
watch(status, v => { if (v === '已连接') void sync() })
</script>

<template>
  <section class="proactive">
    <div v-if="error" class="pro-empty-box">
      <span>{{error}}</span>
      <button type="button" class="pro-retry" :disabled="busy" @click="sync()">
        <RefreshCw :size="12" :stroke-width="2.2"/>
        <span>重试</span>
      </button>
    </div>

    <div v-else-if="!settings" class="pro-empty-box">
      <span>正在读取提醒配置…</span>
    </div>

    <div v-else-if="!settings.enabled" class="pro-empty-box">
      <span>已关闭 · 打开右上角开关后可按类别接收手机推送</span>
    </div>

    <template v-else>
      <!-- Uniform 6-Row Categories List (Zero Inline Expansion Clutter) -->
      <div class="pro-list">
        <div v-for="(name, k) in names" :key="k" class="pro-row">
          <button
            type="button"
            class="pro-row-main"
            :disabled="busy"
            @click="openPicker(k)"
          >
            <span class="pro-row-ico" :class="{on: groupState(k) !== 'none'}" aria-hidden="true">
              <WashingMachine v-if="k === 'done'" :size="15" :stroke-width="1.95"/>
              <Clock v-else-if="k === 'running'" :size="15" :stroke-width="1.95"/>
              <BatteryLow v-else-if="k === 'battery'" :size="15" :stroke-width="1.95"/>
              <Wrench v-else-if="k === 'supply'" :size="14.5" :stroke-width="1.95"/>
              <WifiOff v-else-if="k === 'offline'" :size="14.5" :stroke-width="1.95"/>
              <Zap v-else :size="15" :stroke-width="1.95"/>
            </span>
            <span class="pro-row-title">{{name}}</span>
            <span
              v-if="groupMeta(k)"
              class="pro-row-meta"
              :class="{partial: groupMeta(k)?.partial}"
            >{{groupMeta(k)?.text}}</span>
            <ChevronRight :size="14.5" :stroke-width="2" class="pro-chev" aria-hidden="true"/>
          </button>

          <span class="pro-sw-slot">
            <button
              type="button"
              class="pro-switch sub"
              role="checkbox"
              :aria-label="name"
              :aria-checked="groupState(k) === 'all' ? 'true' : groupState(k) === 'partial' ? 'mixed' : 'false'"
              :data-state="groupState(k)"
              :disabled="busy"
              @click="toggleGroup(k)"
            />
          </span>
        </div>
      </div>

      <!-- Quiet Hours & Repeat Interval -->
      <div class="pro-prefs">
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

        <p class="pro-foot">家庭共享配置 · 仅推送至已配置的随手开手机</p>
      </div>
    </template>

    <!-- Unified Bottom Sheet for Every Category -->
    <Teleport to="body">
      <div v-if="pickerKind" class="pm-mask device-sheet-mask" @click.self="closePicker">
        <section
          v-sheet-dismiss="closePicker"
          class="pm-sheet"
          role="dialog"
          aria-modal="true"
          :aria-label="names[pickerKind]"
        >
          <div class="sheet-sticky-top">
            <div class="sheet-grabber" aria-hidden="true"></div>
            <div class="pm-head">
              <div class="pm-title">
                <b>{{names[pickerKind]}}</b>
                <small v-if="pickerChoices.length">{{draftSet.size}} / {{pickerChoices.length}} 台</small>
              </div>
              <div class="pm-actions">
                <button v-if="pickerChoices.length" type="button" class="pm-act-ghost" @click="toggleDraftAll">
                  {{draftAllSelected ? '清空' : '全选'}}
                </button>
                <button type="button" class="pm-act-done" @click="closePicker">完成</button>
              </div>
            </div>
            <label v-if="pickerIsLarge" class="pm-search" data-no-sheet-dismiss>
              <Search :size="14" aria-hidden="true"/>
              <input v-model="pickerQuery" type="search" placeholder="搜索房间或设备名称"/>
              <button
                v-if="pickerQuery"
                type="button"
                class="pm-search-clear"
                aria-label="清空搜索"
                @click.prevent="pickerQuery = ''"
              >
                <X :size="13" :stroke-width="2.2"/>
              </button>
            </label>
          </div>

          <div class="pm-content">
            <p v-if="hints[pickerKind]" class="pm-note">{{hints[pickerKind]}}</p>

            <!-- Duration Selector for Running / Offline -->
            <div v-if="pickerKind === 'running' || pickerKind === 'offline'" class="pm-group">
              <h4 class="pm-group-title">
                <span>{{pickerKind === 'running' ? '持续运行时长' : '持续离线时长'}}</span>
              </h4>
              <div class="pm-dur-card">
                <button
                  v-for="n in limits[pickerKind]"
                  :key="n"
                  type="button"
                  class="pro-pill"
                  :class="{on: draftLimit === n}"
                  :aria-pressed="draftLimit === n"
                  @click="draftLimit = n"
                >{{fmtLimit(n)}}</button>
              </div>
            </div>

            <!-- Large List: Selected Strip Pinned on Top + Room Groups -->
            <template v-if="pickerIsLarge">
              <div v-if="!pickerQuery.trim() && pickerSelectedIds.length" class="pm-group">
                <h4 class="pm-group-title">
                  <span>已选</span>
                  <small>{{pickerSelectedIds.length}} 台</small>
                </h4>
                <div v-if="draftAllSelected" class="pm-all-banner">
                  已全选全部 {{pickerChoices.length}} 台设备，可在下方按房间单独取消
                </div>
                <div v-else class="pm-sel-card">
                  <button
                    v-for="id in pickerSelectedIds"
                    :key="id"
                    type="button"
                    class="pm-sel-chip"
                    @click="toggleDraft(id)"
                  >
                    <span>{{metaOf(id).full}}</span>
                    <X :size="11.5" :stroke-width="2.4" aria-hidden="true"/>
                  </button>
                </div>
              </div>

              <p v-if="!pickerGroups.length" class="pm-empty">没有匹配的设备</p>
              <div v-for="g in pickerGroups" :key="g.room" class="pm-group">
                <h4 class="pm-group-title">
                  <span>{{g.room}}</span>
                  <small>{{g.selectedCount ? `${g.selectedCount}/${g.items.length}` : g.items.length}}</small>
                </h4>
                <div class="pm-group-card">
                  <button
                    v-for="item in g.items"
                    :key="item.id"
                    type="button"
                    class="pm-row"
                    :class="{on: item.selected}"
                    :aria-pressed="item.selected"
                    @click="toggleDraft(item.id)"
                  >
                    <span class="pm-row-name">{{item.name}}</span>
                    <span class="pm-check" :class="{on: item.selected}" aria-hidden="true">
                      <Check v-if="item.selected" :size="12.5" :stroke-width="2.8"/>
                    </span>
                  </button>
                </div>
              </div>
            </template>

            <!-- Small List (≤ 8 items): Clean Single Card with Selected on Top -->
            <template v-else>
              <div v-if="pickerFlatItems.length" class="pm-group">
                <h4 class="pm-group-title">
                  <span>提醒设备</span>
                  <small>{{draftSet.size}}/{{pickerChoices.length}}</small>
                </h4>
                <div class="pm-group-card">
                  <button
                    v-for="item in pickerFlatItems"
                    :key="item.id"
                    type="button"
                    class="pm-row"
                    :class="{on: item.selected}"
                    :aria-pressed="item.selected"
                    @click="toggleDraft(item.id)"
                  >
                    <span class="pm-row-copy">
                      <span class="pm-row-name">{{item.name}}</span>
                      <small v-if="item.sub" class="pm-row-sub">{{item.sub}}</small>
                    </span>
                    <span class="pm-check" :class="{on: item.selected}" aria-hidden="true">
                      <Check v-if="item.selected" :size="12.5" :stroke-width="2.8"/>
                    </span>
                  </button>
                </div>
              </div>
              <p v-else class="pm-empty">暂无支持的设备</p>
            </template>
          </div>
        </section>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.proactive {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.pro-empty-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px;
  font-size: 12.5px;
  color: var(--ink-muted);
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

/* Uniform 6-Row List */
.pro-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 16px;
}

.pro-row + .pro-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 44px;
  right: 16px;
  height: 1px;
  background: var(--border-subtle);
}

.pro-row-main {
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

.pro-row-main:active {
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
  font-size: 12px;
  font-weight: 500;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}

.pro-row-meta.partial {
  color: var(--ink-secondary);
}

.pro-chev {
  color: var(--ink-muted);
  opacity: 0.48;
  flex: none;
}

/* Align 36px sub-switch center with 42px master switch above */
.pro-sw-slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  flex: none;
}

/* Quiet Hours & Repeat Interval */
.pro-prefs {
  border-top: 1px solid var(--border-subtle);
}

.pro-quiet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 50px;
  padding: 8px 14px 8px 16px;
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
  padding: 12px 16px 12px;
  border-top: 1px solid var(--border-subtle);
}

.pro-pills {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.pro-pill {
  height: 32px;
  border-radius: 10px;
  background: var(--surface-soft);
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

.pro-foot {
  margin: 0;
  padding: 0 16px 13px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

/* Tri-State Sub-Switch */
.pro-switch.sub {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  background: #e3e9e9;
  flex: none;
  transition: background-color 180ms ease;
}

.pro-switch.sub:active {
  transform: none;
}

.pro-switch.sub::before {
  content: '';
  position: absolute;
  inset: -8px -6px;
}

.pro-switch.sub::after {
  content: '';
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 2.5px rgba(0, 0, 0, 0.14);
  transition: transform 180ms var(--ease-out);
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

/* Unified Multi-Select Bottom Sheet */
.pm-mask {
  position: fixed;
  inset: 0;
  z-index: 44;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: pm-fade 150ms ease;
}

.pm-sheet {
  width: min(100%, 560px);
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  background: #f3f6f6;
  border-radius: 24px 24px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: pm-rise 200ms var(--ease-out);
}

.pm-sheet .sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -14px;
  padding: 10px 14px 10px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pm-sheet .sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(18, 42, 46, 0.14);
  margin: 0 auto;
}

.pm-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.pm-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.pm-title b {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-primary);
  white-space: nowrap;
}

.pm-title small {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pm-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.pm-act-ghost,
.pm-act-done {
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
}

.pm-act-ghost {
  background: var(--surface);
  color: var(--ink-secondary);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.pm-act-done {
  background: var(--teal-700);
  color: #ffffff;
}

.pm-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 11px;
  border-radius: 11px;
  background: var(--surface);
  color: var(--ink-muted);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.pm-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font-size: 13.5px;
  color: var(--ink-primary);
}

.pm-search-clear {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-muted);
  flex: none;
}

.pm-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 2px;
}

.pm-note {
  margin: 0 4px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ink-muted);
}

.pm-dur-card {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  padding: 10px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--card-ring);
}

.pm-empty {
  margin: 0;
  padding: 28px 0;
  text-align: center;
  font-size: 13px;
  color: var(--ink-muted);
}

.pm-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pm-group-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
}

.pm-group-title small {
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.pm-all-banner {
  padding: 11px 14px;
  border-radius: 14px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 12.5px;
  font-weight: 500;
}

.pm-sel-card {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--card-ring);
}

.pm-sel-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  min-height: 28px;
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 12px;
  font-weight: 500;
}

.pm-sel-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pm-group-card {
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--card-ring);
  overflow: hidden;
}

.pm-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 46px;
  padding: 10px 14px;
  text-align: left;
  color: var(--ink-primary);
  font-size: 14px;
  font-weight: 500;
}

.pm-row:active {
  transform: none;
}

.pm-row + .pm-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 14px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.pm-row.on {
  color: var(--ok-text);
  font-weight: 600;
}

.pm-row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.pm-row-name {
  min-width: 0;
  line-height: 1.35;
}

.pm-row-sub {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
  white-space: nowrap;
  flex: none;
}

.pm-check {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1.5px solid var(--border-default);
  color: transparent;
  flex: none;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}

.pm-check.on {
  border-color: var(--teal-700);
  background: var(--teal-700);
  color: #ffffff;
}

@keyframes pm-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes pm-rise {
  from { transform: translateY(20px); opacity: 0.75; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
