<script setup lang="ts">
import {ChevronLeft} from 'lucide-vue-next'
import ReminderOptions from './ReminderOptions.vue'
import ProactiveOptions from './ProactiveOptions.vue'
import type {ReminderSettings} from './reminders'

const settings = defineModel<ReminderSettings>({required: true})
const emit = defineEmits<{back: []}>()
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
        <h3>主动提醒</h3>
      </div>
      <ProactiveOptions/>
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
  padding: 0 4px;
}

.sec-head h3 {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-muted);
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
