<script setup lang="ts">
import {computed, type Component} from 'vue'
import {Lightbulb} from 'lucide-vue-next'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import CapToggleList from './cap/CapToggleList.vue'
import CapModeSelect from './cap/CapModeSelect.vue'
import type {AuxToggleCap, ModeSelectCap} from './capabilities'
import type {DeviceGlyphKind} from './deviceGlyph'
import {isValidEntity, shortEntityLabel} from './entityQuirks'
import {busy, status, miotLink, toggle, type cards} from './home'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

function shortLabel(raw: string) {
  return shortEntityLabel(raw, props.card.name, props.card.room)
}

const heroStatus = computed(() => {
  if (!online.value) return {title: '未连接', sub: '等待中枢恢复连接', tone: 'muted' as const}

  const anyAvailable = props.card.items.some(i => i.value !== 'unavailable')
  if (!anyAvailable && props.card.items.length > 0) {
    return {title: '设备离线', sub: '当前无法连接到网关', tone: 'warn' as const}
  }

  const netSensor = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValidEntity(i) &&
    /(网络状态|连接状态|在线状态|运行状态|中枢状态)/.test(shortLabel(i.name))
  )
  const ipSensor = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValidEntity(i) &&
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(i.value.trim())
  ) ?? props.card.items.find(i =>
    !i.id.startsWith('event.') && isValidEntity(i) &&
    /(?:ip|地址)/i.test(shortLabel(i.name)) &&
    !/mac/i.test(shortLabel(i.name))
  )
  const connTypeSensor = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValidEntity(i) &&
    /(接入方式|联网方式|连接方式|网络类型)/.test(shortLabel(i.name)) &&
    !/密码|开关/.test(shortLabel(i.name))
  ) ?? props.card.items.find(i =>
    !i.id.startsWith('event.') && isValidEntity(i) &&
    /(有线|网线|wifi)/i.test(shortLabel(i.name)) &&
    !/密码|开关/.test(shortLabel(i.name))
  )

  const connLabel = connTypeSensor?.display.trim() || ''
  const ipLabel = ipSensor?.display.trim() || ''
  const subParts: string[] = []
  if (connLabel && ipLabel) subParts.push(`${connLabel} · ${ipLabel}`)
  else if (ipLabel) subParts.push(`局域网 · ${ipLabel}`)
  else if (connLabel) subParts.push(connLabel)
  else if (miotLink.value === 'gateway') subParts.push('本地米家网关通道已连通')
  else if (miotLink.value === 'cloud') subParts.push('当前经米家云端通信')
  else if (props.card.model) subParts.push(props.card.model)

  if (netSensor) {
    const val = netSensor.display
    const isWarn = /离线|断开|异常|差|故障/.test(val)
    return {
      title: isWarn ? val : /开启|正常|在线|良好|已连接/.test(val) ? '网络良好' : val,
      sub: subParts[0] || '运行中',
      tone: isWarn ? 'warn' as const : 'good' as const
    }
  }

  return {
    title: '网络良好',
    sub: subParts[0] || '网关运行正常',
    tone: 'good' as const
  }
})

const indicatorToggles = computed<AuxToggleCap[]>(() =>
  props.card.items
    .filter(i =>
      (i.id.startsWith('switch.') || i.id.startsWith('light.')) &&
      i.toggle &&
      /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(shortLabel(i.name) + ' ' + i.id)
    )
    .map(i => ({
      id: i.id,
      label: /夜灯/.test(shortLabel(i.name)) ? '夜灯' : '指示灯',
      on: online.value && i.value === 'on',
      icon: 'indicator' as const,
      disabled: locked.value,
      run: () => { void toggle(i.id) }
    }))
)

const indicatorSelects = computed<ModeSelectCap[]>(() =>
  props.card.items
    .filter(i =>
      i.id.startsWith('select.') &&
      i.choices.length > 0 &&
      isValidEntity(i) &&
      /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(shortLabel(i.name) + ' ' + i.id)
    )
    .map(i => ({
      id: i.id,
      label: /夜灯/.test(shortLabel(i.name)) ? '夜灯' : '指示灯',
      value: i.value,
      options: i.choices.map(c => ({value: c, label: c})),
      disabled: locked.value,
      choose: val => { void toggle(i.id, val) }
    }))
)

