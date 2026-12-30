<script setup lang="ts">
import {computed, type Component} from 'vue'
import {Thermometer, Droplets} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapBatteryCard from './cap/CapBatteryCard.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {isValidEntity} from './entityQuirks'
import {status, type cards} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')

const tempMetric = computed(() => {
  if (!online.value) return null
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValidEntity(i) &&
    (i.deviceClass === 'temperature' || ((i.unit === '°C' || i.unit === '℃') && /温度/.test(i.name)))
  )
  if (!item) return null
  const num = Number.parseFloat(item.value)
  if (!Number.isFinite(num)) return {value: item.display, num: null, tag: '', tone: 'ok' as const}
  const tag = num < 18 ? '偏冷' : num <= 26 ? '舒适' : '偏暖'
  const tone = num < 18 ? 'cool' as const : num <= 26 ? 'ok' as const : 'warm' as const
  return {value: `${num.toFixed(1)}°C`, num, tag, tone}
})

const humidityMetric = computed(() => {
  if (!online.value) return null
  const item = props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValidEntity(i) &&
    (i.deviceClass === 'humidity' || (i.unit === '%' && /湿度/.test(i.name)))
  )
  if (!item) return null
  const num = Number.parseFloat(item.value)
  if (!Number.isFinite(num)) return {value: item.display, num: null, tag: '', tone: 'ok' as const}
  const rounded = Math.round(num)
  const tag = rounded < 35 ? '偏干' : rounded <= 65 ? '舒适' : '偏湿'
  const tone = rounded < 35 ? 'warn' as const : rounded <= 65 ? 'ok' as const : 'cool' as const
  return {value: `${rounded}%`, num: rounded, tag, tone}
})

const comfortSummary = computed(() => {
  if (!online.value) return {text: '未连接', tone: 'muted' as const}
  const t = tempMetric.value
  const h = humidityMetric.value
  if (!t && !h) return {text: '暂无读数', tone: 'muted' as const}
  const tOk = !t || t.tag === '舒适'
  const hOk = !h || h.tag === '舒适'
  if (tOk && hOk) return {text: '环境舒适', tone: 'ok' as const}
  if (t && h && !tOk && !hOk) return {text: `${t.tag} · ${h.tag}`, tone: 'warn' as const}
  if (h && !hOk) return {text: `空气${h.tag}`, tone: h.tone === 'warn' ? 'warn' as const : 'cool' as const}
  if (t && !tOk) return {text: `室温${t.tag}`, tone: t.tone === 'warm' ? 'warn' as const : 'cool' as const}
  return {text: '环境正常', tone: 'ok' as const}
})
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="online"
    :subtitle="`${card.room} · ${card.brand} · 只读`"
    sheet-class="ht-sheet"
    @close="emit('close')"
  >
    <!-- Ambient Comfort Hero -->
    <section class="ht-hero" :class="comfortSummary.tone">
      <span class="comfort-pill" :class="comfortSummary.tone">{{comfortSummary.text}}</span>

      <div class="ht-metrics" :class="{single: !tempMetric || !humidityMetric}">
        <div v-if="tempMetric" class="ht-metric temp">
          <span class="m-icon temp" aria-hidden="true"><Thermometer :size="18" :stroke-width="2.1"/></span>
          <strong>{{tempMetric.value}}</strong>
          <small>温度<template v-if="tempMetric.tag"> · {{tempMetric.tag}}</template></small>
        </div>

        <span v-if="tempMetric && humidityMetric" class="ht-divider" aria-hidden="true"></span>

        <div v-if="humidityMetric" class="ht-metric hum">
          <span class="m-icon hum" aria-hidden="true"><Droplets :size="18" :stroke-width="2.1"/></span>
          <strong :class="{warn: humidityMetric.tone === 'warn'}">{{humidityMetric.value}}</strong>
          <small>湿度<template v-if="humidityMetric.tag"> · {{humidityMetric.tag}}</template></small>
        </div>
      </div>
    </section>

    <CapBatteryCard :card="card" :online="online"/>
    <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>
.ht-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 18px 16px 22px;
  border-radius: 20px;
  background: linear-gradient(180deg, #effaf7 0%, #f4f9f8 100%);
  text-align: center;
}

.ht-hero.warn {
  background: linear-gradient(180deg, #fffaf2 0%, #f7f8f8 100%);
}

.ht-hero.cool {
  background: linear-gradient(180deg, #eff6fc 0%, #f5f9fb 100%);
}

.ht-hero.muted {
  background: linear-gradient(180deg, #f3f6f7 0%, #f7f9fa 100%);
}

.comfort-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(25, 134, 120, 0.12);
  color: var(--teal-800);
  font-size: 12px;
  font-weight: 600;
}

.comfort-pill.warn {
  background: rgba(229, 157, 40, 0.16);
  color: #a46414;
}

.comfort-pill.cool {
  background: rgba(47, 137, 200, 0.14);
  color: #266ea6;
}

.comfort-pill.muted {
  background: rgba(120, 140, 146, 0.14);
  color: var(--ink-secondary);
}

.ht-metrics {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  gap: 20px;
  margin-top: 18px;
}

.ht-metric {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.m-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  margin-bottom: 2px;
}

.m-icon.temp {
  background: rgba(212, 123, 52, 0.12);
  color: #d47b34;
}

.m-icon.hum {
  background: rgba(47, 137, 200, 0.12);
  color: #2f89c8;
}

.ht-metric strong {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.1;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.ht-metric strong.warn {
  color: #b46a14;
}

.ht-metric small {
  font-size: 12px;
  color: var(--ink-muted);
}

.ht-divider {
  width: 1px;
  height: 46px;
  background: rgba(20, 56, 60, 0.1);
  flex: none;
}
</style>
