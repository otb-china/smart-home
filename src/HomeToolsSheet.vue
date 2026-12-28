<script setup lang="ts">
import {computed} from 'vue'
import {ChevronRight, ShieldCheck, SlidersHorizontal, Wifi, X} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import {vSheetDismiss} from './sheetDismiss'
import type {DeviceRow} from './homeTools'
import type {AlertThresholds} from './alertThresholds'

const props = defineProps<{tool: 'issues' | 'offline', rows: DeviceRow[], ready: boolean, thresholds?: AlertThresholds}>()
const emit = defineEmits<{close: [], open: [id: string], thresholds: []}>()

const isOffline = computed(() => props.tool === 'offline')
const title = computed(() => isOffline.value ? '离线设备' : '异常设备')
const thresholdSummary = computed(() => {
  const t = props.thresholds
  return t ? `锂电 ≤ ${t.lithium}% · 干电池 ≤ ${t.dry}% · 耗材 ≤ ${t.supply}%` : '低电量、耗材与故障检查通过'
})
const headerSub = computed(() => {
  if (!props.ready) return '正在等待中枢同步状态…'
  if (!props.rows.length) return isOffline.value ? '全部设备连接正常' : thresholdSummary.value
  return isOffline.value
    ? `${props.rows.length} 台离线 · 状态不可用`
    : `${props.rows.length} 台需关注 · ${thresholdSummary.value}`
})
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <section
      v-sheet-dismiss="() => emit('close')"
      class="sheet-box"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
    >
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="sheet-head">
          <div class="sheet-title-group">
            <b>{{title}}</b>
            <small>{{headerSub}}</small>
          </div>
          <div class="sheet-head-actions">
            <button
              v-if="!isOffline"
              type="button"
              class="threshold-btn"
              @click="emit('thresholds')"
            >
              <SlidersHorizontal :size="13" :stroke-width="2.1"/>
              <span>阈值</span>
            </button>
            <button type="button" class="close-btn" aria-label="关闭" @click="emit('close')">
              <X :size="16" :stroke-width="2.2"/>
            </button>
          </div>
        </div>
      </div>

      <div v-if="!ready" class="empty-box">
        <span class="empty-ico" aria-hidden="true">
          <Wifi v-if="isOffline" :size="20" :stroke-width="2"/>
          <ShieldCheck v-else :size="20" :stroke-width="2"/>
        </span>
        <b>等待同步</b>
        <small>暂时无法检查，请稍候中枢同步完成</small>
      </div>

      <div v-else-if="!rows.length" class="empty-box ok">
        <span class="empty-ico ok" aria-hidden="true">
          <Wifi v-if="isOffline" :size="20" :stroke-width="2"/>
          <ShieldCheck v-else :size="20" :stroke-width="2"/>
        </span>
        <b>{{isOffline ? '所有设备均在线' : '设备状态良好'}}</b>
        <small>{{isOffline ? '当前中枢内全部设备连接正常' : '未检测到低电量、耗材不足或设备故障'}}</small>
      </div>

      <div v-else class="issue-list">
        <button
          v-for="r in rows"
          :key="r.id"
          type="button"
          class="issue-row"
          :class="isOffline ? 'offline' : 'warn'"
          @click="emit('open', r.id)"
        >
          <span class="row-icon" aria-hidden="true">
            <DeviceGlyph :kind="r.glyph" :active="false"/>
          </span>
          <span class="row-copy">
            <b>{{r.name}}</b>
            <small>{{r.room}} · {{r.message}}</small>
          </span>
          <span class="status-pill" :class="isOffline ? 'danger' : 'warn'">{{r.badge}}</span>
          <ChevronRight :size="15" :stroke-width="2.1" class="row-arrow"/>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 22;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: fade-in 160ms ease;
}

.sheet-box {
  width: min(100%, 600px);
  max-height: 82dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  background: var(--surface);
  animation: slide-up 220ms var(--ease-out);
}

.sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -16px 10px;
  padding: 10px 16px 10px;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(18, 42, 46, 0.14);
  margin: 0 auto;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sheet-title-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.sheet-title-group b {
  font-size: 17px;
  font-weight: 700;
  color: var(--ink-primary);
}

.sheet-title-group small {
  font-size: 12.5px;
  color: var(--ink-muted);
}

.sheet-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.threshold-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 12px;
  font-weight: 600;
}

.close-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f2f5f5;
  color: var(--ink-secondary);
  flex: none;
}

.issue-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.issue-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 12px 13px;
  border-radius: 16px;
  background: #f5f7f8;
  text-align: left;
  transition: background-color 150ms ease, transform 140ms var(--ease-out);
}

.issue-row:active {
  transform: scale(0.99);
}

.row-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  padding: 3px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.05);
  flex: none;
}

.row-copy {
  flex: 1;
  min-width: 0;
}

.row-copy b {
  display: block;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-copy small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-pill {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
  font-variant-numeric: tabular-nums;
}

.status-pill.warn {
  background: #f7efe0;
  color: #9e6c24;
}

.status-pill.danger {
  background: #f6eaea;
  color: #9c524e;
}

.row-arrow {
  color: #a0aab0;
  flex: none;
}

.empty-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 28px 18px 24px;
  border-radius: 18px;
  background: #f5f8f8;
  text-align: center;
}

.empty-ico {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-bottom: 4px;
  border-radius: 14px;
  background: #eaf4f2;
  color: var(--teal-700);
}

.empty-box b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.empty-box small {
  font-size: 12.5px;
  color: var(--ink-muted);
}

@keyframes fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes slide-up {
  from { transform: translateY(20px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
