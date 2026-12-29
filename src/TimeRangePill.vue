<script setup lang="ts">
import {computed, ref} from 'vue'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'

const props = withDefaults(defineProps<{
  start: string
  end: string
  title?: string
  allowDisable?: boolean
  hideTrigger?: boolean
  fallbackStart?: string
  fallbackEnd?: string
  disabled?: boolean
}>(), {
  title: '免打扰时段',
  allowDisable: true,
  hideTrigger: false,
  fallbackStart: '22:00',
  fallbackEnd: '07:00',
  disabled: false
})

const emit = defineEmits<{
  update: [start: string, end: string]
}>()

const HOURS = Array.from({length: 24}, (_, i) => `${String(i).padStart(2, '0')}:00`)
const PRESETS = [
  {label: '22:00–07:00', start: '22:00', end: '07:00'},
  {label: '23:00–07:00', start: '23:00', end: '07:00'},
  {label: '23:00–08:00', start: '23:00', end: '08:00'}
] as const

const open = ref(false)
const activeSlot = ref<'start' | 'end'>('start')
const draftStart = ref(props.start)
const draftEnd = ref(props.end)

useBackLayer(open, () => close(true))

const isOff = computed(() => props.allowDisable && props.start === props.end)
const draftOff = computed(() => props.allowDisable && draftStart.value === draftEnd.value)

function openSheet() {
  if (props.disabled) return
  const empty = !props.start || !props.end || props.start === props.end
  draftStart.value = empty ? props.fallbackStart : props.start
  draftEnd.value = empty ? props.fallbackEnd : props.end
  activeSlot.value = 'start'
  open.value = true
}

defineExpose({open: openSheet})

function pickHour(h: string) {
  if (activeSlot.value === 'start') {
    draftStart.value = h
    activeSlot.value = 'end'
  } else {
    draftEnd.value = h
  }
}

function applyPreset(start: string, end: string) {
  draftStart.value = start
  draftEnd.value = end
}

function disableQuiet() {
  draftEnd.value = draftStart.value
  close(true)
}

function close(save = true) {
  if (!open.value) return
  open.value = false
  if (save && (draftStart.value !== props.start || draftEnd.value !== props.end)) {
    emit('update', draftStart.value, draftEnd.value)
  }
}
</script>

<template>
  <button
    v-if="!hideTrigger"
    type="button"
    class="tr-pill"
    :class="{off: isOff}"
    :disabled="disabled"
    :aria-label="title"
    @click="openSheet"
  >
    <template v-if="isOff">已关闭</template>
    <template v-else>{{start}} – {{end}}</template>
  </button>

  <Teleport to="body">
    <div v-if="open" class="tr-mask device-sheet-mask" @click.self="close(true)">
      <section
        v-sheet-dismiss="() => close(true)"
        class="tr-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="tr-head">
            <b>{{title}}</b>
            <div class="tr-head-acts">
              <button
                v-if="allowDisable && !draftOff"
                type="button"
                class="tr-act-ghost"
                @click="disableQuiet"
              >停用免打扰</button>
              <button type="button" class="tr-act-done" @click="close(true)">完成</button>
            </div>
          </div>
        </div>

        <div class="tr-content">
          <div class="tr-presets">
            <button
              v-for="p in PRESETS"
              :key="p.label"
              type="button"
              class="tr-preset"
              :class="{on: draftStart === p.start && draftEnd === p.end}"
              @click="applyPreset(p.start, p.end)"
            >{{p.label}}</button>
          </div>

          <div class="tr-slots">
            <button
              type="button"
              class="tr-slot"
              :class="{active: activeSlot === 'start'}"
              @click="activeSlot = 'start'"
            >
              <small>开始</small>
              <strong>{{draftStart}}</strong>
            </button>
            <span class="tr-slot-sep" aria-hidden="true">至</span>
            <button
              type="button"
              class="tr-slot"
              :class="{active: activeSlot === 'end'}"
              @click="activeSlot = 'end'"
            >
              <small>结束</small>
              <strong>{{draftEnd}}</strong>
            </button>
          </div>

          <div class="tr-grid">
            <button
              v-for="h in HOURS"
              :key="h"
              type="button"
              class="tr-hour"
              :class="{on: (activeSlot === 'start' ? draftStart : draftEnd) === h}"
              @click="pickHour(h)"
            >{{h}}</button>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.tr-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 5px 12px;
  border-radius: 10px;
  background: var(--surface-soft);
  color: var(--ok-text);
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
  transition: opacity 140ms ease;
}

.tr-pill.off {
  color: var(--ink-muted);
  font-weight: 500;
}

.tr-pill:active:not(:disabled) {
  opacity: 0.72;
  transform: none;
}

.tr-pill:disabled {
  opacity: 0.5;
}

.tr-mask {
  position: fixed;
  inset: 0;
  z-index: 48;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: tr-fade 150ms ease;
}

.tr-sheet {
  width: min(100%, 560px);
  max-height: 80dvh;
  display: flex;
  flex-direction: column;
  background: #f3f6f6;
  border-radius: 24px 24px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: tr-rise 200ms var(--ease-out);
}

.tr-sheet .sheet-sticky-top {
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

.tr-sheet .sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(18, 42, 46, 0.14);
  margin: 0 auto;
}

.tr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.tr-head b {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-primary);
}

.tr-head-acts {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tr-act-ghost,
.tr-act-done {
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
}

.tr-act-ghost {
  background: var(--surface);
  color: var(--ink-secondary);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.tr-act-done {
  background: var(--teal-700);
  color: #ffffff;
}

.tr-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 2px;
}

.tr-presets {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.tr-preset {
  height: 32px;
  border-radius: 10px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.tr-preset:active {
  transform: none;
}

.tr-preset.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.tr-slots {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 8px;
}

.tr-slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.tr-slot:active {
  transform: none;
}

.tr-slot.active {
  background: var(--ok-bg);
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.38);
}

.tr-slot small {
  font-size: 11px;
  color: var(--ink-muted);
}

.tr-slot strong {
  font-size: 18px;
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.tr-slot.active strong {
  color: var(--ok-text);
}

.tr-slot-sep {
  font-size: 12px;
  color: var(--ink-muted);
}

.tr-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  padding: 10px;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--card-ring);
}

.tr-hour {
  height: 36px;
  border-radius: 10px;
  background: var(--surface-soft);
  color: var(--ink-primary);
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.tr-hour:active {
  transform: none;
}

.tr-hour.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 700;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.36);
}

@keyframes tr-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes tr-rise {
  from { transform: translateY(20px); opacity: 0.75; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
