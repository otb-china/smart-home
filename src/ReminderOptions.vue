<script setup lang="ts">
import {computed} from 'vue'
import {Check} from 'lucide-vue-next'
import {selectedSpeakers, speakers, type ReminderSettings} from './reminders'
import TimeRangePill from './TimeRangePill.vue'

const props = withDefaults(defineProps<{showQuiet?: boolean}>(), {showQuiet: true})
const settings = defineModel<ReminderSettings>({required: true})

const chosenList = computed(() => selectedSpeakers(settings.value))
const chosenSet = computed(() => new Set(chosenList.value))
const availableSet = computed(() => new Set(speakers.value.map(s => s.target.notify)))
const missingSpeakers = computed(() => chosenList.value.filter(id => !availableSet.value.has(id)))
const hasSpeakerCategory = computed(() => speakers.value.length > 0 || missingSpeakers.value.length > 0)

function chooseMode(mode: 'smart' | 'phone' | 'speaker') {
  if (mode !== 'speaker') {
    const next: ReminderSettings = {
      mode,
      speaker: '',
      start: settings.value.start,
      end: settings.value.end
    }
    settings.value = next
    return
  }
  const existing = chosenList.value.filter(id => availableSet.value.has(id))
  const list = existing.length ? existing : speakers.value.map(s => s.target.notify)
  const next: ReminderSettings = {
    mode: 'speaker',
    speaker: list[0] ?? '',
    start: settings.value.start,
    end: settings.value.end
  }
  if (list.length > 1) next.speakers = list
  settings.value = next
}

function toggleSpeaker(notifyId: string) {
  const cur = chosenList.value
  const nextList = cur.includes(notifyId) ? cur.filter(id => id !== notifyId) : [...cur, notifyId]
  const next: ReminderSettings = {
    mode: 'speaker',
    speaker: nextList[0] ?? '',
    start: settings.value.start,
    end: settings.value.end
  }
  if (nextList.length > 1) next.speakers = nextList
  settings.value = next
}

function setQuietRange(start: string, end: string) {
  settings.value = {...settings.value, start, end}
}
</script>

<template>
  <div class="reminder-options">
    <!-- Category Tier: 智能提醒 / 仅手机 / 固定音箱 -->
    <div
      class="rem-modes"
      :class="{two: !hasSpeakerCategory}"
      role="radiogroup"
      aria-label="提醒方式"
    >
      <button
        type="button"
        role="radio"
        class="rem-mode"
        :class="{on: settings.mode === 'smart'}"
        :aria-checked="settings.mode === 'smart'"
        @click="chooseMode('smart')"
      >
        <b>智能提醒</b>
        <small>有人才播</small>
      </button>

      <button
        type="button"
        role="radio"
        class="rem-mode"
        :class="{on: settings.mode === 'phone'}"
        :aria-checked="settings.mode === 'phone'"
        @click="chooseMode('phone')"
      >
        <b>仅手机</b>
        <small>不播报</small>
      </button>

      <button
        v-if="hasSpeakerCategory"
        type="button"
        role="radio"
        class="rem-mode"
        :class="{on: settings.mode === 'speaker'}"
        :aria-checked="settings.mode === 'speaker'"
        @click="chooseMode('speaker')"
      >
        <b>固定音箱</b>
        <small>{{speakers.length > 1 ? '可多选' : '指定播报'}}</small>
      </button>
    </div>

    <!-- Speaker Multi-Select List (revealed under 固定音箱) -->
    <div
      v-if="hasSpeakerCategory"
      class="rem-sp-collapse"
      :class="{open: settings.mode === 'speaker'}"
      :inert="settings.mode !== 'speaker'"
    >
      <div class="rem-sp-inner">
        <div class="rem-sp-card" role="group" aria-label="选择播报音箱">
          <button
            v-for="s in speakers"
            :key="s.target.notify"
            type="button"
            class="rem-sp-row"
            :aria-pressed="chosenSet.has(s.target.notify)"
            @click="toggleSpeaker(s.target.notify)"
          >
            <span class="rem-sp-name">{{s.label}}</span>
            <span class="rem-sp-check" :class="{on: chosenSet.has(s.target.notify)}" aria-hidden="true">
              <Check v-if="chosenSet.has(s.target.notify)" :size="12.5" :stroke-width="2.8"/>
            </span>
          </button>

          <button
            v-for="id in missingSpeakers"
            :key="id"
            type="button"
            class="rem-sp-row missing"
            :aria-pressed="true"
            @click="toggleSpeaker(id)"
          >
            <span class="rem-sp-name">原音箱已不可用（点击移除）</span>
            <span class="rem-sp-check on" aria-hidden="true">
              <Check :size="12.5" :stroke-width="2.8"/>
            </span>
          </button>
        </div>
      </div>
    </div>

    <div v-if="props.showQuiet && settings.mode !== 'phone'" class="rem-quiet-card">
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

.rem-modes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
  padding: 3px;
  border-radius: 12px;
  background: rgba(18, 42, 46, 0.055);
}

.rem-modes.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.rem-mode {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1.5px;
  min-height: 44px;
  padding: 6px 4px;
  border-radius: 9px;
  background: transparent;
  color: var(--ink-secondary);
  text-align: center;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.rem-mode:active {
  transform: none;
}

.rem-mode b {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.2;
}

.rem-mode small {
  font-size: 10.5px;
  font-weight: 400;
  line-height: 1.2;
  color: var(--ink-muted);
}

.rem-mode.on {
  background: #ffffff;
  color: var(--ok-text);
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.08);
}

.rem-mode.on b {
  font-weight: 600;
}

.rem-mode.on small {
  color: var(--ok-text);
  opacity: 0.78;
}

.rem-sp-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  margin-top: -8px;
  transition: grid-template-rows 200ms var(--ease-out), opacity 160ms ease, margin-top 200ms var(--ease-out);
}

.rem-sp-collapse.open {
  grid-template-rows: 1fr;
  opacity: 1;
  margin-top: 0;
}

.rem-sp-inner {
  min-height: 0;
  overflow: hidden;
}

.rem-sp-card {
  border-radius: 12px;
  background: #ffffff;
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  overflow: hidden;
}

.rem-sp-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 42px;
  padding: 9px 12px;
  text-align: left;
  color: var(--ink-primary);
}

.rem-sp-row:active {
  transform: none;
}

.rem-sp-row + .rem-sp-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 12px;
  right: 12px;
  height: 1px;
  background: var(--border-subtle);
}

.rem-sp-row.missing .rem-sp-name {
  color: var(--warn-text);
}

.rem-sp-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rem-sp-check {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1.5px solid rgba(18, 42, 46, 0.22);
  color: transparent;
  flex: none;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}

.rem-sp-check.on {
  border-color: var(--teal-700);
  background: var(--teal-700);
  color: #ffffff;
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
  color: var(--ink-primary);
  font-size: 13px;
  white-space: nowrap;
}

.rem-quiet-head b {
  font-weight: 500;
}
</style>
