<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {RefreshCw} from 'lucide-vue-next'

export interface TimelineEntry {
  id: string
  time: number
  title: string
  tone?: 'active' | 'ok' | 'warn' | 'alert' | 'muted'
}

const props = withDefaults(defineProps<{
  title: string
  entries: readonly TimelineEntry[]
  loading?: boolean
  online?: boolean
  emptyText?: string
  loadingText?: string
  defaultVisible?: number
  rangeToggleLabel?: string
  resetKey?: string
}>(), {
  loading: false,
  online: true,
  emptyText: '暂无记录',
  loadingText: '正在读取记录…',
  defaultVisible: 4,
  rangeToggleLabel: '',
  resetKey: ''
})

const emit = defineEmits<{
  refresh: []
  toggleRange: []
}>()

const showAll = ref(false)
watch(() => [props.resetKey, props.title], () => { showAll.value = false })

const visible = computed(() =>
  showAll.value ? props.entries : props.entries.slice(0, props.defaultVisible)
)

const hmsFmt = new Intl.DateTimeFormat('zh-CN', {hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false})
const mdHmFmt = new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})

function formatLogTime(ts: number) {
  const now = new Date()
  const d = new Date(ts)
  const sameDay = now.getFullYear() === d.getFullYear() && now.getMonth() === d.getMonth() && now.getDate() === d.getDate()
  if (sameDay) return hmsFmt.format(d)
  const yest = new Date(now)
  yest.setDate(now.getDate() - 1)
  const isYesterday = yest.getFullYear() === d.getFullYear() && yest.getMonth() === d.getMonth() && yest.getDate() === d.getDate()
  return isYesterday ? `昨天 ${hmsFmt.format(d)}` : mdHmFmt.format(d)
}
</script>

<template>
  <section class="cap-card tl-card">
    <div class="card-head">
      <h4>{{title}}</h4>
      <div class="head-right">
        <button
          v-if="rangeToggleLabel"
          type="button"
          class="text-btn"
          @click="emit('toggleRange')"
        >{{rangeToggleLabel}}</button>
        <button
          v-if="entries.length > defaultVisible"
          type="button"
          class="text-btn"
          @click="showAll = !showAll"
        >{{showAll ? '收起' : `全部 (${entries.length})`}}</button>
        <button
          type="button"
          class="icon-btn"
          :disabled="!online || loading"
          :aria-label="`刷新${title}`"
          @click="emit('refresh')"
        >
          <RefreshCw :size="14" :class="{spinning: loading}"/>
        </button>
      </div>
    </div>

    <p v-if="loading && !entries.length" class="log-empty">{{loadingText}}</p>
    <p v-else-if="!entries.length" class="log-empty">{{emptyText}}</p>

    <ol v-else class="timeline">
      <li v-for="(item, idx) in visible" :key="item.id" class="tl-row">
        <time class="tl-time">{{formatLogTime(item.time)}}</time>
        <span class="tl-axis" :class="{last: idx === visible.length - 1}" aria-hidden="true">
          <i class="tl-dot" :class="item.tone || 'muted'"></i>
        </span>
        <span class="tl-title" :class="item.tone || 'muted'">{{item.title}}</span>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.tl-card {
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
  margin-bottom: 11px;
}

.card-head h4 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.head-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.text-btn {
  font-size: 12px;
  font-weight: 600;
  color: var(--teal-700);
  padding: 2px 4px;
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
  animation: cap-spin 0.9s linear infinite;
}

.log-empty {
  margin: 4px 0 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
  text-align: center;
  padding: 8px 0;
}

.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
}

.tl-row {
  display: grid;
  grid-template-columns: auto 18px minmax(0, 1fr);
  align-items: stretch;
  gap: 0 10px;
}

.tl-time {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
  padding: 2px 0 13px;
  white-space: nowrap;
}

.tl-row:last-child .tl-time,
.tl-row:last-child .tl-title {
  padding-bottom: 2px;
}

.tl-axis {
  position: relative;
  display: flex;
  justify-content: center;
  padding-top: 7px;
}

.tl-axis:not(.last)::after {
  content: '';
  position: absolute;
  top: 14px;
  bottom: -6px;
  left: 50%;
  width: 1.5px;
  transform: translateX(-50%);
  background: #dce3e6;
}

.tl-dot {
  position: relative;
  z-index: 1;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #c5cfd4;
}

.tl-dot.active,
.tl-dot.ok {
  background: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(31, 133, 120, 0.16);
}

.tl-dot.warn {
  background: #df9422;
  box-shadow: 0 0 0 3px rgba(223, 148, 34, 0.18);
}

.tl-dot.alert {
  background: #d94134;
  box-shadow: 0 0 0 3px rgba(217, 65, 52, 0.18);
}

.tl-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
  padding: 2px 0 13px;
  overflow-wrap: anywhere;
}

.tl-title.active {
  color: var(--teal-800);
  font-weight: 600;
}

.tl-title.warn {
  color: #b56a12;
  font-weight: 600;
}

.tl-title.alert {
  color: #c9382b;
  font-weight: 600;
}

@keyframes cap-spin {
  to { transform: rotate(360deg); }
}
</style>
