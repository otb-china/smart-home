<script setup lang="ts">
import {computed, type Component} from 'vue'
import {Sparkles, DoorOpen, DoorClosed} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapExtrasSection from './cap/CapExtrasSection.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {isValidEntity, shortEntityLabel} from './entityQuirks'
import {busy, status, pressButton, type cards} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

const isValid = isValidEntity

function shortLabel(raw: string) {
  return shortEntityLabel(raw, props.card.name, props.card.room)
}

// Three-zone temperatures (verified from Haier BCD-512WGHMD1BWWU1)
const fridgeTemp = computed(() => {
  if (!online.value) return '—'
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    /(refrigeratortemperaturec|冷藏室显示温度|冷藏室温度)/i.test(i.id + ' ' + i.name)
  ) ?? props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) && /冷藏室$/.test(shortLabel(i.name))
  )
  if (!item) return '—'
  return /°C|℃/.test(item.display) ? item.display : `${item.display}°C`
})

const freezerTemp = computed(() => {
  if (!online.value) return '—'
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    /(freezertemperaturec|冷冻室显示温度|冷冻室温度)/i.test(i.id + ' ' + i.name)
  ) ?? props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) && /冷冻室$/.test(shortLabel(i.name))
  )
  if (!item) return '—'
  return /°C|℃/.test(item.display) ? item.display : `${item.display}°C`
})

const varTemp = computed(() => {
  if (!online.value) return ''
  const item = props.card.items.find(i =>
    isValid(i) && /(vtroom2targettemplevel|珍品变温|变温室)/i.test(i.id + ' ' + i.name) &&
    !/(门开关|door)/i.test(i.id + ' ' + i.name)
  )
  return item?.display ?? ''
})

// Door open detection across all compartment door sensors
const openDoors = computed(() => {
  if (!online.value) return []
  const labels: string[] = []
  const map: [RegExp, string][] = [
    [/refrigerator2doorstatus|冷藏室门2/i, '冷藏室右门'],
    [/refrigeratordoorstatus|冷藏室门开关/i, '冷藏室门'],
    [/freezer2doorstatus|冷冻室门2/i, '冷冻室右门'],
    [/freezerdoorstatus|冷冻室门开关/i, '冷冻室门'],
    [/vtroomdoorstatus|变温室门/i, '变温室门']
  ]
  for (const item of props.card.items) {
    if (!item.id.startsWith('binary_sensor.') || item.value !== 'on') continue
    const hit = map.find(([re]) => re.test(item.id + ' ' + item.name))
    if (hit && !labels.includes(hit[1])) labels.push(hit[1])
  }
  return labels
})

const hasDoorSensors = computed(() =>
  props.card.items.some(i => i.id.startsWith('binary_sensor.') && /doorstatus|门开关|门2开关/i.test(i.id + ' ' + i.name))
)

const smartModeOn = computed(() =>
  online.value && props.card.items.some(i => i.id.startsWith('switch.') && /(intelligencemode|^智能$)/i.test(i.id + ' ' + shortLabel(i.name)) && i.value === 'on')
)

// Purification / Sterilization status & manual trigger buttons
const purifyingItem = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('binary_sensor.') &&
    /(refsterilizationmodulestatus|冷藏杀菌模块开关状态|净化状态)/i.test(i.id + ' ' + i.name)
  )
)
const purifying = computed(() => online.value && purifyingItem.value?.value === 'on')

const purifyRunMins = computed(() => {
  if (!purifying.value) return 0
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    /(sterilizationtime|冷藏杀菌运行时间)/i.test(i.id + ' ' + i.name)
  )
  const n = item ? Number.parseFloat(item.value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
})

const purifyOnBtn = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('button.') && i.pressable &&
    /(refsterilizationforcedon|强制开启冷藏室杀菌|开启.*杀菌|开启.*净化)/i.test(i.id + ' ' + i.name)
  )
)

const purifyOffBtn = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('button.') && i.pressable &&
    /(refsterilizationforcedoff|强制关闭冷藏室杀菌|关闭.*杀菌|关闭.*净化)/i.test(i.id + ' ' + i.name)
  )
)

function triggerPurify() {
  if (locked.value) return
  if (purifying.value) {
    if (purifyOffBtn.value) void pressButton(purifyOffBtn.value.id)
  } else {
    if (purifyOnBtn.value) void pressButton(purifyOnBtn.value.id)
  }
}

const consumedIds = computed(() =>
  [purifyOnBtn.value?.id, purifyOffBtn.value?.id].filter((id): id is string => !!id)
)
</script>

