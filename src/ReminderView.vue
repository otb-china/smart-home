<script setup lang="ts">
import {features} from './features'
import {computed, ref, watch} from 'vue'
import {
  ChevronLeft, ChevronDown, Bell, SlidersHorizontal, BellRing, Moon
} from 'lucide-vue-next'
import ReminderOptions from './ReminderOptions.vue'
import ProactiveOptions, {type ProactiveHeaderState} from './ProactiveOptions.vue'
import TimeRangePill from './TimeRangePill.vue'
import {
  alertThresholds, saveAlertThresholds,
  LITHIUM_PRESETS, DRY_PRESETS, SUPPLY_PRESETS,
  type AlertThresholds
} from './alertThresholds'
import {selectedSpeakers, speakers, type ReminderSettings} from './reminders'

export type ReminderSection = 'way' | 'thresholds' | 'proactive' | 'quiet'

const props = defineProps<{
  initialSection?: ReminderSection | null
  cards: readonly {id: string; name: string; room: string; roomKey?: string}[]
  rooms?: ReadonlyMap<string, string>
}>()
const settings = defineModel<ReminderSettings>({required: true})
const emit = defineEmits<{back: []}>()

const open = ref<ReminderSection | null>(props.initialSection ?? null)
watch(() => props.initialSection, v => { open.value = v ?? null })

const proactiveRef = ref<{
  syncThresholds: (t: AlertThresholds) => void
  setQuietRange: (start: string, end: string) => void
  toggleMaster: () => void
  retry: () => void
} | null>(null)
const proactiveState = ref<ProactiveHeaderState>({
  summary: '读取中…',
  ready: false,
  enabled: false,
  busy: false,
  error: ''
})

function onToggleProactiveMaster() {
  if (proactiveState.value.enabled) {
    if (open.value === 'proactive') open.value = null
  } else {
    open.value = 'proactive'
  }
  proactiveRef.value?.toggleMaster()
}

function onTapProactiveHead() {
  if (proactiveState.value.error) {
    proactiveRef.value?.retry()
    return
  }
  if (!proactiveState.value.ready) return
  if (!proactiveState.value.enabled) {
    open.value = 'proactive'
    proactiveRef.value?.toggleMaster()
    return
  }
  toggle('proactive')
}

function toggle(sec: ReminderSection) {
  open.value = open.value === sec ? null : sec
}

const waySummary = computed(() => {
  const s = settings.value
  if (s.mode === 'phone') return '仅手机'
  if (s.mode === 'smart') return '智能提醒 · 有人才播'
  const chosen = selectedSpeakers(s)
  if (!chosen.length) return '固定音箱 · 未选'
  if (chosen.length > 1) return `固定音箱 · 已选 ${chosen.length} 台`
  const sp = speakers.value.find(item => item.target.notify === chosen[0])
  return sp ? `固定音箱 · ${sp.label}` : '原音箱不可用，请重选'
})

const thresholdSummary = computed(() => {
  const t = alertThresholds.value
  return `锂电 ${t.lithium}% · 干电 ${t.dry}% · 耗材 ${t.supply}%`
})

function pickThreshold(key: keyof AlertThresholds, value: number) {
  const next: AlertThresholds = {...alertThresholds.value, [key]: value}
  saveAlertThresholds(next)
  proactiveRef.value?.syncThresholds(next)
}

const QUIET_PRESETS = [
  {label: '22:00–07:00', start: '22:00', end: '07:00'},
  {label: '23:00–07:00', start: '23:00', end: '07:00'},
  {label: '23:00–08:00', start: '23:00', end: '08:00'}
] as const

const quietSheetRef = ref<{open: () => void} | null>(null)
const lastQuietRange = ref<{start: string; end: string}>({
  start: settings.value.start && settings.value.start !== settings.value.end ? settings.value.start : '22:00',
  end: settings.value.end && settings.value.start !== settings.value.end ? settings.value.end : '07:00'
})
watch(() => [settings.value.start, settings.value.end] as const, ([s, e]) => {
  if (s && e && s !== e) lastQuietRange.value = {start: s, end: e}
})
const quietEnabled = computed(() => !!settings.value.start && settings.value.start !== settings.value.end)
const isCustomQuiet = computed(() =>
  quietEnabled.value &&
  !QUIET_PRESETS.some(p => p.start === settings.value.start && p.end === settings.value.end)
)

function setUnifiedQuiet(start: string, end: string) {
  if (start && end && start !== end) lastQuietRange.value = {start, end}
  settings.value = {...settings.value, start, end}
  proactiveRef.value?.setQuietRange(start, end)
}

