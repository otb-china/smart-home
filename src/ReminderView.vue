<script setup lang="ts">
import {features} from './features'
import {computed, ref, watch} from 'vue'
import {
  ChevronLeft, ChevronDown, Bell, SlidersHorizontal, BellRing,
  BatteryCharging, BatteryMedium, Layers
} from 'lucide-vue-next'
import ReminderOptions from './ReminderOptions.vue'
import ProactiveOptions, {type ProactiveHeaderState} from './ProactiveOptions.vue'
import {
  alertThresholds, saveAlertThresholds,
  LITHIUM_PRESETS, DRY_PRESETS, SUPPLY_PRESETS,
  type AlertThresholds
} from './alertThresholds'
import {speakers, type ReminderSettings} from './reminders'

export type ReminderSection = 'way' | 'thresholds' | 'proactive'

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
  if (proactiveState.value.enabled && open.value === 'proactive') {
    open.value = null
  }
  proactiveRef.value?.toggleMaster()
}

function toggle(sec: ReminderSection) {
  open.value = open.value === sec ? null : sec
}

const waySummary = computed(() => {
  const s = settings.value
  const quiet = s.start === s.end ? '' : ` · 免打扰 ${s.start}–${s.end}`
  if (s.mode === 'phone') return '仅手机推送'
  if (s.mode === 'smart') return `智能提醒${quiet}`
  const sp = speakers.value.find(item => item.target.notify === s.speaker)
  return sp ? `手机 + ${sp.label}${quiet}` : '原音箱不可用，请重选'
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
</script>

<template>
  <div class="rem-page">
    <div class="head-bar">
      <button type="button" class="back-icon" aria-label="返回我的" @click="emit('back')">
        <ChevronLeft :size="20" :stroke-width="2.1"/>
      </button>
      <h2>提醒</h2>
    </div>

    <div class="acc-list">
      <!-- 1. 提醒方式 -->
      <section v-if="features.phonePush" class="acc-card" :class="{open: open === 'way'}">
        <button
          type="button"
          class="acc-head"
          :aria-expanded="open === 'way'"
          @click="toggle('way')"
        >
          <span class="acc-ico tone-teal" aria-hidden="true">
            <Bell :size="17" :stroke-width="1.95"/>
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

        <div v-if="open === 'way'" class="acc-body way-body">
          <ReminderOptions v-model="settings"/>
        </div>
      </section>

      <!-- 2. 预警阈值 -->
      <section class="acc-card" :class="{open: open === 'thresholds'}">
        <button
          type="button"
          class="acc-head"
          :aria-expanded="open === 'thresholds'"
          @click="toggle('thresholds')"
        >
          <span class="acc-ico tone-amber" aria-hidden="true">
            <SlidersHorizontal :size="16.5" :stroke-width="1.95"/>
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

        <div v-if="open === 'thresholds'" class="acc-body thr-body">
          <div class="thr-block">
            <div class="thr-row-head">
              <span class="thr-label">
                <BatteryCharging :size="14.5" :stroke-width="2" class="thr-ico" aria-hidden="true"/>
                <b>锂电池</b>
                <small>充电类 · 门锁 / 扫地机</small>
              </span>
              <span class="thr-val">≤ {{alertThresholds.lithium}}%</span>
            </div>
            <div class="thr-pills">
              <button
                v-for="n in LITHIUM_PRESETS"
                :key="n"
                type="button"
                class="thr-pill"
                :class="{on: alertThresholds.lithium === n}"
                :aria-pressed="alertThresholds.lithium === n"
                @click="pickThreshold('lithium', n)"
              >{{n}}%</button>
            </div>
          </div>

          <div class="thr-block">
            <div class="thr-row-head">
              <span class="thr-label">
                <BatteryMedium :size="14.5" :stroke-width="2" class="thr-ico" aria-hidden="true"/>
                <b>干电池</b>
                <small>消耗类 · 传感器 / 开关</small>
              </span>
              <span class="thr-val">≤ {{alertThresholds.dry}}%</span>
            </div>
            <div class="thr-pills">
              <button
                v-for="n in DRY_PRESETS"
                :key="n"
                type="button"
                class="thr-pill"
                :class="{on: alertThresholds.dry === n}"
                :aria-pressed="alertThresholds.dry === n"
                @click="pickThreshold('dry', n)"
              >{{n}}%</button>
            </div>
          </div>

          <div class="thr-block">
            <div class="thr-row-head">
              <span class="thr-label">
                <Layers :size="14" :stroke-width="2" class="thr-ico" aria-hidden="true"/>
                <b>耗材余量</b>
                <small>滤芯 / 刷头 / 滤网</small>
              </span>
              <span class="thr-val">{{alertThresholds.supply === 0 ? '0% 用尽' : `≤ ${alertThresholds.supply}%`}}</span>
            </div>
            <div class="thr-pills">
              <button
                v-for="n in SUPPLY_PRESETS"
                :key="n"
                type="button"
                class="thr-pill"
                :class="{on: alertThresholds.supply === n}"
                :aria-pressed="alertThresholds.supply === n"
                @click="pickThreshold('supply', n)"
              >{{n}}%</button>
            </div>
          </div>

          <p v-if="features.phonePush && features.electricity" class="thr-foot">首页异常与手机推送共用此阈值</p>
        </div>
      </section>

      <!-- 3. 主动提醒 -->
      <section v-if="features.phonePush && features.electricity" class="acc-card" :class="{open: open === 'proactive'}">
        <div class="acc-head-row">
          <button
            type="button"
            class="acc-head"
            :aria-expanded="open === 'proactive'"
            @click="toggle('proactive')"
          >
            <span class="acc-ico tone-teal" aria-hidden="true">
              <BellRing :size="16.5" :stroke-width="1.95"/>
            </span>
            <span class="acc-copy">
              <b>主动提醒</b>
              <small>{{proactiveState.summary}}</small>
            </span>
            <ChevronDown
              :size="16"
              :stroke-width="2"
              class="acc-caret"
              :class="{open: open === 'proactive'}"
              aria-hidden="true"
            />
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

        <div v-show="open === 'proactive'" class="acc-body pro-body">
          <ProactiveOptions ref="proactiveRef" :cards="cards" :rooms="rooms" @state="proactiveState = $event"/>
        </div>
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

.acc-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.acc-card {
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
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
  width: 36px;
  height: 36px;
  border-radius: 11px;
  flex: none;
}

.acc-ico.tone-teal {
  background: rgba(25, 110, 102, 0.1);
  color: var(--ok-text);
}

.acc-ico.tone-amber {
  background: rgba(214, 146, 52, 0.12);
  color: #b5741d;
}

.acc-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.acc-copy b {
  font-size: 15px;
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
  border-top: 1px solid var(--border-subtle);
}

/* 1. 提醒方式 embedded inside accordion card */
.way-body {
  padding: 14px 16px 15px;
}

.way-body :deep(.reminder-options) {
  gap: 10px;
}

.way-body :deep(.rem-opt) {
  height: 40px;
  padding: 0 12px;
  border-radius: 11px;
  background: var(--surface-soft);
  box-shadow: none;
  font-size: 13px;
}

.way-body :deep(.rem-opt.on) {
  background: var(--ok-bg);
  color: var(--ok-text);
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.way-body :deep(.rem-quiet-card) {
  min-height: 0;
  padding: 12px 0 2px;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  border-top: 1px solid var(--border-subtle);
}

.way-body :deep(.rem-hint) {
  margin: 0;
  padding: 0;
}

/* 2. 预警阈值 embedded inside accordion card */
.thr-block {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 13px 16px 14px;
}

.thr-block + .thr-block {
  border-top: 1px solid var(--border-subtle);
}

.thr-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.thr-label {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.thr-ico {
  align-self: center;
  color: var(--ok-text);
  flex: none;
}

.thr-label b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.thr-label small {
  font-size: 11.5px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thr-val {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}

.thr-pills {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.thr-pill {
  height: 32px;
  border-radius: 10px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.thr-pill:active {
  transform: none;
}

.thr-pill.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.thr-foot {
  margin: 0;
  padding: 0 16px 13px;
  font-size: 11.5px;
  color: var(--ink-muted);
}
</style>
