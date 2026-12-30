<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {Sparkles, Zap, Soup, Square, Play, AlertTriangle} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapExtrasSection from './cap/CapExtrasSection.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {isValidEntity, shortEntityLabel} from './entityQuirks'
import {busy, status, pressButton, startRiceCooker, type cards} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

const isValid = isValidEntity

function shortLabel(raw: string) {
  return shortEntityLabel(raw, props.card.name, props.card.room)
}

function formatDuration(value: number, unit: string) {
  const u = unit.toLowerCase()
  const totalMins = u === 's' || u === 'sec' || u === '秒'
    ? (value < 60 ? 0 : Math.ceil(value / 60))
    : Math.round(value)
  if ((u === 's' || u === 'sec' || u === '秒') && value > 0 && value < 60) {
    return `${Math.round(value)}秒`
  }
  if (totalMins <= 0) return ''
  const h = Math.floor(totalMins / 60)
  const m = totalMins % 60
  if (h && m) return `${h}小时${m}分钟`
  if (h) return `${h}小时`
  return `${m}分钟`
}

// Core status entities
const statusItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && /工作状态|运行状态|烹饪状态/.test(shortLabel(i.name)))
)
const statusText = computed(() => {
  if (!online.value) return '未连接'
  return statusItem.value && isValid(statusItem.value) ? statusItem.value.display : '待机中'
})
const isCooking = computed(() => online.value && /烹饪中/.test(statusText.value))
const isWarming = computed(() => online.value && /保温中/.test(statusText.value))
const isScheduled = computed(() => online.value && /预约中/.test(statusText.value))
const isFinished = computed(() => online.value && /烹饪完成/.test(statusText.value))
const isError = computed(() => online.value && /错误|故障/.test(statusText.value))
const isWorking = computed(() => isCooking.value || isWarming.value || isScheduled.value)

const heroTone = computed<'idle' | 'cooking' | 'warming' | 'done' | 'error'>(() => {
  if (!online.value) return 'idle'
  if (isError.value) return 'error'
  if (isCooking.value || isScheduled.value) return 'cooking'
  if (isWarming.value) return 'warming'
  if (isFinished.value) return 'done'
  return 'idle'
})

// Pan presence (HavePan / NoPan)
const panItem = computed(() =>
  props.card.items.find(i => /no_pan|有锅|无锅/.test(i.id + ' ' + i.name) && isValid(i))
)
const noPan = computed(() =>
  online.value && !!panItem.value && /NoPan|无锅|^1$/i.test(panItem.value.value)
)
const hasPan = computed(() =>
  online.value && !!panItem.value && /HavePan|有锅|^0$/i.test(panItem.value.value)
)

// Remaining / warming / reservation duration
const durationPill = computed(() => {
  if (!online.value) return ''
  if (isCooking.value) {
    const rem = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /left_time|剩余时长|剩余时间/.test(i.id + ' ' + i.name) && !/预约|pre_/.test(i.id + ' ' + i.name))
    const num = rem ? Number.parseFloat(rem.value) : NaN
    if (rem && Number.isFinite(num) && num > 0) return `剩余 ${formatDuration(num, rem.unit)}`
  }
  if (isScheduled.value) {
    const pre = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /pre_left_time|预约剩余/.test(i.id + ' ' + i.name))
    const num = pre ? Number.parseFloat(pre.value) : NaN
    if (pre && Number.isFinite(num) && num > 0) return `预约剩余 ${formatDuration(num, pre.unit)}`
  }
  if (isWarming.value) {
    const kw = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /keepwarm_time|保温计时/.test(i.id + ' ' + i.name))
    const num = kw ? Number.parseFloat(kw.value) : NaN
    if (kw && Number.isFinite(num) && num > 0) return `已保温 ${formatDuration(num, kw.unit)}`
  }
  return ''
})

// Auto keep-warm flag & taste
const autoKeepWarm = computed(() => {
  const item = props.card.items.find(i => /auto_keepwarm|自动保温/.test(i.id + ' ' + i.name) && isValid(i))
  return item?.value === 'on'
})

const tasteLabel = computed(() => {
  if (!online.value) return ''
  const item = props.card.items.find(i => i.id.startsWith('sensor.') && /taste|口感/.test(i.id + ' ' + i.name) && isValid(i))
  if (!item) return ''
  const map: Record<string, string> = {soft: '偏软', fit: '适中', hard: '偏硬'}
  return map[item.value.toLowerCase()] ?? item.display
})