const indicatorStateHint = computed(() => {
  if (indicatorToggles.value.length || indicatorSelects.value.length) return null
  const ro = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValidEntity(i) &&
    /(指示灯|状态灯|夜灯|indicator|led)/i.test(shortLabel(i.name) + ' ' + i.id)
  )
  return ro ? {label: '指示灯', value: ro.display} : null
})
</script>

<template>
  <DeviceSheetShell :card="card" :active="heroStatus.tone === 'good'" sheet-class="gateway-sheet" @close="emit('close')">
    <!-- Status Orb Hero -->
    <section class="g-hero" :class="heroStatus.tone">
      <div class="g-orb-wrap">
        <span class="g-halo" aria-hidden="true"></span>
        <div class="g-orb">
          <strong>{{heroStatus.title}}</strong>
          <small>{{heroStatus.tone === 'good' ? '在线运行' : heroStatus.tone === 'warn' ? '请检查网络' : '离线'}}</small>
        </div>
      </div>
      <p v-if="heroStatus.sub" class="g-sub">{{heroStatus.sub}}</p>
    </section>

    <!-- Indicator Light Controls -->
    <CapToggleList v-if="indicatorToggles.length" :items="indicatorToggles" :disabled="locked"/>
    <CapModeSelect
      v-for="sel in indicatorSelects"
      :key="sel.id"
      :item="sel"
      :disabled="locked"
    />

    <section v-if="!indicatorToggles.length && !indicatorSelects.length && indicatorStateHint" class="cap-card g-ro-card">
      <span class="g-ro-ico" aria-hidden="true"><Lightbulb :size="16" :stroke-width="2"/></span>
      <span class="g-ro-label">{{indicatorStateHint.label}}</span>
      <b class="g-ro-val">{{indicatorStateHint.value}}</b>
    </section>

    <p v-else-if="!indicatorToggles.length && !indicatorSelects.length && online" class="g-empty-note">当前 HA 集成未提供指示灯控制开关</p>

    <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>
  </DeviceSheetShell>
</template>

<style scoped>
.g-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 22px 16px 20px;
  border-radius: 20px;
  background: linear-gradient(180deg, #eff8f6 0%, #f5faf9 100%);
  text-align: center;
}

.g-hero.warn {
  background: linear-gradient(180deg, #fff9ee 0%, #faf7f2 100%);
}

.g-hero.muted {
  background: linear-gradient(180deg, #f3f5f6 0%, #f7f8f9 100%);
}

.g-orb-wrap {
  position: relative;
  width: 164px;
  height: 164px;
  display: grid;
  place-items: center;
}

.g-halo {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(25, 152, 134, 0.24) 0%, rgba(25, 152, 134, 0.08) 65%, transparent 100%);
}

.g-hero.warn .g-halo {
  background: radial-gradient(circle, rgba(229, 157, 40, 0.24) 0%, rgba(229, 157, 40, 0.08) 65%, transparent 100%);
}

.g-hero.muted .g-halo {
  background: radial-gradient(circle, rgba(130, 148, 154, 0.2) 0%, rgba(130, 148, 154, 0.05) 65%, transparent 100%);
}

.g-orb {
  position: relative;
  z-index: 1;
  width: 132px;
  height: 132px;
  border-radius: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: linear-gradient(145deg, #24a892 0%, #178273 100%);
  color: #ffffff;
  box-shadow: 0 10px 24px rgba(23, 130, 115, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}

.g-hero.warn .g-orb {
  background: linear-gradient(145deg, #e7a030 0%, #cf8219 100%);
  box-shadow: 0 10px 24px rgba(207, 130, 25, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}

.g-hero.muted .g-orb {
  background: linear-gradient(145deg, #98a9ae 0%, #7d8f95 100%);
  box-shadow: 0 8px 20px rgba(90, 110, 118, 0.18);
}

.g-orb strong {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 1.2;
}

.g-orb small {
  font-size: 12px;
  opacity: 0.86;
}

.g-sub {
  margin: 14px 0 0;
  font-size: 12.5px;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.g-ro-card {
  flex: none;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px 14px;
  border-radius: 18px;
  background: #f6f8f8;
}

.g-ro-ico {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: rgba(18, 42, 46, 0.06);
  color: var(--ink-muted);
  flex: none;
}

.g-ro-label {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.g-ro-val {
  font-size: 13px;
  color: var(--ink-secondary);
}

.g-empty-note {
  margin: 0;
  padding: 12px 14px;
  border-radius: 14px;
  background: #f5f7f8;
  font-size: 12.5px;
  color: var(--ink-muted);
  text-align: center;
}
</style>
