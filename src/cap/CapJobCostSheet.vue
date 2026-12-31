<script setup lang="ts">
import {toRef} from 'vue'
import {vSheetDismiss} from '../sheetDismiss'
import {useBackLayer} from '../backStack'

export interface JobCostUnitField {
  key: string
  label: string
  value: string
  unit: string
  placeholder?: string
  step?: string
  min?: string
  max?: string
}

export interface JobCostHistoryItem {
  key: string
  title: string
  total?: string
  meta: readonly string[]
}

export interface JobCostElectricityState {
  mode: 'auto' | 'custom'
  input: string
  resolvedPrice: number
  sourceLabel: string
}

const props = withDefaults(defineProps<{
  open: boolean
  title?: string
  online: boolean
  ready: boolean
  loading?: boolean
  unavailable?: boolean
  unavailableText?: string
  saving?: boolean
  meterRow?: {label: string; value: string} | null
  electricity?: JobCostElectricityState | null
  unitPriceTitle?: string
  unitPrices?: readonly JobCostUnitField[]
  historyTitle?: string
  history?: readonly JobCostHistoryItem[]
}>(), {
  title: '消耗与单价',
  loading: false,
  unavailable: false,
  unavailableText: '中枢组件尚未更新，升级后即可记录每次消耗与费用。',
  saving: false,
  meterRow: null,
  electricity: null,
  unitPriceTitle: '',
  unitPrices: () => [],
  historyTitle: '最近消耗记录',
  history: () => []
})

const emit = defineEmits<{
  close: []
  save: []
  'update:electricityMode': [mode: 'auto' | 'custom']
  'update:electricityInput': [value: string]
  'update:unitPrice': [key: string, value: string]
}>()

useBackLayer(toRef(props, 'open'), () => emit('close'))
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="pc-mask device-sheet-mask" @click.self="emit('close')">
      <section
        v-sheet-dismiss="() => emit('close')"
        class="pc-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="pc-head">
            <b>{{title}}</b>
            <button
              v-if="ready && !unavailable"
              type="button"
              class="pc-save-btn"
              :disabled="saving || !online"
              @click="emit('save')"
            >{{saving ? '保存中…' : '保存'}}</button>
          </div>
        </div>

        <p v-if="!online" class="pc-empty">中枢未连接</p>
        <p v-else-if="loading && !ready" class="pc-empty">正在读取配置…</p>
        <p v-else-if="unavailable && !ready" class="pc-empty">{{unavailableText}}</p>
        <template v-else-if="ready">
          <!-- Metering & Electricity Unit Price -->
          <div v-if="meterRow || electricity" class="pc-card">
            <div v-if="meterRow" class="pc-row">
              <span class="pc-row-label">{{meterRow.label}}</span>
              <span class="pc-row-val">{{meterRow.value}}</span>
            </div>
            <div v-if="electricity" class="pc-row stack">
              <div class="pc-row-head">
                <span class="pc-row-label">电价来源</span>
                <div class="pc-seg" role="radiogroup" aria-label="电价来源">
                  <button
                    type="button"
                    role="radio"
                    :class="{on: electricity.mode === 'auto'}"
                    :aria-checked="electricity.mode === 'auto'"
                    @click="emit('update:electricityMode', 'auto')"
                  >自动电表</button>
                  <button
                    type="button"
                    role="radio"
                    :class="{on: electricity.mode === 'custom'}"
                    :aria-checked="electricity.mode === 'custom'"
                    @click="emit('update:electricityMode', 'custom')"
                  >自定义</button>
                </div>
              </div>
              <div v-if="electricity.mode === 'auto'" class="pc-hint">
                当前自动读取：{{electricity.resolvedPrice}} 元/度（{{electricity.sourceLabel}}）
              </div>
              <label v-else class="pc-num-field">
                <span>单价</span>
                <input
                  :value="electricity.input"
                  type="number"
                  inputmode="decimal"
                  step="0.01"
                  min="0"
                  max="20"
                  placeholder="0.415"
                  @input="emit('update:electricityInput', ($event.target as HTMLInputElement).value)"
                />
                <em>元/度</em>
              </label>
            </div>
          </div>

          <!-- Configurable Material / Resource Unit Prices -->
          <template v-if="unitPrices.length">
            <h4 v-if="unitPriceTitle" class="pc-sec-title">{{unitPriceTitle}}</h4>
            <div class="pc-card pc-mat-grid">
              <label v-for="f in unitPrices" :key="f.key" class="pc-mat-cell">
                <span>{{f.label}}</span>
                <div class="pc-mat-input">
                  <input
                    :value="f.value"
                    type="number"
                    inputmode="decimal"
                    :step="f.step ?? '1'"
                    :min="f.min ?? '0'"
                    :max="f.max ?? '5000'"
                    :placeholder="f.placeholder"
                    @input="emit('update:unitPrice', f.key, ($event.target as HTMLInputElement).value)"
                  />
                  <em>{{f.unit}}</em>
                </div>
              </label>
            </div>
          </template>

          <!-- Recent Per-Job Consumption History -->
          <template v-if="history.length">
            <h4 class="pc-sec-title">{{historyTitle}}</h4>
            <div class="pc-card pc-history">
              <div v-for="item in history" :key="item.key" class="pc-job">
                <div class="pc-job-top">
                  <span class="pc-job-title">{{item.title}}</span>
                  <strong v-if="item.total" class="pc-job-total">{{item.total}}</strong>
                </div>
                <div class="pc-job-meta">
                  <span v-for="(bit, idx) in item.meta" :key="idx">{{bit}}</span>
                </div>
              </div>
            </div>
          </template>
        </template>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.pc-mask {
  position: fixed;
  inset: 0;
  z-index: 44;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: pc-fade 150ms ease;
}

