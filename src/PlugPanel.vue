<script setup lang="ts">
import {computed, type Component} from 'vue'
import {Power, AlertTriangle} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import CapCountdownCard from './cap/CapCountdownCard.vue'
import CapToggleList from './cap/CapToggleList.vue'
import CapModeSelect from './cap/CapModeSelect.vue'
import CapRangeControl from './cap/CapRangeControl.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPlugCapabilities} from './capabilities'
import {busy, status, setPlugPower, toggle, setNumberValue, type cards} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

const isOn = computed(() => online.value && props.card.plug?.value === 'on')
const canToggle = computed(() => !!props.card.plug?.toggle && props.card.plug.value !== 'unavailable')
const statusText = computed(() => {
  if (!online.value) return '未连接'
  if (!props.card.plug) return '电源未知'
  return props.card.plug.value === 'on' ? '已开启' : props.card.plug.value === 'off' ? '已关闭' : props.card.plug.display
})

const caps = computed(() =>
  extractPlugCapabilities(props.card, {
    online: online.value,
    locked: locked.value,
    toggleEntity: toggle,
    setNumber: setNumberValue
  })
)

const heroChips = computed(() => [caps.value.runtimeHint, caps.value.tempHint].filter(Boolean))

function togglePower() {
  if (!canToggle.value || locked.value) return
  void setPlugPower([props.card.id], isOn.value ? 'off' : 'on')
}
</script>

<template>
  <DeviceSheetShell :card="card" :active="isOn" sheet-class="plug-sheet" @close="emit('close')">
    <!-- Fault / Safety Alert -->
    <div
      v-for="a in caps.alerts"
      :key="a.id"
      class="pl-alert"
      :class="a.tone"
      role="alert"
    >
      <AlertTriangle :size="15" :stroke-width="2.1" aria-hidden="true"/>
      <span>{{a.text}}</span>
    </div>

    <!-- Status & Power Hero -->
    <section class="pl-hero" :class="{on: isOn}">
      <div class="pl-status-word">{{statusText}}</div>

      <div v-if="heroChips.length" class="pl-chips">
        <span v-for="chip in heroChips" :key="chip" class="pl-runtime">{{chip}}</span>
      </div>

      <div v-if="caps.metrics.length" class="pl-stats">
        <template v-for="(m, idx) in caps.metrics" :key="m.key">
          <span v-if="idx > 0" class="pl-divider" aria-hidden="true"></span>
          <div class="pl-stat">
            <b>{{m.value}}</b>
            <small>{{m.label}}</small>
          </div>
        </template>
      </div>
    </section>

    <!-- Main Power Control -->
    <button
      v-if="card.plug"
      type="button"
      class="pl-power-card"
      :class="{on: isOn}"
      :disabled="locked || !canToggle"
      @click="togglePower"
    >
      <span class="pl-power-copy">
        <b>{{isOn ? '关闭电源' : '开启电源'}}</b>
        <small>{{isOn ? '当前通电中' : '当前已断电'}}</small>
      </span>
      <span class="pl-power-circle" :class="{on: isOn}">
        <Power :size="20" :stroke-width="2.2"/>
      </span>
    </button>

    <!-- Auto-assembled Capabilities: Countdown, Aux Switches, Mode Selects, Ranges -->
    <CapCountdownCard v-if="caps.countdown" :cap="caps.countdown" :disabled="locked"/>
    <CapToggleList v-if="caps.auxToggles.length" :items="caps.auxToggles" :disabled="locked"/>
    <CapModeSelect
      v-for="sel in caps.modeSelects"
      :key="sel.id"
      :item="sel"
      :disabled="locked"
    />
    <CapRangeControl
      v-for="rng in caps.ranges"
      :key="rng.id"
      :label="rng.label"
      :value="rng.value"
      :min="rng.min"
      :max="rng.max"
      :step="rng.step"
      :unit="rng.unit"
      :presets="rng.presets"
      :disabled="locked || rng.disabled"
      @commit="rng.commit($event)"
    />

    <!-- Unified Collapsible All Entities -->
    <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>
.pl-alert {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 13px;
  border-radius: 14px;
  font-size: 12.5px;
  font-weight: 500;
}

.pl-alert.danger {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.pl-alert.warn {
  background: var(--warn-bg);
  color: var(--warn-text);
}

/* Hero Status & Power */
.pl-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px 16px 20px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f7 0%, #edf2f4 100%);
  text-align: center;
}

.pl-hero.on {
  background: linear-gradient(180deg, #effaf7 0%, #f3f8f8 100%);
}

.pl-status-word {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--ink-muted);
}

.pl-hero.on .pl-status-word {
  color: var(--teal-800);
}

.pl-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  margin-top: 8px;
}

.pl-runtime {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.pl-stats {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  margin-top: 18px;
}

.pl-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 84px;
}

.pl-stat b {
  font-size: 22px;
  font-weight: 600;
  line-height: 1.15;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.pl-stat small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.pl-divider {
  width: 1px;
  height: 28px;
  background: rgba(20, 56, 60, 0.12);
}

/* Primary Power Card */
.pl-power-card {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 13px 16px;
  border-radius: 18px;
  background: #f5f7f8;
  color: var(--ink-primary);
  text-align: left;
  transition: transform 150ms var(--ease-out);
}

.pl-power-card:active:not(:disabled) {
  transform: scale(0.985);
}

.pl-power-card:disabled {
  opacity: 0.5;
}

.pl-power-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pl-power-copy b {
  font-size: 15.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.pl-power-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.pl-power-circle {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #e7ecef;
  color: var(--ink-secondary);
  flex: none;
  transition: background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.pl-power-circle.on {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.24);
}
</style>
