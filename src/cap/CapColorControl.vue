<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {Palette, Sparkles} from 'lucide-vue-next'
import SmartPicker from '../SmartPicker.vue'
import type {LightItem} from '../home'

const props = defineProps<{
  light: LightItem['light']
  disabled?: boolean
}>()

const emit = defineEmits<{
  color: [hs: [number, number]]
  effect: [name: string]
}>()

interface ColorPreset {
  name: string
  hs: [number, number]
  swatch: string
}

const PRESETS: readonly ColorPreset[] = [
  {name: '暖琥珀', hs: [34, 78], swatch: '#f3b24a'},
  {name: '夕阳橙', hs: [18, 86], swatch: '#ef7b45'},
  {name: '绯红', hs: [350, 76], swatch: '#e25c73'},
  {name: '柔粉', hs: [328, 52], swatch: '#e592bd'},
  {name: '熏衣紫', hs: [268, 62], swatch: '#997be8'},
  {name: '雾海蓝', hs: [212, 74], swatch: '#5aa0eb'},
  {name: '青岚', hs: [174, 68], swatch: '#41b8a6'},
  {name: '森绿', hs: [136, 62], swatch: '#64c27b'}
]

const previewHue = ref<number>()
watch(() => props.light.hs?.[0], () => { previewHue.value = undefined })

const currentHue = computed(() => previewHue.value ?? props.light.hs?.[0] ?? 34)
const currentSat = computed(() => {
  const s = props.light.hs?.[1]
  return s !== undefined && s >= 20 ? s : 78
})
const hueRatio = computed(() => Math.max(0, Math.min(1, currentHue.value / 360)))
const previewColorCss = computed(() => `hsl(${currentHue.value} ${Math.max(45, currentSat.value)}% 56%)`)

function isPresetActive(p: ColorPreset) {
  if (previewHue.value !== undefined) return false
  const hs = props.light.hs
  if (!hs || hs[1] < 20) return false
  const dh = Math.min(Math.abs(hs[0] - p.hs[0]), 360 - Math.abs(hs[0] - p.hs[0]))
  return dh <= 12
}

function pickPreset(p: ColorPreset) {
  if (props.disabled) return
  previewHue.value = undefined
  emit('color', p.hs)
}

function onHueInput(e: Event) {
  previewHue.value = (e.target as HTMLInputElement).valueAsNumber
}

function onHueChange(e: Event) {
  const hue = Math.round((e.target as HTMLInputElement).valueAsNumber)
  previewHue.value = undefined
  emit('color', [hue, currentSat.value])
}

const effectOptions = computed(() =>
  props.light.effects.map(name => ({value: name, label: name}))
)
</script>

<template>
  <div v-if="light.color || light.effects.length" class="cap-color-wrap">
    <!-- Color Swatches + Hue Slider -->
    <div v-if="light.color" class="cap-color-block">
      <div class="cap-color-head">
        <span class="cap-color-label"><Palette :size="15"/>彩光</span>
        <span class="cap-color-dot" :style="{background: previewColorCss}" aria-hidden="true"/>
      </div>

      <div class="cap-swatches" role="group" aria-label="快捷彩光">
        <button
          v-for="p in PRESETS"
          :key="p.name"
          type="button"
          class="cap-swatch"
          :class="{on: isPresetActive(p)}"
          :style="{'--sw': p.swatch}"
          :title="p.name"
          :aria-label="p.name"
          :aria-pressed="isPresetActive(p)"
          :disabled="disabled"
          @click="pickPreset(p)"
        />
      </div>

      <div class="cap-hue-slider">
        <div class="cap-hue-track" :style="{'--ratio': String(hueRatio)}">
          <div class="cap-hue-thumb" :style="{borderColor: previewColorCss}"/>
        </div>
        <input
          class="cap-hue-native"
          type="range"
          min="0"
          max="359"
          step="1"
          :value="currentHue"
          :disabled="disabled"
          aria-label="彩光色相"
          @input="onHueInput"
          @change="onHueChange"
          @pointercancel="previewHue = undefined"
          @blur="previewHue = undefined"
        />
      </div>
    </div>

    <!-- Light Effects -->
    <div v-if="light.effects.length" class="cap-effect-block">
      <div class="cap-color-head">
        <span class="cap-color-label"><Sparkles :size="15"/>灯效</span>
        <b v-if="light.effect" class="cap-effect-cur">{{light.effect}}</b>
      </div>

      <div v-if="light.effects.length <= 6" class="cap-effect-grid" role="group" aria-label="灯效模式">
        <button
          v-for="name in light.effects"
          :key="name"
          type="button"
          class="cap-effect-pill"
          :class="{on: light.effect === name}"
          :aria-pressed="light.effect === name"
          :disabled="disabled"
          @click="emit('effect', name)"
        >{{name}}</button>
      </div>

      <SmartPicker
        v-else
        :model-value="light.effect ?? ''"
        :options="effectOptions"
        title="灯效模式"
        placeholder="选择灯效"
        :disabled="disabled"
        @change="val => emit('effect', val)"
      />
    </div>
  </div>
</template>

<style scoped>
.cap-color-wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cap-color-block,
.cap-effect-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cap-color-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cap-color-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.cap-color-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  box-shadow: 0 0 0 2px #ffffff, 0 1px 4px rgba(0, 0, 0, 0.14);
}

.cap-swatches {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 8px;
}

.cap-swatch {
  aspect-ratio: 1;
  width: 100%;
  max-width: 34px;
  justify-self: center;
  padding: 0;
  border-radius: 50%;
  background: var(--sw);
  box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.45), 0 1px 3px rgba(0, 0, 0, 0.08);
  transition: transform 140ms ease, box-shadow 140ms ease;
}

.cap-swatch.on {
  box-shadow: 0 0 0 2px #ffffff, 0 0 0 4px var(--teal-600);
  transform: scale(1.06);
}

.cap-swatch:active:not(:disabled) {
  transform: scale(0.92);
}

.cap-hue-slider {
  position: relative;
  height: 34px;
  touch-action: none;
}

.cap-hue-track {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: linear-gradient(90deg,
    #f26b6b 0%,
    #f4a754 17%,
    #eedd60 33%,
    #66c97f 50%,
    #4ec4d4 67%,
    #6c8ef2 83%,
    #e46ec2 95%,
    #f26b6b 100%
  );
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.06);
}

.cap-hue-thumb {
  position: absolute;
  top: 50%;
  left: calc(17px + var(--ratio, 0.1) * (100% - 34px));
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #ffffff;
  border: 2.5px solid #f3b24a;
  transform: translate(-50%, -50%);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
  pointer-events: none;
}

.cap-hue-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.cap-effect-cur {
  font-size: 12px;
  font-weight: 600;
  color: var(--teal-700);
}

.cap-effect-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.cap-effect-pill {
  padding: 7px 12px;
  border-radius: 12px;
  background: #f3f6f7;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  transition: background-color 140ms ease, color 140ms ease;
}

.cap-effect-pill.on {
  background: var(--teal-700);
  color: #ffffff;
  font-weight: 600;
}
</style>