const faultText = computed(() => {
  if (!online.value) return ''
  const item = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /电饭煲\s*故障|fault_p_2_2/.test(i.id + ' ' + i.name))
  if (!item) return ''
  if (/^(no faults|无故障|正常|0|none)$/i.test(item.value.trim())) return ''
  return item.display
})

// Control entities (verified from chunmi.cooker.cmwy3)
const startNotify = computed(() =>
  props.card.items.find(i => i.id.startsWith('notify.') && /(start_cook_a_2_1|电饭煲\s*开始烹饪)/.test(i.id + ' ' + i.name)) ??
  props.card.items.find(i => i.id.startsWith('notify.') && /start_cook/.test(i.id))
)

const stopButton = computed(() =>
  props.card.items.find(i => i.id.startsWith('button.') && i.pressable && /(cancel_cooking_a_2_2|停止烹饪)/.test(i.id + ' ' + i.name)) ??
  props.card.items.find(i => i.id.startsWith('button.') && i.pressable && /(cooking_cancel|取消烹饪)/.test(i.id + ' ' + i.name))
)

const modes = [
  {id: 1 as const, label: '精煮饭', hint: '约 1 小时', icon: 'fine' as const, tone: 'amber' as const},
  {id: 2 as const, label: '快煮饭', hint: '约 30 分钟', icon: 'quick' as const, tone: 'blue' as const},
  {id: 3 as const, label: '煮粥', hint: '约 1.5 小时', icon: 'porridge' as const, tone: 'green' as const}
]

const selectedModeId = ref<1 | 2 | 3>(1)
const selectedMode = computed(() => modes.find(m => m.id === selectedModeId.value) ?? modes[0]!)

const stopLabel = computed(() =>
  isWarming.value ? '结束保温' : isScheduled.value ? '取消预约' : '停止烹饪'
)

function startSelected() {
  if (!startNotify.value || locked.value || noPan.value || isWorking.value) return
  void startRiceCooker(startNotify.value.id, selectedModeId.value)
}

function stopCurrent() {
  if (!stopButton.value || locked.value) return
  void pressButton(stopButton.value.id)
}

const hasDedicatedControls = computed(() => !!(startNotify.value || stopButton.value))

const consumedIds = computed(() => {
  const ids: string[] = []
  if (startNotify.value) ids.push(startNotify.value.id)
  if (stopButton.value) ids.push(stopButton.value.id)
  for (const i of props.card.items) {
    if (i.id.startsWith('button.') && /(cancel_cooking|cooking_cancel|停止烹饪|取消烹饪|终止自检|获取设备参数|获得检测数据|温度历史)/.test(i.id + ' ' + i.name)) {
      ids.push(i.id)
    }
  }
  return ids
})
</script>

<template>
  <DeviceSheetShell :card="card" :active="isWorking" sheet-class="cooker-sheet" @close="emit('close')">

      <!-- Minimalist Status Hero -->
      <section class="c-hero" :class="heroTone">
        <div class="c-status-word">{{statusText}}</div>
        <div class="c-pills">
          <span v-if="durationPill" class="c-pill accent">{{durationPill}}</span>
          <span v-if="noPan" class="c-pill warn">未放内胆</span>
          <span v-else-if="hasPan" class="c-pill">已放内胆</span>
          <span v-if="online && autoKeepWarm" class="c-pill">自动保温开</span>
          <span v-if="tasteLabel" class="c-pill">口感 {{tasteLabel}}</span>
        </div>
        <p v-if="faultText" class="c-fault">
          <AlertTriangle :size="14"/>
          <span>{{faultText}}</span>
        </p>
      </section>

      <!-- Core Modes (精煮饭 / 快煮饭 / 煮粥 / 保温) -->
      <section v-if="startNotify || stopButton" class="c-card">
        <div class="c-card-head">
          <h4>烹饪模式</h4>
          <span class="c-hint">{{selectedMode.label}} · {{selectedMode.hint}}</span>
        </div>

        <div class="mode-grid">
          <button
            v-for="m in modes"
            :key="m.id"
            type="button"
            class="mode-btn"
            :class="[m.tone, {selected: selectedModeId === m.id}]"
            :disabled="locked || isWorking"
            @click="selectedModeId = m.id"
          >
            <span class="mode-orb">
              <Sparkles v-if="m.icon === 'fine'" :size="20" :stroke-width="2.1"/>
              <Zap v-else-if="m.icon === 'quick'" :size="20" :stroke-width="2.1"/>
              <Soup v-else :size="20" :stroke-width="2"/>
            </span>
            <b>{{m.label}}</b>
            <small>{{m.hint}}</small>
          </button>
        </div>

        <button
          v-if="isWorking && stopButton"
          type="button"
          class="c-cta stop"
          :disabled="locked"
          @click="stopCurrent"
        >
          <Square :size="15" fill="currentColor"/>
          <span>{{stopLabel}}</span>
        </button>

        <button
          v-else-if="startNotify"
          type="button"
          class="c-cta start"
          :disabled="locked || noPan || isWorking"
          @click="startSelected"
        >
          <Play :size="16" fill="currentColor"/>
          <span>{{noPan ? '请先放入内胆' : `开始${selectedMode.label}`}}</span>
        </button>
      </section>

      <CapExtrasSection
        :card="card"
        :consumed="consumedIds"
        :online="online"
        :locked="locked"
        :collapsible="hasDedicatedControls"
      />

      <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>

