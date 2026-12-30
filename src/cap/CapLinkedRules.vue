<script setup lang="ts">
import {RefreshCw, Zap} from 'lucide-vue-next'

export interface LinkedRuleItem {
  id: string
  name: string
  enabled: boolean
}

export interface LinkedRuleGroup {
  id: string
  badge: string
  timeText?: string
  lit?: boolean
  isDevice?: boolean
  automations: readonly LinkedRuleItem[]
}

withDefaults(defineProps<{
  title?: string
  groups: readonly LinkedRuleGroup[]
  totalCount: number
  loading?: boolean
  online?: boolean
}>(), {
  title: '按键联动',
  loading: false,
  online: true
})

const emit = defineEmits<{refresh: []}>()
</script>

<template>
  <section v-if="groups.length" class="cap-card auto-card">
    <div class="card-head">
      <h4>{{title}}</h4>
      <div class="head-right">
        <span class="auto-count">{{totalCount}} 条</span>
        <button
          type="button"
          class="icon-btn"
          :disabled="!online || loading"
          aria-label="刷新关联自动化"
          @click="emit('refresh')"
        >
          <RefreshCw :size="14" :class="{spinning: loading}"/>
        </button>
      </div>
    </div>

    <div class="gesture-list">
      <div v-for="g in groups" :key="g.id" class="gesture-item">
        <div class="g-left">
          <span
            class="g-badge"
            :class="{
              dev: g.isDevice,
              lit: !g.isDevice && g.lit,
              bound: !g.isDevice && !g.lit && g.automations.some(a => a.enabled)
            }"
          >{{g.badge}}</span>
          <small v-if="g.timeText" class="g-time">{{g.timeText}}</small>
        </div>

        <div class="g-right">
          <span
            v-for="a in g.automations"
            :key="a.id"
            class="auto-chip"
            :class="{off: !a.enabled}"
          >
            <Zap :size="12" aria-hidden="true"/>
            <span class="auto-name">{{a.name}}</span>
            <em v-if="!a.enabled">停用</em>
          </span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.auto-card {
  flex: none;
  padding: 13px 15px 12px;
  border-radius: 18px;
  background: #f5f7f8;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.card-head h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.head-right {
  display: flex;
  align-items: center;
  gap: 7px;
}

.auto-count {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--teal-700);
  background: #e1f4f0;
  padding: 2px 8px;
  border-radius: 999px;
}

.icon-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-secondary);
}

.icon-btn:disabled {
  opacity: 0.45;
}

.spinning {
  animation: cap-rule-spin 0.9s linear infinite;
}

.gesture-list {
  display: flex;
  flex-direction: column;
}

.gesture-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.gesture-item:first-child {
  border-top: 0;
  padding-top: 6px;
}

.g-left {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  flex: none;
}

.g-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 52px;
  padding: 4px 11px;
  border-radius: 999px;
  background: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 28, 36, 0.04);
}

.g-badge.bound {
  background: #e6f5f2;
  color: var(--teal-800);
}

.g-badge.lit {
  background: var(--teal-600);
  color: #ffffff;
}

.g-badge.dev {
  background: #edf1f4;
  color: var(--ink-secondary);
  font-size: 12px;
}

.g-time {
  padding-left: 3px;
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.g-right {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.auto-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 5px 10px;
  border-radius: 10px;
  background: #ffffff;
  color: var(--ink-primary);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
  box-shadow: 0 1px 2px rgba(15, 28, 36, 0.05);
}

.auto-chip svg {
  color: var(--teal-600);
  flex: none;
}

.auto-chip .auto-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.auto-chip.off {
  background: #eef1f3;
  color: var(--ink-muted);
  font-weight: 500;
  box-shadow: none;
}

.auto-chip.off svg {
  color: var(--ink-muted);
}

.auto-chip em {
  font-style: normal;
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 6px;
  background: rgba(18, 42, 46, 0.07);
}

@keyframes cap-rule-spin {
  to { transform: rotate(360deg); }
}
</style>
