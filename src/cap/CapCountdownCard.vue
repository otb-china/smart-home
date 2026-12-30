<script setup lang="ts">
import {computed, ref} from 'vue'
import {Clock} from 'lucide-vue-next'
import type {CountdownCap} from '../capabilities'
import {formatDurationMinutes} from '../entityQuirks'
import CapRangeControl from './CapRangeControl.vue'

const props = defineProps<{
  cap: CountdownCap
  disabled?: boolean
}>()

const customOpen = ref(false)
const busyLocal = ref(false)

const isDisabled = computed(() => !!(props.disabled || props.cap.disabled || busyLocal.value))

const isCustomActive = computed(() =>
  props.cap.active && !props.cap.presets.includes(props.cap.configuredMinutes)
)

const statusSub = computed(() => {
  if (!props.cap.active) return '未开启'
  if (props.cap.remainingMinutes > 0) {
    return `剩余 ${formatDurationMinutes(props.cap.remainingMinutes)}后关闭`
  }
  if (props.cap.standbyHint) return props.cap.standbyHint
  return `已设定 ${formatDurationMinutes(props.cap.configuredMinutes)}后关闭`
})

function shortPresetLabel(mins: number) {
  if (mins >= 60 && mins % 60 === 0) return `${mins / 60}小时`
  return `${mins}分`
}

async function runPreset(mins: number) {
  if (isDisabled.value) return
  customOpen.value = false
  busyLocal.value = true
  try {
    await props.cap.start(mins)
  } finally {
    busyLocal.value = false
  }
}

async function onToggleSwitch() {
  if (isDisabled.value) return
  busyLocal.value = true
  try {
    if (props.cap.active) {
      customOpen.value = false
      await props.cap.cancel()
    } else {
      await props.cap.start(props.cap.configuredMinutes || props.cap.presets[0] || 30)
    }
  } finally {
    busyLocal.value = false
  }
}

async function onCommitCustom(mins: number) {
  if (isDisabled.value) return
  busyLocal.value = true
  try {
    await props.cap.start(mins)
  } finally {
    busyLocal.value = false
  }
}
</script>

<template>
  <section class="cap-card cap-countdown-card">
    <div class="cd-head">
      <span class="cd-ico" :class="{on: cap.active}" aria-hidden="true">
        <Clock :size="16" :stroke-width="2"/>
      </span>
      <span class="cd-copy">
        <b>{{cap.label}}</b>
        <small :class="{active: cap.active}">{{statusSub}}</small>
      </span>
      <button
        type="button"
        class="cap-switch"
        role="switch"
        :aria-label="cap.label"
        :aria-checked="cap.active"
        :disabled="isDisabled"
        @click="onToggleSwitch"
      />
    </div>

    <div
      class="cap-seg-track cd-presets"
      role="group"
      aria-label="倒计时快捷时长"
      :style="{gridTemplateColumns: `repeat(${cap.presets.length + 1}, minmax(0, 1fr))`}"
    >
      <button
        v-for="m in cap.presets"
        :key="m"
        type="button"
        class="cap-seg-btn"
        :class="{on: cap.active && cap.configuredMinutes === m}"
        :aria-pressed="cap.active && cap.configuredMinutes === m"
        :disabled="isDisabled"
        @click="runPreset(m)"
      >{{shortPresetLabel(m)}}</button>

      <button
        type="button"
        class="cap-seg-btn"
        :class="{on: customOpen || isCustomActive}"
        :aria-expanded="customOpen"
        :disabled="isDisabled"
        @click="customOpen = !customOpen"
      >{{isCustomActive ? shortPresetLabel(cap.configuredMinutes) : '自选'}}</button>
    </div>

    <div class="cap-collapse" :class="{open: customOpen}" :inert="!customOpen">
      <div class="cap-collapse-inner">
        <div class="cd-custom-wrap">
          <CapRangeControl
            bare
            label="自定义时长"
            :value="cap.configuredMinutes"
            :min="cap.maxMinutes >= 60 ? Math.max(5, cap.minMinutes) : cap.minMinutes"
            :max="cap.maxMinutes"
            :step="cap.maxMinutes >= 60 ? Math.max(5, cap.stepMinutes) : cap.stepMinutes"
            :format-value="formatDurationMinutes"
            :disabled="isDisabled"
            @commit="onCommitCustom"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.cap-card {
  flex: none;
  border-radius: 18px;
  background: #f6f8f8;
  padding: 12px 14px 13px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cd-head {
  display: flex;
  align-items: center;
  gap: 11px;
}

.cd-ico {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: rgba(18, 42, 46, 0.06);
  color: var(--ink-muted);
  flex: none;
  transition: background-color 160ms ease, color 160ms ease;
}

.cd-ico.on {
  background: #e6f4f0;
  color: var(--teal-700);
}

.cd-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.cd-copy b {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary);
}

.cd-copy small {
  font-size: 12px;
  line-height: 1.3;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cd-copy small.active {
  color: var(--ok-text);
  font-weight: 500;
}

.cap-switch {
  position: relative;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  background: #dfe5e6;
  flex: none;
  transition: background-color 180ms ease;
}

.cap-switch:active {
  transform: none;
}

.cap-switch::before {
  content: '';
  position: absolute;
  inset: -8px -4px;
}

.cap-switch::after {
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

.cap-switch[aria-checked="true"] {
  background: var(--teal-700);
}

.cap-switch[aria-checked="true"]::after {
  transform: translateX(18px);
}

.cap-switch:disabled {
  opacity: 0.45;
}

.cap-seg-track {
  display: grid;
  gap: 2px;
  padding: 3px;
  border-radius: 12px;
  background: rgba(18, 42, 46, 0.055);
}

.cap-seg-btn {
  height: 30px;
  padding: 0 4px;
  border-radius: 9px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.cap-seg-btn:active {
  transform: none;
}

.cap-seg-btn.on {
  background: #ffffff;
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.08);
}

.cap-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 210ms var(--ease-out), opacity 170ms ease;
}

.cap-collapse.open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.cap-collapse-inner {
  min-height: 0;
  overflow: hidden;
}

.cd-custom-wrap {
  padding-top: 10px;
  border-top: 1px solid var(--border-subtle);
}
</style>
