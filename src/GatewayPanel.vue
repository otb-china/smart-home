<script setup lang="ts">
import DeviceRules from './DeviceRules.vue'
import {computed, ref, type Component} from 'vue'
import {ChevronDown, Search, Lightbulb} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {busy, status, miotLink, toggle, type cards} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
type Item = Card['items'][number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

function isValid(i?: Item) {
  return !!i && !!i.value.trim() && !!i.display.trim() && !['unknown', 'unavailable'].includes(i.value)
}

function shortLabel(raw: string) {
  const prefix = props.card.name + ' '
  let s = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if (props.card.room && s.startsWith(props.card.room + ' ')) s = s.slice(props.card.room.length + 1)
  return s.replace(/^\*+\s*/, '').trim() || raw
}

// Gateway health / network status
const heroStatus = computed(() => {
  if (!online.value) return {title: '未连接', sub: '等待中枢恢复连接', tone: 'muted' as const}

  const anyAvailable = props.card.items.some(i => i.value !== 'unavailable')
  if (!anyAvailable && props.card.items.length > 0) {
    return {title: '设备离线', sub: '当前无法连接到网关', tone: 'warn' as const}
  }

  const netSensor = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValid(i) &&
    /(网络状态|连接状态|在线状态|运行状态|中枢状态)/.test(shortLabel(i.name))
  )
  const ipSensor = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValid(i) &&
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(i.value.trim())
  ) ?? props.card.items.find(i =>
    !i.id.startsWith('event.') && isValid(i) &&
    /(?:ip|地址)/i.test(shortLabel(i.name)) &&
    !/mac/i.test(shortLabel(i.name))
  )
  const connTypeSensor = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValid(i) &&
    /(接入方式|联网方式|连接方式|网络类型)/.test(shortLabel(i.name)) &&
    !/密码|开关/.test(shortLabel(i.name))
  ) ?? props.card.items.find(i =>
    !i.id.startsWith('event.') && isValid(i) &&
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

// Indicator light toggles (switch.* / light.*) & selects
const indicatorToggles = computed(() =>
  props.card.items.filter(i =>
    (i.id.startsWith('switch.') || i.id.startsWith('light.')) &&
    i.toggle &&
    /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(shortLabel(i.name) + ' ' + i.id)
  ).map(i => {
    const s = shortLabel(i.name)
    const label = /夜灯/.test(s) ? '夜灯' : '指示灯'
    return {item: i, label}
  })
)

const indicatorSelects = computed(() =>
  props.card.items.filter(i =>
    i.id.startsWith('select.') &&
    i.choices.length > 0 &&
    isValid(i) &&
    /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(shortLabel(i.name) + ' ' + i.id)
  ).map(i => {
    const s = shortLabel(i.name)
    const label = /夜灯/.test(s) ? '夜灯' : '指示灯'
    return {item: i, label}
  })
)

const indicatorStateHint = computed(() => {
  if (indicatorToggles.value.length || indicatorSelects.value.length) return null
  const ro = props.card.items.find(i =>
    !i.id.startsWith('event.') && isValid(i) &&
    /(指示灯|状态灯|夜灯|indicator|led)/i.test(shortLabel(i.name) + ' ' + i.id)
  )
  return ro ? {label: '指示灯', value: ro.display} : null
})

// Collapsible all entities
const entityFilter = ref('')
const filteredItems = computed(() => {
  const q = entityFilter.value.trim().toLowerCase()
  if (!q) return props.card.items
  return props.card.items.filter(i =>
    i.name.toLowerCase().includes(q) || i.display.toLowerCase().includes(q)
  )
})
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box gateway-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="g-head">
          <span class="g-icon">
            <DeviceGlyph kind="gateway" :active="heroStatus.tone === 'good'"/>
          </span>
          <div class="g-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <DeviceRules :card="card"/>
        </div>
      </div>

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

      <!-- Indicator Light Control Card -->
      <section v-if="indicatorToggles.length || indicatorSelects.length" class="g-card">
        <div v-for="entry in indicatorToggles" :key="entry.item.id" class="g-row">
          <span class="g-row-icon" :class="{on: entry.item.value === 'on'}" aria-hidden="true">
            <Lightbulb :size="17" :stroke-width="2"/>
          </span>
          <span class="g-row-label">{{entry.label}}</span>
          <input
            class="g-switch"
            type="checkbox"
            :checked="entry.item.value === 'on'"
            :disabled="locked"
            :aria-label="entry.label"
            @change="toggle(entry.item.id)"
          >
        </div>

        <div v-for="entry in indicatorSelects" :key="entry.item.id" class="g-sel-block">
          <div class="g-sel-head">
            <span class="g-row-icon on" aria-hidden="true">
              <Lightbulb :size="17" :stroke-width="2"/>
            </span>
            <span class="g-row-label">{{entry.label}}</span>
          </div>
          <div class="g-pills">
            <button
              v-for="opt in entry.item.choices"
              :key="opt"
              type="button"
              class="g-pill"
              :class="{active: entry.item.value === opt}"
              :disabled="locked"
              @click="toggle(entry.item.id, opt)"
            >{{opt}}</button>
          </div>
        </div>
      </section>

      <section v-else-if="indicatorStateHint" class="g-card">
        <div class="g-row">
          <span class="g-row-icon" aria-hidden="true">
            <Lightbulb :size="17" :stroke-width="2"/>
          </span>
          <span class="g-row-label">{{indicatorStateHint.label}}</span>
          <b class="g-ro-val">{{indicatorStateHint.value}}</b>
        </div>
      </section>

      <p v-else-if="online" class="g-empty-note">当前 HA 集成未提供指示灯控制开关</p>

      <!-- Slim Collapsible All Raw Entities -->
      <details class="all-entities">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
        <label v-if="card.items.length > 8" class="entity-search" data-no-sheet-dismiss>
          <Search :size="14"/>
          <input v-model="entityFilter" type="search" placeholder="筛选属性名称或状态">
        </label>
        <div class="raw-list">
          <div v-for="i in filteredItems" :key="i.id" class="raw-row">
            <span class="raw-name">{{shortLabel(i.name)}}</span>
            <b class="raw-val">{{i.display}}</b>
          </div>
        </div>
      </details>
    </div>
  </div>
</template>

<style scoped>
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.gateway-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sheet-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

.g-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.g-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.g-meta {
  flex: 1;
  min-width: 0;
}

.g-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.g-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

/* Hero Status Orb */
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

/* Indicator Light Card */
.g-card {
  flex: none;
  border-radius: 18px;
  background: #f5f7f8;
  overflow: hidden;
}

.g-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
}