function toggleUnifiedQuiet() {
  if (proactiveState.value.busy) return
  if (quietEnabled.value) {
    if (open.value === 'quiet') open.value = null
    const anchor = settings.value.start || lastQuietRange.value.start
    setUnifiedQuiet(anchor, anchor)
  } else {
    open.value = 'quiet'
    setUnifiedQuiet(lastQuietRange.value.start, lastQuietRange.value.end)
  }
}

function onTapQuietHead() {
  if (proactiveState.value.busy) return
  if (!quietEnabled.value) {
    toggleUnifiedQuiet()
    return
  }
  toggle('quiet')
}
</script>

<template>
  <div class="rem-page">
    <div class="head-bar">
      <button type="button" class="back-icon" aria-label="返回我的" @click="emit('back')">
        <ChevronLeft :size="20" :stroke-width="2.1"/>
      </button>
      <h2>提醒</h2>
    </div>

    <div class="rem-card">
      <!-- 1. 提醒方式 -->
      <section v-if="features.phonePush" class="acc-item" :class="{open: open === 'way'}">
        <button
          type="button"
          class="acc-head"
          :aria-expanded="open === 'way'"
          @click="toggle('way')"
        >
          <span class="acc-ico tone-teal" aria-hidden="true">
            <Bell :size="16" :stroke-width="1.95"/>
          </span>
          <span class="acc-copy">
            <b>提醒方式</b>
            <small>{{waySummary}}</small>
          </span>
          <ChevronDown
            :size="16"
            :stroke-width="2"
            class="acc-caret"
            :class="{open: open === 'way'}"
            aria-hidden="true"
          />
        </button>

        <div class="acc-collapse" :class="{open: open === 'way'}" :inert="open !== 'way'">
          <div class="acc-collapse-inner">
            <div class="acc-body way-body">
              <ReminderOptions v-model="settings" :show-quiet="false"/>
            </div>
          </div>
        </div>
      </section>

      <!-- 2. 预警阈值 -->
      <section class="acc-item" :class="{open: open === 'thresholds'}">
        <button
          type="button"
          class="acc-head"
          :aria-expanded="open === 'thresholds'"
          @click="toggle('thresholds')"
        >
          <span class="acc-ico tone-amber" aria-hidden="true">
            <SlidersHorizontal :size="15.5" :stroke-width="1.95"/>
          </span>
          <span class="acc-copy">
            <b>预警阈值</b>
            <small>{{thresholdSummary}}</small>
          </span>
          <ChevronDown
            :size="16"
            :stroke-width="2"
            class="acc-caret"
            :class="{open: open === 'thresholds'}"
            aria-hidden="true"
          />
        </button>

        <div class="acc-collapse" :class="{open: open === 'thresholds'}" :inert="open !== 'thresholds'">
          <div class="acc-collapse-inner">
            <div class="acc-body thr-body">
              <div class="thr-block">
                <div class="thr-label">
                  <b>锂电池</b>
                  <small>充电类</small>
                </div>
                <div class="seg-track" role="radiogroup" aria-label="锂电池低电量阈值">
                  <button
                    v-for="n in LITHIUM_PRESETS"
                    :key="n"
                    type="button"
                    role="radio"
                    class="thr-pill"
                    :class="{on: alertThresholds.lithium === n}"
                    :aria-checked="alertThresholds.lithium === n"
                    @click="pickThreshold('lithium', n)"
                  >{{n}}%</button>
                </div>
              </div>

              <div class="thr-block">
                <div class="thr-label">
                  <b>干电池</b>
                  <small>消耗类</small>
                </div>
                <div class="seg-track" role="radiogroup" aria-label="干电池低电量阈值">
                  <button
                    v-for="n in DRY_PRESETS"
                    :key="n"
                    type="button"
                    role="radio"
                    class="thr-pill"
                    :class="{on: alertThresholds.dry === n}"
                    :aria-checked="alertThresholds.dry === n"
                    @click="pickThreshold('dry', n)"
                  >{{n}}%</button>
                </div>
              </div>

              <div class="thr-block">
                <div class="thr-label">
                  <b>耗材余量</b>
                  <small>滤芯 · 刷头</small>
                </div>
                <div class="seg-track" role="radiogroup" aria-label="耗材预警阈值">
                  <button
                    v-for="n in SUPPLY_PRESETS"
                    :key="n"
                    type="button"
                    role="radio"
                    class="thr-pill"
                    :class="{on: alertThresholds.supply === n}"
                    :aria-checked="alertThresholds.supply === n"
                    @click="pickThreshold('supply', n)"
                  >{{n}}%</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 3. 主动提醒 -->
      <section v-if="features.phonePush && features.electricity" class="acc-item" :class="{open: open === 'proactive' && proactiveState.enabled}">
        <div class="acc-head-row">
          <button
            type="button"
            class="acc-head"
            :aria-expanded="open === 'proactive' && proactiveState.enabled"
            @click="onTapProactiveHead"
          >
            <span class="acc-ico tone-sky" aria-hidden="true">
              <BellRing :size="15.5" :stroke-width="1.95"/>
            </span>
            <span class="acc-copy">
              <b>主动提醒</b>
              <small class="acc-sub-line">
                <span class="acc-sub-text">{{proactiveState.summary}}</span>
                <ChevronDown
                  v-if="proactiveState.enabled"
                  :size="12.5"
                  :stroke-width="2.15"
                  class="sub-caret"
                  :class="{open: open === 'proactive'}"
                  aria-hidden="true"
                />
              </small>
            </span>
          </button>

          <button
            v-if="proactiveState.ready && !proactiveState.error"
            type="button"
            class="pro-switch acc-master-sw"
            role="switch"
            aria-label="主动提醒总开关"
            :aria-checked="proactiveState.enabled"
            :disabled="proactiveState.busy"
            @click="onToggleProactiveMaster"
          />
        </div>

        <div class="acc-collapse" :class="{open: open === 'proactive' && proactiveState.enabled}" :inert="open !== 'proactive' || !proactiveState.enabled">
          <div class="acc-collapse-inner">
            <div class="acc-body pro-body">
              <ProactiveOptions ref="proactiveRef" :cards="cards" :rooms="rooms" @state="proactiveState = $event"/>
            </div>
          </div>
        </div>
      </section>

      <!-- 4. 统一免打扰时段 -->
      <section v-if="features.phonePush" class="acc-item quiet-item" :class="{open: open === 'quiet' && quietEnabled}">
        <div class="acc-head-row">
          <button
            type="button"
            class="acc-head"
            :aria-expanded="open === 'quiet' && quietEnabled"
            :disabled="proactiveState.busy"
            @click="onTapQuietHead"
          >
            <span class="acc-ico tone-indigo" aria-hidden="true">
              <Moon :size="15.5" :stroke-width="1.95"/>
            </span>
            <span class="acc-copy">
              <b>免打扰</b>
              <small class="acc-sub-line">
                <span class="acc-sub-text">{{quietEnabled ? `${settings.start} – ${settings.end}` : '已关闭'}}</span>
                <ChevronDown
                  v-if="quietEnabled"
                  :size="12.5"
                  :stroke-width="2.15"
                  class="sub-caret"
                  :class="{open: open === 'quiet'}"
                  aria-hidden="true"
                />
              </small>
            </span>
          </button>

          <button
            type="button"
            class="pro-switch acc-master-sw"
            role="switch"
            aria-label="免打扰总开关"
            :aria-checked="quietEnabled"
            :disabled="proactiveState.busy"
            @click="toggleUnifiedQuiet"
          />
        </div>

        <div class="acc-collapse" :class="{open: open === 'quiet' && quietEnabled}" :inert="open !== 'quiet' || !quietEnabled">
          <div class="acc-collapse-inner">
            <div class="acc-body quiet-body">
              <div class="seg-track three" role="radiogroup" aria-label="常用免打扰时段">
                <button
                  v-for="p in QUIET_PRESETS"
                  :key="p.label"
                  type="button"
                  role="radio"
                  class="thr-pill quiet-pill"
                  :class="{on: settings.start === p.start && settings.end === p.end}"
                  :aria-checked="settings.start === p.start && settings.end === p.end"
                  :disabled="proactiveState.busy"
                  @click="setUnifiedQuiet(p.start, p.end)"
                >{{p.label}}</button>
              </div>

              <button
                type="button"
                class="quiet-custom-row"
                :disabled="proactiveState.busy"
                @click="quietSheetRef?.open()"
              >
                <span class="quiet-custom-label">自定义时段</span>
                <span class="quiet-custom-pill" :class="{active: isCustomQuiet}">
                  {{isCustomQuiet ? `${settings.start} – ${settings.end}` : '调整'}}
                </span>
              </button>
            </div>
          </div>
        </div>

        <TimeRangePill
          ref="quietSheetRef"
          hide-trigger
          :allow-disable="false"
          title="免打扰时段"
          :start="settings.start"
          :end="settings.end"
          :fallback-start="lastQuietRange.start"
          :fallback-end="lastQuietRange.end"
          :disabled="proactiveState.busy"
          @update="setUnifiedQuiet"
        />
      </section>
    </div>
  </div>
