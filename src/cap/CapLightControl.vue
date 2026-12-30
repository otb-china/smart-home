<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {Power, Sun, Thermometer} from 'lucide-vue-next'
import CapColorControl from './CapColorControl.vue'
import {adjustLight, setLightColor, setLightEffect, type LightItem} from '../home'

const props = defineProps<{
  item: LightItem
  disabled?: boolean
}>()

const emit = defineEmits<{
  power: []
}>()

const previewBright = ref<number>()
const previewKelvin = ref<number>()
function clearPreview() {
  previewBright.value = undefined
  previewKelvin.value = undefined
}
watch([() => props.item.id, () => props.item.value], clearPreview)

const isOn = computed(() => props.item.value === 'on')
const controlsDisabled = computed(() => !!props.disabled || !isOn.value)
const hasAdjustments = computed(() =>
  props.item.light.dimmable ||
  !!props.item.light.temperature ||
  props.item.light.color ||
  props.item.light.effects.length > 0
)

const brightPercent = computed(() => previewBright.value ?? props.item.light.percent ?? 100)
const brightRatio = computed(() => Math.max(0, Math.min(1, (brightPercent.value - 1) / 99)))
const tempRatio = computed(() => {
  const temp = props.item.light.temperature
  if (!temp || temp.max <= temp.min) return 0.5
  const current = previewKelvin.value ?? temp.value ?? Math.round((temp.min + temp.max) / 2)
  return Math.max(0, Math.min(1, (current - temp.min) / (temp.max - temp.min)))
})

function onPreview(event: Event, field: 'brightness' | 'color_temp_kelvin') {
  const value = (event.target as HTMLInputElement).valueAsNumber
  if (field === 'brightness') previewBright.value = value
  else previewKelvin.value = value
}

function onCommit(event: Event, field: 'brightness' | 'color_temp_kelvin') {
  if (field === 'brightness') previewBright.value = undefined
  else previewKelvin.value = undefined
  void adjustLight(props.item.id, field, (event.target as HTMLInputElement).valueAsNumber)
}
</script>

<template>
  <div class="cap-light-panel">
    <button
      type="button"
      class="cap-light-power"
      :class="{on: isOn}"
      :disabled="disabled"
      @click="emit('power')"
    >
      <Power :size="18" :stroke-width="2.1"/>
      <span>{{isOn ? '灯光已开启 · 点击关闭' : '灯光已关闭 · 点击开启'}}</span>
    </button>

    <fieldset v-if="hasAdjustments" class="cap-light-sliders" :disabled="controlsDisabled">
      <div v-if="item.light.dimmable" class="cap-light-group">
        <div class="cap-light-head">
          <span class="cap-light-label"><Sun :size="15"/>亮度</span>
          <b class="cap-light-val">{{previewBright ?? item.light.percent ?? '—'}}%</b>
        </div>
        <div class="cap-light-slider" data-no-sheet-dismiss>
          <div class="cap-light-track" :style="{'--ratio': String(brightRatio)}">
            <div class="cap-light-fill"></div>
            <div class="cap-light-thumb"></div>
          </div>
          <input
            class="cap-light-native"
            type="range"
            min="1"
            max="100"
            :value="brightPercent"
            aria-label="亮度"
            @input="onPreview($event, 'brightness')"
            @change="onCommit($event, 'brightness')"
            @pointercancel="clearPreview"
            @blur="clearPreview"
          />
        </div>
      </div>

      <div v-if="item.light.temperature" class="cap-light-group">
        <div class="cap-light-head">
          <span class="cap-light-label"><Thermometer :size="15"/>色温</span>
          <b class="cap-light-val">{{previewKelvin ?? item.light.temperature.value ?? '—'}} K</b>
        </div>
        <div class="cap-light-slider" data-no-sheet-dismiss>
          <div class="cap-light-track temp-track" :style="{'--ratio': String(tempRatio)}">
            <div class="cap-light-thumb"></div>
          </div>
          <input
            class="cap-light-native"
            type="range"
            :min="item.light.temperature.min"
            :max="item.light.temperature.max"
            :value="previewKelvin ?? item.light.temperature.value"
            aria-label="色温"
            @input="onPreview($event, 'color_temp_kelvin')"
            @change="onCommit($event, 'color_temp_kelvin')"
            @pointercancel="clearPreview"
            @blur="clearPreview"
          />
        </div>
        <span class="cap-temp-scale"><span>暖光</span><span>自然</span><span>冷白</span></span>
      </div>

      <div v-if="item.light.color || item.light.effects.length" class="cap-light-group" data-no-sheet-dismiss>
        <CapColorControl
          :light="item.light"
          :disabled="controlsDisabled"
          @color="hs => setLightColor(item.id, hs)"
          @effect="name => setLightEffect(item.id, name)"
        />
      </div>
    </fieldset>
  </div>
</template>

<style scoped>
.cap-light-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cap-light-power {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 13px 16px;
  border-radius: 16px;
  background: #eef3f3;
  color: var(--ink-primary);
  font-size: 15px;
  font-weight: 600;
}

.cap-light-power.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.cap-light-sliders {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 0;
  margin: 0;
  border: 0;
}

.cap-light-sliders:disabled {
  opacity: 0.45;
}

.cap-light-group {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 13px 15px;
  border-radius: 18px;
  background: #f3f6f6;
}

.cap-light-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.cap-light-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.cap-light-val {
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--ink-primary);
}

.cap-light-slider {
  position: relative;
  height: 36px;
  display: flex;
  align-items: center;
}

.cap-light-track {
  position: relative;
  width: 100%;
  height: 28px;
  border-radius: 999px;
  background: #e6e7ea;
  overflow: hidden;
  pointer-events: none;
}

.cap-light-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(28px + (100% - 28px) * var(--ratio));
  border-radius: 999px;
  background: linear-gradient(90deg, #ffbd2e, #ffca4d);
}

.temp-track {
  background: linear-gradient(90deg, #ffb157 0%, #ffe8bf 40%, #fffdf8 68%, #cbe4ff 100%);
}

.cap-light-thumb {
  position: absolute;
  top: 3px;
  left: calc(3px + (100% - 28px) * var(--ratio));
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.16);
}

.cap-light-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.cap-temp-scale {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--ink-muted);
}
</style>