.g-row + .g-row,
.g-row + .g-sel-block,
.g-sel-block + .g-sel-block {
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.g-row-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: #e7ecef;
  color: var(--ink-secondary);
  flex: none;
  transition: background-color 180ms ease, color 180ms ease;
}

.g-row-icon.on {
  background: #e1f4f0;
  color: var(--teal-700);
}

.g-row-label {
  flex: 1;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.g-ro-val {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.g-switch {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 46px;
  height: 27px;
  margin: 0;
  flex: none;
  border-radius: 999px;
  background: #d5e0e0;
  cursor: pointer;
  transition: background-color 180ms ease;
}

.g-switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 21px;
  height: 21px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.16);
  transition: transform 200ms var(--ease-out);
}

.g-switch:checked {
  background: var(--teal-600);
}

.g-switch:checked::after {
  transform: translateX(19px);
}

.g-switch:disabled {
  opacity: 0.45;
  cursor: default;
}

.g-sel-block {
  padding: 13px 16px;
}

.g-sel-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}

.g-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.g-pill {
  padding: 6px 14px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
}

.g-pill.active {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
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

/* Slim Collapsible Raw Entities */
.all-entities {
  padding: 2px 0 0;
  border-radius: 14px;
  transition: background-color 180ms ease, padding 180ms ease;
}

.all-entities[open] {
  background: #f5f7f8;
  padding: 10px 12px;
}

.all-entities summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
  opacity: 0.78;
  cursor: pointer;
  list-style: none;
}

.all-entities[open] summary {
  justify-content: space-between;
  padding: 0;
  opacity: 1;
}

.all-entities summary::-webkit-details-marker {
  display: none;
}

.all-entities summary svg {
  transition: transform 180ms ease;
}

.all-entities[open] summary svg {
  transform: rotate(180deg);
}

.entity-search {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 10px;
  padding: 7px 11px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-muted);
}

.entity-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  font-size: 12.5px;
  color: var(--ink-primary);
}

.raw-list {
  margin-top: 8px;
}

.raw-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 0;
  font-size: 12.5px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.raw-name {
  color: var(--ink-secondary);
  min-width: 0;
  overflow-wrap: anywhere;
}

.raw-val {
  color: var(--ink-primary);
  font-weight: 600;
  text-align: right;
  flex-shrink: 0;
  max-width: 52%;
  word-break: break-word;
}

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { opacity: 0; transform: translateY(36px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
