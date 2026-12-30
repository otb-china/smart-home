<script setup lang="ts">
import {computed, ref} from 'vue'
import {Minus, Plus} from 'lucide-vue-next'

const props = withDefaults(defineProps<{
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  presets?: readonly number[]
  formatValue?: (v: number) => string
  bare?: boolean
  disabled?: boolean
}>(), {
  step: 1,
  unit: '',
  bare: false,
  disabled: false
})

const emit = defineEmits<{commit: [value: number]}>()

const preview = ref<number | null>(null)

const displayVal = computed(() => preview.value ?? props.value)

const ratio = computed(() => {
  if (props.max <= props.min) return 0
  return Math.max(0, Math.min(1, (displayVal.value - props.min) / (props.max - props.min)))
})

const formatted = computed(() =>
  props.formatValue ? props.formatValue(displayVal.value) : `${displayVal.value}${props.unit}`
)

function clamp(v: number) {
  const snapped = Math.round((v - props.min) / props.step) * props.step + props.min
  return Math.max(props.min, Math.min(props.max, Number(snapped.toFixed(4))))
}

function onInput(event: Event) {
  const n = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(n)) preview.value = n
}

function onChange(event: Event) {
  const n = Number((event.target as HTMLInputElement).value)
  preview.value = null
  if (Number.isFinite(n)) emit('commit', clamp(n))
}

function clearPreview() {
  preview.value = null
}

function stepBy(delta: number) {
  if (props.disabled) return
  const next = clamp(props.value + delta * props.step)
  if (next !== props.value) emit('commit', next)
}
</script>

<template>
  <section class="cap-range" :class="{'cap-card': !bare, bare}">
    <div class="cap-range-head">
      <b>{{label}}</b>
      <span class="cap-range-val">{{formatted}}</span>
    </div>

    <div class="cap-range-row">
      <button
        type="button"
        class="cap-step-btn"
        :aria-label="`减小${label}`"
        :disabled="disabled || displayVal <= min"
        @click="stepBy(-1)"
      >
        <Minus :size="15" :stroke-width="2.2"/>
      </button>

      <div class="cap-slider" data-no-sheet-dismiss>
        <div class="cap-slider-track" :style="{'--ratio': String(ratio)}">
          <div class="cap-slider-fill"></div>
          <div class="cap-slider-thumb"></div>
        </div>
        <input
          class="cap-slider-native"
          type="range"
          :min="min"
          :max="max"
          :step="step"
          :value="displayVal"
          :disabled="disabled"
          :aria-label="label"
          @input="onInput"
          @change="onChange"
          @pointercancel="clearPreview"
          @blur="clearPreview"
        />
      </div>

      <button
        type="button"
        class="cap-step-btn"
        :aria-label="`增大${label}`"
        :disabled="disabled || displayVal >= max"
        @click="stepBy(1)"
      >
        <Plus :size="15" :stroke-width="2.2"/>
      </button>
    </div>

    <div v-if="presets?.length" class="cap-range-presets">
      <button
        v-for="p in presets"
        :key="p"
        type="button"
        class="cap-preset-chip"
        :class="{on: Math.abs(displayVal - p) < 1e-6}"
        :disabled="disabled"
        @click="emit('commit', clamp(p))"
      >{{formatValue ? formatValue(p) : `${p}${unit}`}}</button>
    </div>
  </section>
</template>

<style scoped>
.cap-range.cap-card {
  flex: none;
  border-radius: 18px;
  background: #f6f8f8;
  padding: 12px 14px 13px;
}

.cap-range {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cap-range-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.cap-range-head b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.cap-range-val {
  font-size: 13px;
  font-weight: 600;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
}

.cap-range-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.cap-step-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.08);
  flex: none;
}

.cap-step-btn:disabled {
  opacity: 0.36;
}

.cap-slider {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 32px;
  display: flex;
  align-items: center;
}

.cap-slider-track {
  position: relative;
  width: 100%;
  height: 12px;
  border-radius: 999px;
  background: rgba(18, 42, 46, 0.09);
  overflow: visible;
}

.cap-slider-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(var(--ratio, 0) * 100%);
  border-radius: 999px;
  background: var(--teal-700);
}

.cap-slider-thumb {
  position: absolute;
  top: 50%;
  left: calc(var(--ratio, 0) * 100%);
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(18, 42, 46, 0.22), inset 0 0 0 2px var(--teal-700);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.cap-slider-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.cap-range-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cap-preset-chip {
  height: 28px;
  padding: 0 11px;
  border-radius: 9px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 1px 2px rgba(18, 42, 46, 0.06);
}

.cap-preset-chip.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(20, 102, 94, 0.22);
}
</style>
