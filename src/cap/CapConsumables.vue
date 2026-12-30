<script setup lang="ts">
import {computed} from 'vue'
import {ChevronDown} from 'lucide-vue-next'
import {alertThresholds} from '../alertThresholds'
import {extractConsumables, type CapDeviceCard} from '../capabilities'

const props = withDefaults(defineProps<{
  card: CapDeviceCard
  online?: boolean
  title?: string
}>(), {
  online: true,
  title: '耗材寿命'
})

const items = computed(() =>
  props.online ? extractConsumables(props.card, alertThresholds.value.supply) : []
)
const lowest = computed(() => items.value[0] ?? null)
const lowCount = computed(() => items.value.filter(i => i.low).length)
</script>

<template>
  <details v-if="items.length" class="cap-cons-card" :class="{warn: lowCount > 0}">
    <summary class="cap-cons-summary">
      <span class="cap-cons-title">{{title}}</span>
      <span class="cap-cons-right">
        <span v-if="lowest" class="cap-cons-val" :class="{low: lowCount > 0}">
          <template v-if="lowCount > 1">{{lowCount}} 项待更换 · {{lowest.label}} {{lowest.pct}}%</template>
          <template v-else-if="lowest.low">{{lowest.label}} 仅余 {{lowest.pct}}%</template>
          <template v-else>最低 {{lowest.label}} {{lowest.pct}}%</template>
        </span>
        <ChevronDown :size="15" class="cap-cons-chevron"/>
      </span>
    </summary>
    <div class="cap-cons-grid" :class="{single: items.length === 1}">
      <div v-for="item in items" :key="item.id" class="cap-cons-item" :class="{low: item.low}">
        <div class="cap-cons-head">
          <span>{{item.label}}</span>
          <b>{{item.pct}}%</b>
        </div>
        <div class="cap-cons-bar"><i :style="{width: item.pct + '%'}"/></div>
      </div>
    </div>
  </details>
</template>

<style scoped>
.cap-cons-card {
  flex: none;
  border-radius: 16px;
  background: #f6f8f9;
  padding: 0 13px;
}

.cap-cons-card.warn {
  background: #fef8ec;
}

.cap-cons-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 44px;
  cursor: pointer;
  list-style: none;
}

.cap-cons-summary::-webkit-details-marker {
  display: none;
}

.cap-cons-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.cap-cons-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-muted);
}

.cap-cons-val {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.cap-cons-val.low {
  color: #b86c08;
}

.cap-cons-chevron {
  transition: transform 180ms ease;
  flex: none;
}

.cap-cons-card[open] .cap-cons-chevron {
  transform: rotate(180deg);
}

.cap-cons-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 2px 0 13px;
}

.cap-cons-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.cap-cons-item {
  padding: 9px 10px;
  border-radius: 13px;
  background: #ffffff;
}

.cap-cons-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  font-size: 12.5px;
}

.cap-cons-head span {
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cap-cons-head b {
  font-weight: 700;
  color: var(--ink-primary);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.cap-cons-item.low .cap-cons-head b {
  color: #c27803;
}

.cap-cons-bar {
  height: 5px;
  border-radius: 999px;
  background: #e9eef0;
  margin-top: 7px;
  overflow: hidden;
}

.cap-cons-bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--teal-700), var(--teal-500));
}

.cap-cons-item.low .cap-cons-bar i {
  background: linear-gradient(90deg, #e59d28, #f0b84b);
}
</style>
