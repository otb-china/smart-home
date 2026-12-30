<script setup lang="ts">
import {computed} from 'vue'
import SmartPicker from '../SmartPicker.vue'
import type {ModeSelectCap} from '../capabilities'

const props = defineProps<{
  item: ModeSelectCap
  disabled?: boolean
}>()

const isDisabled = computed(() => !!(props.disabled || props.item.disabled))
const layout = computed<'seg' | 'grid' | 'picker'>(() => {
  const n = props.item.options.length
  if (n <= 4) return 'seg'
  if (n <= 6) return 'grid'
  return 'picker'
})

const pickerOptions = computed(() =>
  props.item.options.map(o => ({value: o.value, label: o.label}))
)

const currentLabel = computed(() =>
  props.item.options.find(o => o.value === props.item.value)?.label ?? props.item.value
)
</script>

<template>
  <section v-if="item.options.length" class="cap-card cap-mode-card">
    <div class="cap-mode-head">
      <b>{{item.label}}</b>
      <small v-if="layout === 'picker'">{{currentLabel}}</small>
    </div>

    <div
      v-if="layout === 'seg'"
      class="cap-seg-track"
      role="radiogroup"
      :aria-label="item.label"
      :style="{gridTemplateColumns: `repeat(${item.options.length}, minmax(0, 1fr))`}"
    >
      <button
        v-for="opt in item.options"
        :key="opt.value"
        type="button"
        role="radio"
        class="cap-seg-btn"
        :class="{on: item.value === opt.value}"
        :aria-checked="item.value === opt.value"
        :disabled="isDisabled"
        @click="item.choose(opt.value)"
      >{{opt.label}}</button>
    </div>

    <div v-else-if="layout === 'grid'" class="cap-pill-grid" role="radiogroup" :aria-label="item.label">
      <button
        v-for="opt in item.options"
        :key="opt.value"
        type="button"
        role="radio"
        class="cap-pill-btn"
        :class="{on: item.value === opt.value}"
        :aria-checked="item.value === opt.value"
        :disabled="isDisabled"
        @click="item.choose(opt.value)"
      >{{opt.label}}</button>
    </div>

    <SmartPicker
      v-else
      :model-value="item.value"
      :options="pickerOptions"
      :title="item.label"
      :disabled="isDisabled"
      @update:model-value="item.choose($event)"
    />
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
  gap: 9px;
}

.cap-mode-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.cap-mode-head b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.cap-mode-head small {
  font-size: 12px;
  color: var(--ink-muted);
}

.cap-seg-track {
  display: grid;
  gap: 2px;
  padding: 3px;
  border-radius: 12px;
  background: rgba(18, 42, 46, 0.055);
}

.cap-seg-btn {
  height: 31px;
  padding: 0 6px;
  border-radius: 9px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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

.cap-pill-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}

.cap-pill-btn {
  height: 34px;
  padding: 0 8px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  box-shadow: 0 1px 2px rgba(18, 42, 46, 0.05);
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.cap-pill-btn:active {
  transform: none;
}

.cap-pill-btn.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(20, 102, 94, 0.24);
}
</style>
