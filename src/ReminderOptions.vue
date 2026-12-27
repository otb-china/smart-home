<script setup lang="ts">
import {computed} from 'vue'
import {Check, Moon, Smartphone, Sparkles, Speaker} from 'lucide-vue-next'
import {speakers,type ReminderSettings} from './reminders'

const settings = defineModel<ReminderSettings>({required:true})
const selected = computed(() => settings.value.mode==='speaker' ? settings.value.speaker : settings.value.mode)
const bound = computed(() => speakers.value.filter(s=>s.target.sensors.length))
const missingSpeaker = computed(() =>
  settings.value.mode==='speaker' && !speakers.value.some(s=>s.target.notify===selected.value)
)

const statusHint = computed(() => {
  if (settings.value.mode === 'phone') return '仅推送手机通知，不触发音箱播报'
  if (settings.value.mode === 'speaker') return '手机与所选音箱同时提醒，免打扰或播放中自动跳过音箱'
  if (bound.value.length) return `手机必推，有人房间联动 ${bound.value.map(s=>s.label).join('、')}`
  return '手机必推；暂无与人在传感器同房间的音箱，当前仅手机提醒'
})

function choose(value:string) {
  settings.value = {
    ...settings.value,
    mode: value==='smart' || value==='phone' ? value : 'speaker',
    speaker: value.startsWith('notify.') ? value : ''
  }
}

function setTime(key:'start'|'end', value:string) {
  if (value) settings.value = {...settings.value, [key]:value}
}
</script>

<template>
  <div class="reminder-options">
    <div class="rem-grid" role="radiogroup" aria-label="提醒方式">
      <button
        type="button"
        role="radio"
        class="rem-opt"
        :class="{on: selected==='smart'}"
        :aria-checked="selected==='smart'"
        @click="choose('smart')"
      >
        <Sparkles :size="14" :stroke-width="2" class="rem-ico"/>
        <span class="rem-label">智能提醒</span>
        <Check v-if="selected==='smart'" :size="14" :stroke-width="2.4" class="rem-check"/>
      </button>

      <button
        type="button"
        role="radio"
        class="rem-opt"
        :class="{on: selected==='phone'}"
        :aria-checked="selected==='phone'"
        @click="choose('phone')"
      >
        <Smartphone :size="14" :stroke-width="2" class="rem-ico"/>
        <span class="rem-label">仅手机</span>
        <Check v-if="selected==='phone'" :size="14" :stroke-width="2.4" class="rem-check"/>
      </button>

      <button
        v-for="s in speakers"
        :key="s.target.notify"
        type="button"
        role="radio"
        class="rem-opt full"
        :class="{on: selected===s.target.notify}"
        :aria-checked="selected===s.target.notify"
        @click="choose(s.target.notify)"
      >
        <Speaker :size="14" :stroke-width="2" class="rem-ico"/>
        <span class="rem-label">手机 + {{s.label}}</span>
        <Check v-if="selected===s.target.notify" :size="14" :stroke-width="2.4" class="rem-check"/>
      </button>

      <span v-if="missingSpeaker" class="rem-opt missing full">
        <Speaker :size="14" :stroke-width="2" class="rem-ico"/>
        <span class="rem-label">原音箱不可用，请重选</span>
      </span>
    </div>

    <div v-if="settings.mode!=='phone'" class="rem-quiet-card">
      <span class="rem-quiet-head">
        <Moon :size="14" :stroke-width="2" class="rem-ico"/>
        <b>音箱免打扰</b>
      </span>
      <div class="rem-time-range">
        <input
          type="time"
          class="rem-time-input"
          aria-label="免打扰开始"
          :value="settings.start"
          @change="setTime('start', ($event.target as HTMLInputElement).value)"
        >
        <span class="rem-time-sep" aria-hidden="true">–</span>
        <input
          type="time"
          class="rem-time-input"
          aria-label="免打扰结束"
          :value="settings.end"
          @change="setTime('end', ($event.target as HTMLInputElement).value)"
        >
      </div>
    </div>

    <p class="rem-hint">{{statusHint}}</p>
  </div>
</template>

<style scoped>
.reminder-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.rem-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.rem-opt {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 40px;
  padding: 0 12px;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  color: var(--ink-primary);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.rem-opt.full {
  grid-column: 1 / -1;
}

.rem-opt.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.rem-opt.missing {
  opacity: 0.65;
  color: var(--warn-text);
}

.rem-ico {
  flex: none;
  opacity: 0.8;
}

.rem-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rem-check {
  flex: none;
}

.rem-quiet-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 42px;
  padding: 6px 8px 6px 12px;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.rem-quiet-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-primary);
  font-size: 13px;
  white-space: nowrap;
}

.rem-quiet-head b {
  font-weight: 500;
}

.rem-time-range {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 9px;
  background: var(--surface-soft);
}

.rem-time-input {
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

.rem-time-input::-webkit-calendar-picker-indicator {
  display: none;
  -webkit-appearance: none;
}

.rem-time-sep {
  color: var(--ink-muted);
  font-size: 12px;
}

.rem-hint {
  margin: 1px 2px 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-muted);
}
</style>