<template>
  <DeviceSheetShell :card="card" :active="purifying" sheet-class="fridge-sheet" @close="emit('close')">

      <!-- Three-Zone Temperature & Door Status Hero -->
      <section class="f-hero" :class="{alert: openDoors.length > 0}">
        <div class="zones" :class="{two: !varTemp}">
          <div class="zone">
            <small>冷藏室</small>
            <strong>{{fridgeTemp}}</strong>
          </div>
          <div v-if="varTemp" class="zone mid">
            <small>珍品变温</small>
            <strong class="zone-text">{{varTemp}}</strong>
          </div>
          <div class="zone">
            <small>冷冻室</small>
            <strong>{{freezerTemp}}</strong>
          </div>
        </div>

        <div class="status-pills">
          <span v-if="openDoors.length" class="f-pill warn">
            <DoorOpen :size="13"/>
            <span>{{openDoors.join('、')}}未关</span>
          </span>
          <span v-else-if="online && hasDoorSensors" class="f-pill">
            <DoorClosed :size="13"/>
            <span>门已关好</span>
          </span>

          <span v-if="purifying" class="f-pill active">
            <Sparkles :size="13"/>
            <span>净化中<template v-if="purifyRunMins"> · {{purifyRunMins}}分钟</template></span>
          </span>

          <span v-if="smartModeOn" class="f-pill">智能控温</span>
        </div>
      </section>

      <!-- Manual Purification Control Card -->
      <section v-if="purifyOnBtn || purifyOffBtn" class="f-card purify-card" :class="{on: purifying}">
        <span class="p-orb" :class="{on: purifying}" aria-hidden="true">
          <Sparkles :size="20" :stroke-width="2"/>
        </span>
        <div class="p-copy">
          <b>智慧净化</b>
          <small v-if="purifying">冷藏室除菌净味中<template v-if="purifyRunMins"> · 已运行 {{purifyRunMins}} 分钟</template></small>
          <small v-else>EPP 超净 · 冷藏室除菌净味</small>
        </div>
        <button
          type="button"
          class="p-btn"
          :class="{stop: purifying}"
          :disabled="locked || (purifying ? !purifyOffBtn : !purifyOnBtn)"
          @click="triggerPurify"
        >
          {{purifying ? '关闭净化' : '开启净化'}}
        </button>
      </section>

      <CapExtrasSection
        :card="card"
        :consumed="consumedIds"
        :online="online"
        :locked="locked"
        :collapsible="true"
        title="温控与模式"
      />

      <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>

/* Three-Zone Hero */
.f-hero {
  flex: none;
  padding: 18px 14px 15px;
  border-radius: 20px;
  background: linear-gradient(180deg, #eff6fb 0%, #e6f1f8 100%);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.f-hero.alert {
  background: linear-gradient(180deg, #fef4f2 0%, #fde8e5 100%);
}

.zones {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.zones.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.zone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 13px 6px;
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.86);
  text-align: center;
}

.zone small {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
}

.zone strong {
  font-size: 24px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
}

.zone strong.zone-text {
  font-size: 18px;
  color: #1f749c;
}

.status-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
}

.f-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.f-pill.active {
  background: #daf4ee;
  color: var(--teal-800);
}

.f-pill.warn {
  background: #fde5e2;
  color: #c9382b;
}

/* Manual Purification Card */
.f-card {
  flex: none;
  padding: 14px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.purify-card {
  display: flex;
  align-items: center;
  gap: 12px;
}

.purify-card.on {
  background: linear-gradient(135deg, #eef9f6, #e5f5f1);
}

.p-orb {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  background: #ffffff;
  color: #2f89a8;
  flex: none;
}

.p-orb.on {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(23, 142, 121, 0.25);
}

.p-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.p-copy b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.p-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.purify-card.on .p-copy small {
  color: var(--teal-800);
  font-weight: 500;
}

.p-btn {
  flex: none;
  height: 36px;
  padding: 0 15px;
  border-radius: 999px;
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.22);
  transition: transform 140ms var(--ease-out), opacity 160ms ease;
}

.p-btn:active:not(:disabled) {
  transform: scale(0.95);
}

.p-btn:disabled {
  opacity: 0.48;
  cursor: default;
}

.p-btn.stop {
  background: #ffffff;
  color: var(--ink-secondary);
  box-shadow: 0 1px 3px rgba(15, 28, 36, 0.08);
}

</style>
