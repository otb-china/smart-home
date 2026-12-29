<script setup lang="ts">
import {computed, ref} from 'vue'
import {Check, ChevronDown, Search} from 'lucide-vue-next'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'

export interface PickerOption {
  value: string
  label: string
  sub?: string
  disabled?: boolean
}

export interface PickerGroup {
  group: string
  options: PickerOption[]
}

const props = defineProps<{
  modelValue: string
  options?: PickerOption[]
  groups?: PickerGroup[]
  title?: string
  placeholder?: string
  triggerText?: string
  compact?: boolean
  disabled?: boolean
  ariaLabel?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

const open = ref(false)
useBackLayer(open, () => { open.value = false })
const query = ref('')

const normalizedGroups = computed<PickerGroup[]>(() => {
  if (props.groups?.length) return props.groups.filter(g => g.options.length > 0)
  return props.options?.length ? [{group: '', options: props.options}] : []
})

const flatOptions = computed(() => normalizedGroups.value.flatMap(g => g.options))
const totalCount = computed(() => flatOptions.value.length)
const selectedOption = computed(() => flatOptions.value.find(o => o.value === props.modelValue))

const filteredGroups = computed<PickerGroup[]>(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return normalizedGroups.value
  return normalizedGroups.value
    .map(g => ({
      group: g.group,
      options: g.options.filter(o =>
        o.label.toLowerCase().includes(q) ||
        (o.sub?.toLowerCase().includes(q) ?? false) ||
        g.group.toLowerCase().includes(q)
      )
    }))
    .filter(g => g.options.length > 0)
})

function openSheet() {
  if (props.disabled) return
  query.value = ''
  open.value = true
}

function choose(opt: PickerOption) {
  if (opt.disabled) return
  emit('update:modelValue', opt.value)
  emit('change', opt.value)
  open.value = false
}
</script>

<template>
  <button
    type="button"
    class="sp-trigger"
    :class="{empty: !selectedOption && !triggerText, compact}"
    :disabled="disabled"
    :aria-label="ariaLabel || title || placeholder"
    @click="openSheet"
  >
    <span class="sp-value">{{triggerText || selectedOption?.label || placeholder || '请选择'}}</span>
    <ChevronDown :size="compact ? 13 : 15" :stroke-width="2" class="sp-caret" aria-hidden="true"/>
  </button>

  <Teleport to="body">
    <div v-if="open" class="sp-mask device-sheet-mask" @click.self="open = false">
      <section
        v-sheet-dismiss="() => { open = false }"
        class="sp-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="title || placeholder || '选择'"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sp-head">
            <b>{{title || placeholder || '请选择'}}</b>
          </div>
          <label v-if="totalCount > 10" class="sp-search" data-no-sheet-dismiss>
            <Search :size="14" aria-hidden="true"/>
            <input v-model="query" type="search" placeholder="搜索房间或名称"/>
          </label>
        </div>

        <div class="sp-content">
          <p v-if="!filteredGroups.length" class="sp-empty">没有匹配项</p>
          <div v-for="g in filteredGroups" :key="g.group || '_'" class="sp-group">
            <h4 v-if="g.group" class="sp-group-title">{{g.group}}</h4>
            <div class="sp-group-card">
              <button
                v-for="opt in g.options"
                :key="opt.value"
                type="button"
                class="sp-option"
                :class="{on: opt.value === modelValue}"
                :disabled="opt.disabled"
                @click="choose(opt)"
              >
                <span class="sp-opt-copy">
                  <span class="sp-opt-label">{{opt.label}}</span>
                  <small v-if="opt.sub" class="sp-opt-sub">{{opt.sub}}</small>
                </span>
                <Check v-if="opt.value === modelValue" :size="16" :stroke-width="2.4" class="sp-opt-chk" aria-hidden="true"/>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.sp-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 8px 12px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.07);
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
  text-align: left;
}

.sp-trigger:active:not(:disabled) {
  transform: none;
}

.sp-trigger.empty {
  color: var(--ink-muted);
}

.sp-trigger.compact {
  width: auto;
  max-width: 176px;
  min-height: 30px;
  padding: 4px 9px 4px 11px;
  gap: 4px;
  border-radius: 999px;
  background: var(--surface-soft);
  box-shadow: none;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.sp-value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sp-caret {
  color: var(--ink-muted);
  opacity: 0.7;
  flex: none;
}

.sp-mask {
  position: fixed;
  inset: 0;
  z-index: 46;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: sp-fade 150ms ease;
}

.sp-sheet {
  width: min(100%, 560px);
  max-height: 74dvh;
  display: flex;
  flex-direction: column;
  background: #f3f6f6;
  border-radius: 24px 24px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sp-rise 200ms var(--ease-out);
}

.sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -14px;
  padding: 10px 14px 10px;
  background: rgba(243, 246, 246, 0.92);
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

.sp-head {
  padding: 0 2px;
}

.sp-head b {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-primary);
}

.sp-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 11px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-muted);
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.06);
}

.sp-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font-size: 13.5px;
  color: var(--ink-primary);
}

.sp-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 2px;
}

.sp-empty {
  margin: 18px 0;
  text-align: center;
  font-size: 13px;
  color: var(--ink-muted);
}

.sp-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sp-group-title {
  margin: 0;
  padding: 0 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
}

.sp-group-card {
  border-radius: 16px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
  overflow: hidden;
}

.sp-option {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  text-align: left;
  color: var(--ink-primary);
}

.sp-option:active:not(:disabled) {
  transform: none;
}

.sp-option + .sp-option::before {
  content: '';
  position: absolute;
  top: 0;
  left: 14px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.sp-option.on {
  color: var(--ok-text);
}

.sp-opt-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.sp-opt-label {
  font-size: 14px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.sp-option.on .sp-opt-label {
  font-weight: 600;
}

.sp-opt-sub {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.sp-opt-chk {
  color: var(--ok-text);
  flex: none;
}

@keyframes sp-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sp-rise {
  from { transform: translateY(24px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
