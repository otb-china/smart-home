<script setup lang="ts">
import {computed} from 'vue'
import {Battery, BatteryWarning} from 'lucide-vue-next'
import {alertThresholds} from '../alertThresholds'
import {isValidEntity, shortEntityLabel} from '../entityQuirks'

const props = defineProps<{
  card: {
    name: string
    room: string
    items: readonly {id: string; name: string; value: string; display: string; battery?: boolean}[]
  }
  online: boolean
  label?: string
}>()

const info = computed(() => {
  if (!props.online) return null
  const short = (name: string) => shortEntityLabel(name, props.card.name, props.card.room)
  const item = props.card.items.find(i =>
    (i.battery || /电池电量|电量$/.test(short(i.name))) &&
    !/(低电量|电量低|报警|告警|开关|阈值)/.test(short(i.name)) &&
    isValidEntity(i)
  )
  const lowFlag = props.card.items.find(i => /电量低|低电量/.test(short(i.name)) && isValidEntity(i))
  if (!item && !lowFlag) return null
  const num = item ? Number.parseFloat(item.value) : NaN
  const pct = Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : null
  const isLithium = item ? /锂|猫眼|充电/.test(short(item.name)) : false
  const lowLimit = isLithium ? alertThresholds.value.lithium : alertThresholds.value.dry
  const low = (pct !== null && pct <= Math.max(lowLimit, 1)) || lowFlag?.value === 'on'
  return {
    pct,
    display: item?.display ?? (low ? '偏低' : '正常'),
    low
  }
})
</script>

<template>
  <section v-if="info" class="cap-card bat-card" :class="{low: info.low}">
    <span class="bat-ring" :class="{low: info.low}">
      <template v-if="info.pct !== null">{{info.pct}}%</template>
      <BatteryWarning v-else-if="info.low" :size="18"/>
      <Battery v-else :size="18"/>
    </span>
    <div class="bat-copy">
      <b>{{label || '电池'}}</b>
      <small>{{info.low ? '电量偏低 · ' : ''}}剩余 {{info.display}}</small>
    </div>
    <div v-if="info.pct !== null" class="bat-bar" aria-hidden="true">
      <i :style="{width: info.pct + '%'}"/>
    </div>
  </section>
</template>

<style scoped>
.bat-card {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.bat-ring {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #e6f4f0;
  color: var(--teal-800);
  font-size: 12.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  flex: none;
}

.bat-ring.low {
  background: var(--warn-bg);
  color: var(--warn-text);
}

.bat-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bat-copy b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.bat-copy small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.bat-card.low .bat-copy small {
  color: var(--warn-text);
}

.bat-bar {
  width: 66px;
  height: 6px;
  border-radius: 999px;
  background: rgba(18, 42, 46, 0.09);
  overflow: hidden;
  flex: none;
}

.bat-bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--teal-600), var(--teal-400));
}

.bat-card.low .bat-bar i {
  background: linear-gradient(90deg, #e59d28, #f2be5c);
}
</style>
