<script setup lang="ts">
import {computed} from 'vue'
import {AlertTriangle, Clock, Layers} from 'lucide-vue-next'

export interface JobMetric {
  label: string
  value: string
  highlight?: boolean
}

const props = defineProps<{
  stateText: string
  tone: 'running' | 'paused' | 'done' | 'warn' | 'idle' | 'unknown'
  progress?: number | null
  subtitle?: string
  remainText?: string
  layerText?: string
  alertText?: string
  hintText?: string
  metrics?: readonly JobMetric[]
}>()

const clampedProgress = computed(() => {
  if (props.progress === null || props.progress === undefined || !Number.isFinite(props.progress)) return null
  return Math.max(0, Math.min(100, Math.round(props.progress)))
})
</script>

<template>
  <section class="cap-job-card" :class="tone">
    <div class="job-top">
      <div class="job-title">
        <span class="job-badge" :class="tone">{{stateText}}</span>
        <b v-if="clampedProgress !== null" class="job-pct">{{clampedProgress}}%</b>
      </div>
      <div v-if="remainText || layerText" class="job-sub-pills">
        <span v-if="remainText" class="job-meta-pill"><Clock :size="12"/>{{remainText}}</span>
        <span v-if="layerText" class="job-meta-pill"><Layers :size="12"/>{{layerText}}</span>
      </div>
    </div>

    <p v-if="subtitle" class="job-file">{{subtitle}}</p>

    <div v-if="clampedProgress !== null" class="cap-job-track" role="progressbar" :aria-valuenow="clampedProgress" aria-valuemin="0" aria-valuemax="100">
      <div class="cap-job-fill" :class="tone" :style="{width: clampedProgress + '%'}"/>
    </div>

    <div v-if="alertText" class="job-alert">
      <AlertTriangle :size="14"/>
      <span>{{alertText}}</span>
    </div>

    <p v-else-if="hintText" class="job-hint">{{hintText}}</p>

    <div v-if="metrics?.length" class="job-metrics" :class="{four: metrics.length === 4}">
      <div v-for="m in metrics" :key="m.label" class="cap-job-chip">
        <span>{{m.label}}</span>
        <b :class="{hl: m.highlight}">{{m.value}}</b>
      </div>
    </div>
  </section>
</template>

<style scoped>
.cap-job-card {
  flex: none;
  border-radius: 20px;
  padding: 16px;
  background: linear-gradient(155deg, #f3f9f8, #ebf4f3);
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.cap-job-card.paused,
.cap-job-card.warn {
  background: linear-gradient(155deg, #fdf6e9, #f9eed9);
}

.cap-job-card.idle,
.cap-job-card.unknown {
  background: #f5f7f8;
}

.job-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.job-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.job-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  background: rgba(25, 94, 90, 0.12);
  color: var(--teal-700);
}

.job-badge.paused,
.job-badge.warn {
  background: rgba(196, 122, 24, 0.14);
  color: #a46414;
}

.job-badge.idle,
.job-badge.unknown {
  background: rgba(15, 29, 32, 0.07);
  color: var(--ink-secondary);
}

.job-pct {
  font-size: 28px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--ink-primary);
}

.job-sub-pills {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.job-meta-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.job-file {
  margin: 0;
  font-size: 13px;
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cap-job-track {
  height: 8px;
  border-radius: 999px;
  background: rgba(25, 94, 90, 0.1);
  overflow: hidden;
}

.cap-job-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--teal-600);
  transition: width 260ms ease;
}

.cap-job-fill.paused,
.cap-job-fill.warn {
  background: #d38b28;
}

.job-alert {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 11px;
  border-radius: 12px;
  background: rgba(201, 122, 24, 0.12);
  color: #9c5b10;
  font-size: 12.5px;
  font-weight: 500;
}

.job-hint {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.job-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
  gap: 8px;
}

.job-metrics.four {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.cap-job-chip {
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.8);
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.cap-job-chip span {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.cap-job-chip b {
  font-size: 15px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--ink-primary);
}

.cap-job-chip b.hl {
  color: var(--teal-700);
}
</style>
