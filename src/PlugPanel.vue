<script setup lang="ts">
import {computed, inject, type Component} from 'vue'
import {Power, AlertTriangle, Link2} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import CapCountdownCard from './cap/CapCountdownCard.vue'
import CapToggleList from './cap/CapToggleList.vue'
import CapModeSelect from './cap/CapModeSelect.vue'
import CapRangeControl from './cap/CapRangeControl.vue'
import SmartPicker, {type PickerGroup} from './SmartPicker.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPlugCapabilities} from './capabilities'
import {busy, status, setPlugPower, toggle, setNumberValue, type cards} from './home'
import {PLUG_LINKS_KEY, type PlugLinksApi} from './plugLinks'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

const caps = computed(() =>
  extractPlugCapabilities(props.card, {
    online: online.value,
    locked: locked.value,
    toggleEntity: toggle,
    setNumber: setNumberValue
  })
)

const isStrip = computed(() => caps.value.outlets.length > 1)
const onOutletsCount = computed(() => caps.value.outlets.filter(o => o.on).length)
const isOn = computed(() =>
  online.value && (isStrip.value ? onOutletsCount.value > 0 : props.card.plug?.value === 'on')
)
const canToggle = computed(() =>
  isStrip.value
    ? caps.value.outlets.some(o => !o.disabled)
    : !!props.card.plug?.toggle && props.card.plug.value !== 'unavailable'
)
const statusText = computed(() => {
  if (!online.value) return '未连接'
  if (isStrip.value) {
    return onOutletsCount.value > 0 ? `${onOutletsCount.value}/${caps.value.outlets.length} 孔通电` : '全部关闭'
  }
  if (!props.card.plug) return '电源未知'
  return props.card.plug.value === 'on' ? '已开启' : props.card.plug.value === 'off' ? '已关闭' : props.card.plug.display
})

const heroChips = computed(() => [caps.value.runtimeHint, caps.value.tempHint].filter(Boolean))

const plugLinks = inject<PlugLinksApi>(PLUG_LINKS_KEY)
const linkedTarget = computed(() => plugLinks?.linkedTargetFor(props.card.id))
const targetGroups = computed<PickerGroup[]>(() => {
  if (!plugLinks) return []
  const list = plugLinks.targetCandidates()
  const byRoom = new Map<string, typeof list>()
  for (const item of list) {
    const arr = byRoom.get(item.room) ?? []
    arr.push(item)
    byRoom.set(item.room, arr)
  }
  const rooms = [...byRoom.keys()].sort((a, b) => {
    if (a === props.card.room) return -1
    if (b === props.card.room) return 1
    return a.localeCompare(b, 'zh-Hans-CN')
  })
  const groups: PickerGroup[] = [
    {
      group: '',
      options: [{value: '', label: '独立展示（不关联）', sub: '在房间与插座列表中正常显示'}]
    }
  ]
  for (const r of rooms) {
    const items = byRoom.get(r) ?? []
    groups.push({
      group: r,
      options: items.map(dev => {
        const otherPlug = plugLinks.boundPlugForTarget(dev.id)
        const takenByOther = !!otherPlug && otherPlug !== props.card.id
        return {
          value: dev.id,
          label: dev.name,
          sub: takenByOther ? `${dev.brand} · 已关联其他插座（选择将替换）` : dev.brand
        }
      })
    })
  }
  return groups
})

function onAssignTarget(targetId: string) {
  plugLinks?.assignPlug(props.card.id, targetId)
}

function togglePower(target?: 'on' | 'off') {
  if (!canToggle.value || locked.value) return
  const next = target ?? (isOn.value ? 'off' : 'on')
  if (next === 'off' && linkedTarget.value && plugLinks) {
    plugLinks.toggleLinkedPlug(linkedTarget.value.id)
    return
  }
  void setPlugPower([props.card.id], next)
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

    <!-- Multi-Outlet Power Strip Master + Per-Outlet Controls -->
    <template v-if="isStrip">
      <div class="pl-strip-master">
        <button
          type="button"
          class="pl-strip-btn"
          :class="{on: onOutletsCount === caps.outlets.length}"
          :disabled="locked || !canToggle || onOutletsCount === caps.outlets.length"
          @click="togglePower('on')"
        >
          <Power :size="15" :stroke-width="2.2"/>
          <span>全开</span>
        </button>
        <button
          type="button"
          class="pl-strip-btn"
          :disabled="locked || !canToggle || onOutletsCount === 0"
          @click="togglePower('off')"
        >
          <Power :size="15" :stroke-width="2.2"/>
          <span>全关</span>
        </button>
      </div>
      <CapToggleList title="分控插孔" :items="caps.outlets" :disabled="locked"/>
    </template>

    <!-- Single-Outlet Main Power Control -->
    <button
      v-else-if="card.plug"
      type="button"
      class="pl-power-card"
      :class="{on: isOn}"
      :disabled="locked || !canToggle"
      @click="togglePower()"
    >
      <span class="pl-power-copy">
        <b>{{isOn ? '关闭电源' : '开启电源'}}</b>
        <small>{{isOn ? '当前通电中' : '当前已断电'}}</small>
      </span>
      <span class="pl-power-circle" :class="{on: isOn}">
        <Power :size="20" :stroke-width="2.2"/>
      </span>
    </button>

    <!-- Bind Plug to a Specific Device -->
    <section v-if="plugLinks" class="pl-link-card">
      <div class="pl-link-copy">
        <span class="pl-link-ico" :class="{on: !!linkedTarget}" aria-hidden="true">
          <Link2 :size="15" :stroke-width="2"/>
        </span>
        <div class="pl-link-text">
          <b>关联设备</b>
          <small v-if="linkedTarget">已并入「{{linkedTarget.name}}」，不单独展示</small>
          <small v-else>分配给设备后将隐藏此插座，并入其电源控制</small>
        </div>
      </div>
      <SmartPicker
        :model-value="linkedTarget?.id ?? ''"
        :groups="targetGroups"
        title="关联至设备"
        placeholder="未关联"
        :trigger-text="linkedTarget ? linkedTarget.name : '不关联'"
        compact
        :disabled="!online"
        aria-label="选择插座关联设备"
        @change="onAssignTarget"
      />
    </section>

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

.pl-strip-master {
  flex: none;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.pl-strip-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px 14px;
  border-radius: 16px;
  background: #f5f7f8;
  color: var(--ink-primary);
  font-size: 14.5px;
  font-weight: 600;
}

.pl-strip-btn.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
}

.pl-strip-btn:disabled {
  opacity: 0.45;
}

.pl-link-card {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 18px;
  background: #f5f7f8;
}

.pl-link-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
}

.pl-link-ico {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: rgba(18, 42, 46, 0.06);
  color: var(--ink-secondary);
  flex: none;
}

.pl-link-ico.on {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.pl-link-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pl-link-text b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.pl-link-text small {
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--ink-muted);
}
</style>
