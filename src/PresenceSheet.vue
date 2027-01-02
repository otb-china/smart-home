<script setup lang="ts">
import {computed} from 'vue'
import {AlertTriangle, ChevronRight, Moon, Sun} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import {vSheetDismiss} from './sheetDismiss'

export interface PresenceSensorRow {
  id: string
  name: string
  label: string
  state: string
  active: boolean
  unknown: boolean
  lux?: number
  luxText?: string
  battery?: number
  batteryText?: string
  lowBattery?: boolean
  duration?: string
}

const props = defineProps<{
  open: boolean
  sensors: readonly PresenceSensorRow[]
  online: boolean
  syncing?: boolean
}>()

const emit = defineEmits<{
  close: []
  openDetail: [id: string]
}>()

interface DisplayRow extends PresenceSensorRow {
  durationText: string
  luxInfo: {value: string; tone: 'bright' | 'mid' | 'dim'} | null
}

function formatDuration(row: PresenceSensorRow): string {
  if (!props.online) return '连接中断，状态未知'
  if (row.unknown) return '设备离线或状态未知'
  const raw = row.duration?.trim() || ''
  if (!raw) return row.active ? '检测到有人' : '当前无人'
  const core = raw
    .replace(/持续(?:有人|无人)/g, '')
    .replace(/^(?:已?持续|有人|无人)\s*/g, '')
    .replace(/(?:有人|无人)$/g, '')
    .replace(/(\d+)\s*(分钟|分|小时|秒)/g, '$1 $2')
    .trim()
  if (!core) return raw
  return row.active ? `持续 ${core}` : `无人 ${core}`
}

function formatLux(row: PresenceSensorRow): {value: string; tone: 'bright' | 'mid' | 'dim'} | null {
  if (!props.online) return null
  if (row.lux !== undefined && Number.isFinite(row.lux)) {
    const rounded = Math.round(row.lux)
    const tone = rounded >= 150 ? 'bright' : rounded <= 20 ? 'dim' : 'mid'
    return {value: `${rounded} lx`, tone}
  }
  if (row.luxText) {
    return {value: row.luxText.replace(/(\d)(lx)$/i, '$1 $2'), tone: 'mid'}
  }
  return null
}

const rows = computed<DisplayRow[]>(() =>
  props.sensors.map(s => ({
    ...s,
    durationText: formatDuration(s),
    luxInfo: formatLux(s)
  }))
)
const occupiedList = computed(() => rows.value.filter(s => s.active))
const unknownList = computed(() => rows.value.filter(s => s.unknown))
const emptyList = computed(() => rows.value.filter(s => !s.active && !s.unknown))
const hasMultipleGroups = computed(() =>
  [occupiedList.value.length > 0, unknownList.value.length > 0, emptyList.value.length > 0].filter(Boolean).length > 1
)