.pc-sheet {
  width: min(100%, 540px);
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--bg-base);
  border-radius: 24px 24px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: pc-rise 200ms var(--ease-out);
}

.pc-sheet .sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -14px;
  padding: 10px 14px 8px;
  background: var(--surface-glass-strong);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pc-sheet .sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: var(--border-default);
  margin: 0 auto;
}

.pc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.pc-head b {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-primary);
}

.pc-save-btn {
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--teal-600);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
}

.pc-save-btn:disabled {
  opacity: 0.48;
}

.pc-empty {
  margin: 0;
  padding: 20px 14px;
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-xs);
  font-size: 13px;
  line-height: 1.5;
  color: var(--ink-muted);
  text-align: center;
}

.pc-sec-title {
  margin: 4px 4px -2px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
}

.pc-card {
  flex: none;
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-xs);
  overflow: hidden;
}

.pc-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
}

.pc-row + .pc-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 14px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.pc-row.stack {
  flex-direction: column;
  align-items: stretch;
  gap: 9px;
}

.pc-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.pc-row-label {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
}

.pc-row-val {
  font-size: 12.5px;
  color: var(--ink-secondary);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pc-seg {
  display: inline-grid;
  grid-template-columns: repeat(2, auto);
  gap: 2px;
  padding: 3px;
  border-radius: 11px;
  background: var(--surface-soft);
}

.pc-seg button {
  height: 26px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.pc-seg button.on {
  background: var(--surface);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: var(--shadow-xs);
}

.pc-hint {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.pc-num-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  background: var(--surface-soft);
  font-size: 13px;
  color: var(--ink-secondary);
}

.pc-num-field input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  text-align: right;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  outline: none;
}

.pc-num-field em {
  font-style: normal;
  font-size: 12px;
  color: var(--ink-muted);
}

.pc-mat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 12px;
}

.pc-mat-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 12px;
  background: var(--surface-soft);
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
}

.pc-mat-input {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
}

.pc-mat-input input {
  width: 54px;
  border: none;
  background: transparent;
  text-align: right;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  outline: none;
}

.pc-mat-input em {
  font-style: normal;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.pc-history {
  display: flex;
  flex-direction: column;
}

.pc-job {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 11px 14px;
}

.pc-job + .pc-job::before {
  content: '';
  position: absolute;
  top: 0;
  left: 14px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.pc-job-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.pc-job-title {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pc-job-total {
  flex: none;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
}

.pc-job-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 11.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

@keyframes pc-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes pc-rise {
  from { transform: translateY(24px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