/* Hero */
.c-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 22px 16px 18px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f7 0%, #edf2f4 100%);
  text-align: center;
}

.c-hero.cooking {
  background: linear-gradient(180deg, #fff6ea 0%, #faf3e8 100%);
}

.c-hero.warming {
  background: linear-gradient(180deg, #fef9ec 0%, #f9f3e2 100%);
}

.c-hero.done {
  background: linear-gradient(180deg, #effaf6 0%, #e7f6f1 100%);
}

.c-hero.error {
  background: linear-gradient(180deg, #fef2f1 0%, #fde5e3 100%);
}

.c-status-word {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--ink-primary);
}

.c-hero.cooking .c-status-word {
  color: #d67422;
}

.c-hero.warming .c-status-word {
  color: #c28016;
}

.c-hero.done .c-status-word {
  color: var(--teal-800);
}

.c-hero.error .c-status-word {
  color: #c9382b;
}

.c-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 12px;
}

.c-pill {
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.c-pill.accent {
  background: #fdebd4;
  color: #b85d12;
}

.c-pill.warn {
  background: #fdeae8;
  color: #c9382b;
}

.c-fault {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 10px 0 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--danger-bg);
  color: var(--danger-text);
  font-size: 12px;
  font-weight: 600;
}

/* Modes Card */
.c-card {
  flex: none;
  padding: 14px 15px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.c-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.c-card-head h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.c-hint {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.mode-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.mode-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px 6px 11px;
  border-radius: 15px;
  background: #ffffff;
  color: var(--ink-secondary);
  box-shadow: inset 0 0 0 1.5px transparent;
  transition: transform 140ms var(--ease-out), box-shadow 180ms ease, background-color 180ms ease;
}

.mode-btn:active:not(:disabled) {
  transform: scale(0.95);
}

.mode-btn:disabled {
  opacity: 0.55;
}

.mode-btn b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.mode-btn small {
  font-size: 10.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.mode-orb {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: #eef2f4;
  color: #617078;
  transition: background 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.mode-btn.amber .mode-orb {
  background: #fef3dc;
  color: #e0911b;
}

.mode-btn.blue .mode-orb {
  background: #e5f2fe;
  color: #2f8de4;
}

.mode-btn.green .mode-orb {
  background: #e7f6e6;
  color: #4aa83b;
}

.mode-btn.selected {
  background: #ffffff;
  box-shadow: inset 0 0 0 1.8px var(--teal-600), 0 4px 12px rgba(23, 142, 121, 0.1);
}

.mode-btn.selected.amber .mode-orb {
  background: linear-gradient(135deg, #f3a628, #f7bd4a);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(243, 166, 40, 0.32);
}

.mode-btn.selected.blue .mode-orb {
  background: linear-gradient(135deg, #3294ed, #57b0f8);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(50, 148, 237, 0.3);
}

.mode-btn.selected.green .mode-orb {
  background: linear-gradient(135deg, #4db53d, #70ca58);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(77, 181, 61, 0.3);
}

.c-cta {
  margin-top: 13px;
  width: 100%;
  height: 46px;
  border-radius: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  transition: transform 140ms var(--ease-out), opacity 160ms ease;
}

.c-cta:active:not(:disabled) {
  transform: scale(0.985);
}

.c-cta:disabled {
  opacity: 0.48;
  cursor: default;
}

.c-cta.start {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 4px 14px rgba(23, 142, 121, 0.24);
}

.c-cta.stop {
  background: #fdece8;
  color: #c84b31;
}

</style>
