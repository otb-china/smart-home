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

    <AllEntitiesDrawer
      :items="card.items"
      :card-name="card.name"
      :card-room="card.room"
    />
  </DeviceSheetShell>
</template>
