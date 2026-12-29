<script setup lang="ts">
import {computed} from 'vue'
import {Check} from 'lucide-vue-next'
import {speakers,type ReminderSettings} from './reminders'
import TimeRangePill from './TimeRangePill.vue'

const props = withDefaults(defineProps<{showQuiet?: boolean}>(), {showQuiet: true})
const settings = defineModel<ReminderSettings>({required:true})
const selected = computed(() => settings.value.mode==='speaker' ? settings.value.speaker : settings.value.mode)
const missingSpeaker = computed(() =>
  settings.value.mode==='speaker' && !speakers.value.some(s=>s.target.notify===selected.value)
)

function choose(value:string) {
  settings.value = {
    ...settings.value,
    mode: value==='smart' || value==='phone' ? value : 'speaker',
    speaker: value.startsWith('notify.') ? value : ''
  }
}

function setQuietRange(start: string, end: string) {
  settings.value = {...settings.value, start, end}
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
        <span class="rem-copy">
          <span class="rem-label">智能提醒</span>
          <small class="rem-sub">有人房间才播</small>
        </span>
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
        <span class="rem-copy">
          <span class="rem-label">仅手机</span>
          <small class="rem-sub">不触发音箱</small>
        </span>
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
        <span class="rem-copy">
          <span class="rem-label">固定音箱播报</span>
          <small class="rem-sub">{{s.label}}</small>
        </span>
        <Check v-if="selected===s.target.notify" :size="14" :stroke-width="2.4" class="rem-check"/>
      </button>

      <span v-if="missingSpeaker" class="rem-opt missing full">
        <span class="rem-label">原音箱不可用，请重选</span>
      </span>
    </div>

    <div v-if="props.showQuiet && settings.mode!=='phone'" class="rem-quiet-card">
      <span class="rem-quiet-head">
        <b>音箱免打扰</b>
      </span>
      <TimeRangePill
        title="音箱免打扰"
        :start="settings.start"
        :end="settings.end"
        @update="setQuietRange"
      />
    </div>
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
  gap: 8px;
  min-height: 48px;
  padding: 8px 12px;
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

.rem-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1.5px;
}

.rem-label {
  display: block;
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rem-sub {
  display: block;
  font-size: 11px;
  font-weight: 400;
  line-height: 1.2;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rem-opt.on .rem-sub {
  color: var(--ok-text);
  opacity: 0.78;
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
</style>