</template>

<style scoped>
.rem-page {
  margin: 0 auto;
  max-width: 640px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.head-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 calc(-1 * var(--shell-x)) -2px;
  padding: calc(14px + env(safe-area-inset-top)) var(--shell-x) 10px;
  background: rgba(237, 242, 242, 0.88);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.back-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  box-shadow: var(--card-ring), var(--shadow-xs);
  color: var(--ink-primary);
  flex: none;
}

.head-bar h2 {
  margin: 0;
  flex: 1;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.rem-card {
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.acc-item {
  position: relative;
}

.acc-item + .acc-item::before {
  content: '';
  position: absolute;
  top: 0;
  left: 60px;
  right: 16px;
  height: 1px;
  background: var(--border-subtle);
  z-index: 1;
}

.acc-item.open + .acc-item::before {
  left: 0;
  right: 0;
}

.acc-head-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 16px;
}

.acc-head-row .acc-head {
  flex: 1;
  min-width: 0;
  padding-right: 2px;
}

.acc-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 15px 16px;
  text-align: left;
  color: var(--ink-primary);
}

.acc-master-sw {
  position: relative;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  background: #dfe5e6;
  flex: none;
  transition: background-color 180ms ease;
}

.acc-master-sw:active {
  transform: none;
}

.acc-master-sw::before {
  content: '';
  position: absolute;
  inset: -8px -4px;
}

