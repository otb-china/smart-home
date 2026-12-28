<script setup lang="ts">
import {ref} from 'vue'
import {ChevronLeft, BatteryCharging, BatteryMedium, Layers} from 'lucide-vue-next'
import ReminderOptions from './ReminderOptions.vue'
import ProactiveOptions from './ProactiveOptions.vue'
import {
  alertThresholds, saveAlertThresholds,
  LITHIUM_PRESETS, DRY_PRESETS, SUPPLY_PRESETS,
  type AlertThresholds
} from './alertThresholds'
import type {ReminderSettings} from './reminders'

const settings = defineModel<ReminderSettings>({required: true})
const emit = defineEmits<{back: []}>()

const proactiveRef = ref<{syncThresholds: (t: AlertThresholds) => void} | null>(null)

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

    <section class="rem-section">
      <div class="sec-head">
        <h3>提醒方式</h3>
      </div>
      <ReminderOptions v-model="settings"/>
    </section>

    <section class="rem-section">
      <div class="sec-head">
        <h3>预警阈值</h3>
        <small>首页异常与手机推送共用</small>
      </div>
      <div class="thr-card">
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
      </div>
    </section>

    <section class="rem-section">
      <div class="sec-head">
        <h3>主动提醒</h3>
      </div>
      <ProactiveOptions ref="proactiveRef"/>
    </section>
  </div>
</template>

<style scoped>
.rem-page {
  margin: 0 auto;
  max-width: 640px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.head-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 -12px -4px;
  padding: calc(14px + env(safe-area-inset-top)) 12px 10px;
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

.rem-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 4px;
}

.sec-head h3 {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-muted);
}

.sec-head small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.thr-card {
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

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

.rem-page :deep(.rem-opt) {
  height: 46px;
  padding: 0 14px;
  border-radius: 16px;
  font-size: 13.5px;
  box-shadow: var(--card-ring), var(--shadow-sm);
}

.rem-page :deep(.rem-opt.on) {
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34), var(--shadow-xs);
}

.rem-page :deep(.rem-quiet-card) {
  min-height: 48px;
  padding: 7px 10px 7px 14px;
  border-radius: 16px;
  box-shadow: var(--card-ring), var(--shadow-sm);
}

.rem-page :deep(.rem-hint) {
  padding: 0 4px;
}
</style>