const statusBadge = computed(() => {
  if (props.syncing) return {text: '同步中…', tone: 'idle' as const}
  if (!props.online) return {text: '未连接', tone: 'warn' as const}
  if (occupiedList.value.length) return {text: `${occupiedList.value.length} 处有人`, tone: 'active' as const}
  if (unknownList.value.length) return {text: `${unknownList.value.length} 处未知`, tone: 'warn' as const}
  return {text: '全屋无人', tone: 'idle' as const}
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="ps-mask device-sheet-mask" @click.self="emit('close')">
      <section
        v-sheet-dismiss="() => emit('close')"
        class="ps-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="人感"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <div class="ps-title-row">
              <b>人感</b>
              <small>{{sensors.length}} 台</small>
            </div>
            <span class="ps-status-pill" :class="statusBadge.tone">
              <i v-if="statusBadge.tone === 'active'" class="ps-live-dot" aria-hidden="true"></i>
              <span>{{statusBadge.text}}</span>
            </span>
          </div>
        </div>

        <!-- Section 1: Currently Occupied -->
        <section v-if="occupiedList.length" class="ps-group">
          <p class="ps-sec-title">当前有人<template v-if="occupiedList.length > 1"> · {{occupiedList.length}}</template></p>
          <div class="ps-card ps-card-active">
            <button
              v-for="s in occupiedList"
              :key="s.id"
              type="button"
              class="ps-row"
              @click="emit('openDetail', s.id)"
            >
              <span class="ps-ico active" aria-hidden="true"><DeviceGlyph kind="presence" :active="true"/></span>
              <span class="ps-copy">
                <span class="ps-name-line">
                  <b>{{s.label}}</b>
                  <span v-if="s.lowBattery && s.batteryText" class="ps-low-bat">低电 {{s.batteryText}}</span>
                </span>
                <small>{{s.durationText}}</small>
              </span>
              <span class="ps-right">
                <span v-if="s.luxInfo" class="ps-lux" :class="s.luxInfo.tone">
                  <Moon v-if="s.luxInfo.tone === 'dim'" :size="12" :stroke-width="2"/>
                  <Sun v-else :size="12.5" :stroke-width="2"/>
                  <span>{{s.luxInfo.value}}</span>
                </span>
                <span class="ps-tag-active">有人</span>
                <ChevronRight :size="15" class="ps-arrow"/>
              </span>
            </button>
          </div>
        </section>

        <!-- Section 2: Unknown / Offline -->
        <section v-if="unknownList.length" class="ps-group">
          <p class="ps-sec-title">状态异常 · {{unknownList.length}}</p>
          <div class="ps-card">
            <button
              v-for="s in unknownList"
              :key="s.id"
              type="button"
              class="ps-row"
              @click="emit('openDetail', s.id)"
            >
              <span class="ps-ico warn" aria-hidden="true"><AlertTriangle :size="17" :stroke-width="2"/></span>
              <span class="ps-copy">
                <span class="ps-name-line">
                  <b>{{s.label}}</b>
                  <span v-if="s.lowBattery && s.batteryText" class="ps-low-bat">低电 {{s.batteryText}}</span>
                </span>
                <small>{{s.durationText}}</small>
              </span>
              <span class="ps-right">
                <span class="ps-tag-warn">{{s.state}}</span>
                <ChevronRight :size="15" class="ps-arrow"/>
              </span>
            </button>
          </div>
        </section>

        <!-- Section 3: Empty Rooms -->
        <section v-if="emptyList.length" class="ps-group">
          <p v-if="hasMultipleGroups" class="ps-sec-title">无人 · {{emptyList.length}}</p>
          <div class="ps-card">
            <button
              v-for="s in emptyList"
              :key="s.id"
              type="button"
              class="ps-row"
              @click="emit('openDetail', s.id)"
            >
              <span class="ps-ico" aria-hidden="true"><DeviceGlyph kind="presence" :active="false"/></span>
              <span class="ps-copy">
                <span class="ps-name-line">
                  <b>{{s.label}}</b>
                  <span v-if="s.lowBattery && s.batteryText" class="ps-low-bat">低电 {{s.batteryText}}</span>
                </span>
                <small>{{s.durationText}}</small>
              </span>
              <span class="ps-right">
                <span v-if="s.luxInfo" class="ps-lux" :class="s.luxInfo.tone">
                  <Moon v-if="s.luxInfo.tone === 'dim'" :size="12" :stroke-width="2"/>
                  <Sun v-else :size="12.5" :stroke-width="2"/>
                  <span>{{s.luxInfo.value}}</span>
                </span>
                <ChevronRight :size="15" class="ps-arrow"/>
              </span>
            </button>
          </div>
        </section>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.ps-mask {
  position: fixed;
  inset: 0;
  z-index: 22;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: ps-fade 160ms ease;
}

.ps-sheet {
  width: min(100%, 600px);
  max-height: 86dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: ps-rise 220ms var(--ease-out);
}

.ps-sheet .sheet-sticky-top {
  margin: 0 -14px;
  padding: 10px 16px 8px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #dde2e4;
  margin: 0 auto;
  flex: none;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ps-title-row {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.ps-title-row b {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
}

.ps-title-row small {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.ps-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.ps-status-pill.active {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.ps-status-pill.warn {
  background: var(--warn-bg);
  color: var(--warn-text);
}

.ps-status-pill.idle {
  background: rgba(18, 42, 46, 0.055);
  color: var(--ink-secondary);
}

.ps-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--teal-600);
  box-shadow: 0 0 0 2.5px rgba(31, 115, 107, 0.18);
  flex: none;
}

.ps-group {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ps-sec-title {
  margin: 2px 0 0 4px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.ps-card {
  flex: none;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.ps-card-active {
  box-shadow: inset 0 0 0 1px rgba(25, 94, 90, 0.15), 0 6px 18px rgba(18, 66, 62, 0.06);
}

.ps-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 14px;
  text-align: left;
  transition: background-color 140ms ease;
}

.ps-row:active {
  background: rgba(18, 42, 46, 0.03);
  transform: none;
}

.ps-row + .ps-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 62px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.ps-ico {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  flex: none;
}

.ps-ico.warn {
  background: var(--warn-bg);
  color: var(--warn-text);
}

.ps-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ps-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ps-name-line b {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ps-low-bat {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--warn-text);
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.ps-copy small {
  font-size: 12px;
  line-height: 1.3;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.ps-right {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.ps-lux {
  display: inline-flex;
  align-items: center;
  gap: 3.5px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ps-lux.bright {
  color: #9e6a26;
}

.ps-lux.bright svg {
  color: #d48d2a;
}

.ps-lux.mid svg {
  color: #94a4a6;
}

.ps-lux.dim {
  color: #7d8f94;
}

.ps-lux.dim svg {
  color: #8b9ea6;
}

.ps-tag-active {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.ps-tag-warn {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--warn-text);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.ps-arrow {
  color: var(--ink-muted);
  opacity: 0.45;
  flex: none;
}

@keyframes ps-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes ps-rise {
  from { transform: translateY(26px); opacity: 0.72; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