.acc-master-sw::after {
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

.acc-master-sw[aria-checked="true"] {
  background: var(--teal-700);
}

.acc-master-sw[aria-checked="true"]::after {
  transform: translateX(18px);
}

.acc-head:active {
  transform: none;
}

.acc-ico {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  flex: none;
}

.acc-ico.tone-teal {
  background: #eaf5f2;
  color: #19665e;
}

.acc-ico.tone-amber {
  background: #fdf2e6;
  color: #b4651c;
}

.acc-ico.tone-sky {
  background: #edf4fb;
  color: #2b6496;
}

.acc-ico.tone-indigo {
  background: #eef1f9;
  color: #4a578f;
}

.acc-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 210ms var(--ease-out), opacity 170ms ease;
}

.acc-collapse.open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.acc-collapse-inner {
  min-height: 0;
  overflow: hidden;
}

.acc-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.acc-copy b {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary);
}

.acc-copy small {
  font-size: 12px;
  line-height: 1.35;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acc-copy small.acc-sub-line {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 100%;
  overflow: visible;
}

.acc-sub-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sub-caret {
  flex: none;
  color: var(--ink-muted);
  opacity: 0.72;
  transition: transform 200ms var(--ease-out);
}

.sub-caret.open {
  transform: rotate(180deg);
}

.acc-caret {
  color: var(--ink-muted);
  opacity: 0.56;
  flex: none;
  transition: transform 200ms var(--ease-out);
}

.acc-caret.open {
  transform: rotate(180deg);
}

.acc-body {
  background: #f6f8f8;
  border-top: 1px solid var(--border-subtle);
}

/* 1. 提醒方式 */
.way-body {
  padding: 13px 16px 14px;
}

.way-body :deep(.reminder-options) {
  gap: 10px;
}

.way-body :deep(.rem-quiet-card) {
  min-height: 0;
  padding: 11px 0 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  border-top: 1px solid var(--border-subtle);
}

.way-body :deep(.tr-pill) {
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.06);
}

/* 2. 预警阈值 (Quiet Segmented Tracks) */
.thr-body {
  padding: 13px 16px 15px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.thr-block {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.thr-label {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 0 2px;
  min-width: 0;
}

.thr-label b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.thr-label small {
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.seg-track {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 2px;
  padding: 3px;
  border-radius: 12px;
  background: rgba(18, 42, 46, 0.055);
}

.thr-pill {
  height: 30px;
  border-radius: 9px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.thr-pill:active {
  transform: none;
}

.thr-pill.on {
  background: #ffffff;
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.08);
}

/* 4. 免打扰原地展开 */
.quiet-body {
  padding: 13px 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.seg-track.three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.quiet-pill {
  font-size: 12px;
  white-space: nowrap;
}

.quiet-custom-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 2px 0;
  border-top: 1px solid var(--border-subtle);
  text-align: left;
  color: var(--ink-primary);
}

.quiet-custom-row:active {
  transform: none;
}

.quiet-custom-label {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
}

.quiet-custom-pill {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 11px;
  border-radius: 9px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.08);
}

.quiet-custom-pill.active {
  background: var(--ok-bg);
  color: var(--ok-text);
  box-shadow: inset 0 0 0 1px rgba(20, 102, 94, 0.22);
}
</style>
