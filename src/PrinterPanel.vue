<script setup lang="ts">
import {computed} from 'vue'
import {status, type cards} from './home'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPrinterInfo} from './capabilities'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapJobProgress from './cap/CapJobProgress.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'

type Card = (typeof cards.value)[number] & {glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const info = computed(() => extractPrinterInfo(props.card, online.value))

const amsGroups = computed(() => info.value.accessories.filter(g => g.slots.length > 1 || !!g.envText))
const singleSpools = computed(() => info.value.accessories.filter(g => g.slots.length === 1 && !g.envText))
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="info.printing"
    :show-rules="false"
    sheet-class="printer-sheet"
    @close="emit('close')"
  >
    <CapJobProgress
      :state-text="info.stateText"
      :tone="info.tone"
      :progress="info.progress"
      :subtitle="info.subtitle"
      :remain-text="info.remainText"
      :layer-text="info.layerText"
      :alert-text="info.alertText"
      :hint-text="info.hintText"
      :metrics="info.metrics"
    />

    <!-- Merged AMS Units (Slots + Temp/Humidity) -->
    <section v-for="acc in amsGroups" :key="acc.name" class="pr-acc-card">
      <div class="pr-acc-head">
        <b>{{acc.name}}</b>
        <small v-if="acc.envText">{{acc.envText}}</small>
      </div>
      <div v-if="acc.slots.length" class="pr-slot-grid">
        <div
          v-for="slot in acc.slots"
          :key="slot.id"
          class="pr-slot"
          :class="{active: slot.active, empty: slot.empty}"
        >
          <span
            class="pr-swatch"
            :class="{empty: slot.empty || !slot.color}"
            :style="slot.color ? {background: slot.color} : undefined"
            aria-hidden="true"
          />
          <div class="pr-slot-copy">
            <span class="pr-slot-label">{{slot.label}}<em v-if="slot.active" class="pr-in-use"> · 在用</em></span>
            <b>{{slot.material}}<em v-if="slot.remain !== null && slot.remain !== undefined">{{slot.remain}}%</em></b>
          </div>
        </div>
      </div>
    </section>

    <!-- Merged External Spools (e.g. 左外置料盘 / 右外置料盘) -->
    <section v-if="singleSpools.length" class="pr-acc-card">
      <div class="pr-acc-head">
        <b>外置料盘</b>
      </div>
      <div class="pr-slot-grid" :class="{single: singleSpools.length === 1}">
        <div
          v-for="acc in singleSpools"
          :key="acc.name"
          class="pr-slot"
          :class="{active: acc.slots[0]?.active, empty: acc.slots[0]?.empty}"
        >
          <span
            class="pr-swatch"
            :class="{empty: acc.slots[0]?.empty || !acc.slots[0]?.color}"
            :style="acc.slots[0]?.color ? {background: acc.slots[0].color} : undefined"
            aria-hidden="true"
          />
          <div class="pr-slot-copy">
            <span class="pr-slot-label">{{acc.name}}<em v-if="acc.slots[0]?.active" class="pr-in-use"> · 在用</em></span>
            <b>{{acc.slots[0]?.material || '空'}}</b>
          </div>
        </div>
      </div>
    </section>

    <AllEntitiesDrawer
      :items="card.items"
      :card-name="card.name"
      :card-room="card.room"
    />
  </DeviceSheetShell>
</template>

<style scoped>
.pr-acc-card {
  flex: none;
  border-radius: 18px;
  background: #f5f7f8;
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-acc-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.pr-acc-head b {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--ink-primary);
}

.pr-acc-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.pr-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.pr-slot-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.pr-slot {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 10px;
  border-radius: 13px;
  background: #ffffff;
  min-width: 0;
}

.pr-slot.active {
  box-shadow: inset 0 0 0 1.5px var(--teal-600);
}

.pr-slot.empty {
  opacity: 0.6;
}

.pr-swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex: none;
  box-shadow: inset 0 0 0 1px rgba(15, 29, 32, 0.14);
}

.pr-swatch.empty {
  background: repeating-linear-gradient(
    -45deg,
    #e5ecef,
    #e5ecef 3px,
    #f5f7f8 3px,
    #f5f7f8 6px
  );
}

.pr-slot-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.pr-slot-label {
  font-size: 11px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pr-slot-copy b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.pr-slot-copy em {
  margin-left: 5px;
  font-style: normal;
  font-weight: 500;
  color: var(--ink-secondary);
}

.pr-slot-label .pr-in-use {
  margin-left: 0;
  color: var(--teal-700);
  font-weight: 600;
}
</style>
