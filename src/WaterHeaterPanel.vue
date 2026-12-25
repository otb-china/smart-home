<script setup lang="ts">
import {computed, onMounted, ref, watch, type Component} from 'vue'
import {
  X, Power, Minus, Plus, ChevronDown, Search, AlertTriangle,
  Droplets, ShieldCheck, Sparkles, Cloud, Flame, Sun
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {
  busy, status, toggle, setNumberValue, controlWaterHeater,
  hasHaService, setHaierWaterHeaterTemp,
  type cards, type WaterHeaterItem
} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
type Item = Card['items'][number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

function isValid(i?: Item) {
  return !!i && !['unknown', 'unavailable'].includes(i.value)
}

function shortLabel(raw: string) {
  const prefix = props.card.name + ' '
  let s = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if (props.card.room && s.startsWith(props.card.room + ' ')) s = s.slice(props.card.room.length + 1)
  return s.replace(/^\*+\s*/, '').trim() || raw
}

// Primary entities (supports both standard water_heater.* and Haier CES60HD split entities)
const whEntity = computed(() => props.card.items.find((i): i is WaterHeaterItem => !!i.waterHeater))
const powerSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(onoffstatus|开关机状态|电源|总开关)/i.test(i.id + ' ' + i.name))
)
const isOn = computed(() => {
  if (!online.value) return false
  if (whEntity.value) return !['off', 'unavailable', 'unknown'].includes(whEntity.value.waterHeater.mode)
  if (powerSwitch.value) return powerSwitch.value.value === 'on'
  return props.card.active
})

const curTempItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(currenttemperature|当前温度|当前水温)/i.test(i.id + ' ' + i.name))
)
const indoorTempItem = computed(() =>
  props.card.items.find(i => isValid(i) && /(indoortemperature|室内温度)/i.test(i.id + ' ' + i.name))
)
const heatingStatusItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && /(heatingstatus|保温\/加热功能状态|加热状态|工作状态)/i.test(i.id + ' ' + i.name))
)
const oddHeatTimeItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /(oddheattime|剩余加热时间|剩余时间)/i.test(i.id + ' ' + i.name))
)
const sterilizeRemindItem = computed(() =>
  props.card.items.find(i => i.id.startsWith('binary_sensor.') && /(sterilizationremind|抑菌提醒)/i.test(i.id + ' ' + i.name))
)

const currentTemp = computed(() => {
  if (!online.value) return null
  if (whEntity.value?.waterHeater.currentTemp !== null && whEntity.value?.waterHeater.currentTemp !== undefined) {
    return Math.round(whEntity.value.waterHeater.currentTemp)
  }
  if (!curTempItem.value) return null
  const n = Number.parseFloat(curTempItem.value.value)
  return Number.isFinite(n) ? Math.round(n) : null
})

const indoorTemp = computed(() => {
  if (!online.value || !indoorTempItem.value) return null
  const n = Number.parseFloat(indoorTempItem.value.value)
  return Number.isFinite(n) ? Math.round(n) : null
})

const statusWord = computed(() => {
  if (!online.value) return '未连接'
  if (!isOn.value) return '已关机'
  const hs = heatingStatusItem.value && isValid(heatingStatusItem.value) ? heatingStatusItem.value.display : ''
  if (hs) return hs.endsWith('中') ? hs : `${hs}中`
  return whEntity.value ? whEntity.value.display : '运行中'
})
const isHeating = computed(() => isOn.value && /加热/.test(statusWord.value))

const remainMinutes = computed(() => {
  if (!isOn.value || !oddHeatTimeItem.value) return 0
  const n = Number.parseFloat(oddHeatTimeItem.value.value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
})

const needSterilize = computed(() => online.value && sterilizeRemindItem.value?.value === 'on')

// Target temperature (supports writable water_heater / number.*_targettemperature, or read-only sensor.*_targettemperature)
const targetTempNumber = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('number.') && !!i.range && isValid(i) &&
    /(targettemperature|目标温度|设定温度)/i.test(i.id + ' ' + shortLabel(i.name)) &&
    !/(预约|resn|节能|saving|保温|keep)/i.test(i.id + ' ' + shortLabel(i.name))
  )
)
const targetTempSensor = computed(() =>
  props.card.items.find(i =>
    i.id.startsWith('sensor.') && isValid(i) &&
    /(targettemperature|目标温度|设定温度)/i.test(i.id + ' ' + shortLabel(i.name))
  )
)
const cloudSmartSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(cloudsmartstatus|云smart|云智能)/i.test(i.id + ' ' + i.name))
)
const cloudSmartOn = computed(() => cloudSmartSwitch.value?.value === 'on')

const canHaierRawTemp = ref(false)
async function checkHaierRawSupport() {
  if (!online.value || props.card.brandKey !== 'haier' || !props.card.haierDeviceId) {
    canHaierRawTemp.value = false
    return
  }
  canHaierRawTemp.value = await hasHaService('haier', 'send_raw_command')
}

const previewTemp = ref<number | null>(null)
const tempCtrl = computed(() => {
  const wh = whEntity.value
  if (wh && wh.waterHeater.canTargetTemp && wh.waterHeater.targetTemp !== null) {
    return {
      writable: true,
      value: Math.round(wh.waterHeater.targetTemp),
      min: wh.waterHeater.minTemp,
      max: wh.waterHeater.maxTemp,
      step: 1,
      commit: (v: number) => {
        previewTemp.value = null
        void controlWaterHeater(wh.id, 'temperature', Math.max(wh.waterHeater.minTemp, Math.min(wh.waterHeater.maxTemp, v)))
      }
    }
  }
  const num = targetTempNumber.value
  if (num?.range) {
    const r = num.range
    return {
      writable: true,
      value: Math.round(Number(num.value)),
      min: r.min,
      max: r.max,
      step: r.step || 1,
      commit: (v: number) => {
        previewTemp.value = null
        void setNumberValue(num.id, Math.max(r.min, Math.min(r.max, v)))
      }
    }
  }
  if (targetTempSensor.value) {
    const n = Number.parseFloat(targetTempSensor.value.value)
    if (Number.isFinite(n)) {
      const canRaw = canHaierRawTemp.value && !!props.card.haierDeviceId
      return {
        writable: canRaw,
        value: Math.round(n),
        min: 35,
        max: 80,
        step: 1,
        commit: (v: number) => {
          previewTemp.value = null
          if (!canRaw) return
          const clamped = Math.max(35, Math.min(80, Math.round(v)))
          void setHaierWaterHeaterTemp(props.card.id, clamped)
        }
      }
    }
  }
  return null
})

const liveTargetTemp = computed(() => previewTemp.value ?? tempCtrl.value?.value ?? 60)
const tempRatio = computed(() => {
  const t = tempCtrl.value
  if (!t || t.max <= t.min) return 0
  return Math.max(0, Math.min(1, (liveTargetTemp.value - t.min) / (t.max - t.min)))
})

// Single/Dual tank heating mode (select.*_heatingmode) & Screen brightness (select.*_brightnesslevel)
const heatingModeSelect = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(heatingmode|加热模式|单双胆)/i.test(i.id + ' ' + i.name))
)
const brightnessSelect = computed(() =>
  props.card.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(brightnesslevel|亮度等级|亮度调节)/i.test(i.id + ' ' + i.name))
)

function shortModeOption(opt: string) {
  const map: Record<string, string> = {
    未设置: '关闭',
    半胆加热: '半胆',
    整胆加热: '整胆',
    增容: '增容'
  }
  return map[opt] ?? opt
}

// Focused core switches requested by user: 超大水量, 水量提升, 手动抑菌, 云智能
interface CoreToggle {
  id: string
  kind: 'expansion' | 'boost' | 'sterilize' | 'cloud'
  title: string
  sub: string
  on: boolean
}

const coreToggles = computed<CoreToggle[]>(() => {
  const list: CoreToggle[] = []
  const pick = (re: RegExp) =>
    props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && re.test(i.id + ' ' + i.name))

  const exp = pick(/(dynamicexpansionstatus|动态增容|超大水量)/i)
  if (exp) list.push({id: exp.id, kind: 'expansion', title: '超大水量', sub: '动态增容 · 延长热水量', on: exp.value === 'on'})

  const boost = pick(/(manual3dstatus|手动3D|水量提升)/i)
  if (boost) list.push({id: boost.id, kind: 'boost', title: '水量提升', sub: '3D 速热 · 快速出热水', on: boost.value === 'on'})

  const ster = pick(/(sterilizationstatus|抑菌模式|手动抑菌)/i)
  if (ster && !/auto/i.test(ster.id)) {
    list.push({id: ster.id, kind: 'sterilize', title: '手动抑菌', sub: '开启后高温杀菌一次', on: ster.value === 'on'})
  }

  if (cloudSmartSwitch.value) {
    list.push({id: cloudSmartSwitch.value.id, kind: 'cloud', title: '云智能', sub: '智能学习用水习惯节能控温', on: cloudSmartSwitch.value.value === 'on'})
  }
  return list
})

function togglePower() {
  if (locked.value) return
  if (whEntity.value?.waterHeater.canPower) {
    void controlWaterHeater(whEntity.value.id, isOn.value ? 'turn_off' : 'turn_on')
  } else if (powerSwitch.value) {
    void toggle(powerSwitch.value.id)
  }
}

onMounted(() => { void checkHaierRawSupport() })
watch([() => props.card.id, online], ([id, isOnline], [prevId]) => {
  if (id !== prevId) canHaierRawTemp.value = false
  if (isOnline) void checkHaierRawSupport()
})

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
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box wh-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="w-head">
          <span class="w-icon">
            <DeviceGlyph kind="water_heater" :active="isOn"/>
          </span>
          <div class="w-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭电热水器面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Compact Temperature & Power Hero -->
      <section class="w-hero" :class="{heating: isHeating, off: !isOn}">
        <div class="w-hero-main">
          <div class="w-temp-block">
            <div class="w-temp-line">
              <strong>{{currentTemp !== null ? currentTemp : '—'}}</strong>
              <span v-if="currentTemp !== null">°C</span>
            </div>
            <div class="w-sub-meta">
              <span class="w-state-pill" :class="{heating: isHeating, on: isOn}">{{statusWord}}</span>
              <span v-if="indoorTemp !== null" class="w-indoor">室内 {{indoorTemp}}°C</span>
              <span v-if="remainMinutes > 0" class="w-indoor">剩余 {{remainMinutes}}分钟</span>
            </div>
          </div>

          <button
            v-if="powerSwitch || whEntity?.waterHeater.canPower"
            type="button"
            class="hero-power"
            :class="{on: isOn}"
            :disabled="locked"
            :aria-label="isOn ? '关闭电热水器' : '开启电热水器'"
            :aria-pressed="isOn"
            @click="togglePower"
          >
            <Power :size="20" :stroke-width="2.2"/>
          </button>
        </div>

        <p v-if="needSterilize" class="w-warn">
          <AlertTriangle :size="13"/>
          <span>建议开启一次手动抑菌，保持水质洁净</span>
        </p>
      </section>

      <!-- Target Temperature Card -->
      <section v-if="tempCtrl" class="w-card">
        <div class="ctrl-head">
          <div class="ctrl-title">
            <span>调温</span>
            <span class="sep">|</span>
            <b>{{liveTargetTemp}}°C</b>
          </div>
          <template v-if="tempCtrl.writable">
            <span v-if="cloudSmartOn" class="lock-note">云智能开启后不可调</span>
            <div v-else class="step-btns">
              <button
                type="button"
                class="step-btn"
                :disabled="locked || !isOn || liveTargetTemp <= tempCtrl.min"
                aria-label="降低目标温度"
                @click="tempCtrl.commit(liveTargetTemp - tempCtrl.step)"
              ><Minus :size="13"/></button>
              <button
                type="button"
                class="step-btn"
                :disabled="locked || !isOn || liveTargetTemp >= tempCtrl.max"
                aria-label="升高目标温度"
                @click="tempCtrl.commit(liveTargetTemp + tempCtrl.step)"
              ><Plus :size="13"/></button>
            </div>
          </template>
          <span v-else class="lock-note">当前 HA 集成仅只读</span>
        </div>

        <div v-if="tempCtrl.writable" class="slider-wrap" data-no-sheet-dismiss>
          <div class="pill-slider" :class="{disabled: locked || !isOn || cloudSmartOn}">
            <div class="pill-track" :style="{'--ratio': String(tempRatio)}">
              <div class="pill-fill"></div>
              <span class="bound left">{{tempCtrl.min}}°C</span>
              <span class="bound right">{{tempCtrl.max}}°C</span>
              <div class="pill-thumb"></div>
            </div>
            <input
              class="pill-native"
              type="range"
              :min="tempCtrl.min"
              :max="tempCtrl.max"
              :step="tempCtrl.step"
              :value="liveTargetTemp"
              :disabled="locked || !isOn || cloudSmartOn"
              aria-label="目标温度"
              @input="previewTemp = Number(($event.target as HTMLInputElement).value)"
              @change="tempCtrl.commit(Number(($event.target as HTMLInputElement).value))"
            >
          </div>
        </div>
      </section>

      <!-- Modes & Core Toggles Card -->
      <section v-if="heatingModeSelect || brightnessSelect || coreToggles.length" class="w-card controls-card">
        <div v-if="heatingModeSelect" class="seg-block">
          <div class="seg-head">
            <span class="seg-label"><Flame :size="14"/>单双胆 / 加热模式</span>
            <b>{{shortModeOption(heatingModeSelect.value)}}</b>
          </div>
          <div class="seg-bar" :style="{gridTemplateColumns: `repeat(${heatingModeSelect.choices.length}, minmax(0, 1fr))`}">
            <button
              v-for="opt in heatingModeSelect.choices"
              :key="opt"
              type="button"
              class="seg-btn"
              :class="{active: heatingModeSelect.value === opt}"
              :disabled="locked || !isOn"
              @click="toggle(heatingModeSelect.id, opt)"
            >{{shortModeOption(opt)}}</button>
          </div>
        </div>

        <div v-if="brightnessSelect" class="seg-block">
          <div class="seg-head">
            <span class="seg-label"><Sun :size="14"/>亮度调节</span>
            <b>{{brightnessSelect.value}}</b>
          </div>
          <div class="seg-bar" :style="{gridTemplateColumns: `repeat(${brightnessSelect.choices.length}, minmax(0, 1fr))`}">
            <button
              v-for="opt in brightnessSelect.choices"
              :key="opt"
              type="button"
              class="seg-btn"
              :class="{active: brightnessSelect.value === opt}"
              :disabled="locked"
              @click="toggle(brightnessSelect.id, opt)"
            >{{opt}}</button>
          </div>
        </div>

        <div v-if="coreToggles.length" class="toggle-list">
          <label
            v-for="t in coreToggles"
            :key="t.id"
            class="toggle-row"
            :class="{disabled: locked}"
          >
            <span class="t-icon" :class="[t.kind, {on: t.on}]" aria-hidden="true">
              <Droplets v-if="t.kind === 'expansion'" :size="16"/>
              <Sparkles v-else-if="t.kind === 'boost'" :size="16"/>
              <ShieldCheck v-else-if="t.kind === 'sterilize'" :size="16"/>
              <Cloud v-else :size="16"/>
            </span>
            <div class="t-copy">
              <b>{{t.title}}</b>
              <small>{{t.sub}}</small>
            </div>
            <span class="switch-wrap">
              <input
                class="switch-input"
                type="checkbox"
                :checked="t.on"
                :disabled="locked"
                @change="toggle(t.id)"
              >
            </span>
          </label>
        </div>
      </section>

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
  z-index: 30;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.wh-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(20px + env(safe-area-inset-bottom));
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

.w-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.w-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.w-meta {
  flex: 1;
  min-width: 0;
}

.w-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.w-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

.sheet-close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f2f3f5;
  color: var(--ink-secondary);
  flex: none;
}

/* Warm Compact Hero */
.w-hero {
  flex: none;
  padding: 15px 16px;
  border-radius: 18px;
  background: linear-gradient(135deg, #fbf4ea 0%, #f5eadb 100%);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.w-hero.heating {
  background: linear-gradient(135deg, #fff3e4 0%, #fce3c6 100%);
}

.w-hero.off {
  background: linear-gradient(135deg, #f3f6f7 0%, #eceff2 100%);
}

.w-hero-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.w-temp-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.w-temp-line {
  display: inline-flex;
  align-items: flex-start;
  gap: 2px;
  color: #b4661d;
  font-variant-numeric: tabular-nums;
}

.w-hero.heating .w-temp-line {
  color: #d66816;
}

.w-hero.off .w-temp-line {
  color: var(--ink-muted);
}

.w-temp-line strong {
  font-size: 40px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
}

.w-temp-line span {
  font-size: 16px;
  font-weight: 600;
  margin-top: 4px;
}

.w-sub-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.w-state-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.w-state-pill.on {
  color: #a96018;
}

.w-state-pill.heating {
  background: #fde4c8;
  color: #c65810;
}

.w-indoor {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}

.hero-power {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  color: var(--ink-secondary);
  box-shadow: 0 2px 8px rgba(15, 28, 36, 0.08);
  flex: none;
  transition: transform 140ms var(--ease-out), background 180ms ease, color 180ms ease;
}

.hero-power:active:not(:disabled) {
  transform: scale(0.92);
}

.hero-power.on {
  background: linear-gradient(135deg, #d9822b, #e8a14b);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(217, 130, 43, 0.3);
}

.w-warn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 0;
  padding: 5px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.78);
  color: #b86614;
  font-size: 12px;
  font-weight: 500;
}

/* Shared Cards */
.w-card {
  flex: none;
  padding: 13px 14px;
  border-radius: 18px;
  background: #f5f7f8;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ctrl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ctrl-title {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.ctrl-title .sep {
  color: #cdd5d9;
  font-weight: 400;
}

.ctrl-title b {
  color: #c46f1d;
  font-variant-numeric: tabular-nums;
}

.lock-note {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.step-btns {
  display: inline-flex;
  gap: 6px;
}

.step-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 28, 36, 0.08);
}

.step-btn:disabled {
  opacity: 0.4;
}

/* Slider */
.pill-slider {
  position: relative;
  height: 32px;
  display: flex;
  align-items: center;
}

.pill-slider.disabled {
  opacity: 0.48;
}

.pill-track {
  position: relative;
  width: 100%;
  height: 32px;
  border-radius: 999px;
  background: #e6ecef;
  overflow: hidden;
  --ratio: 0.5;
}

.pill-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: calc(32px + (100% - 32px) * var(--ratio));
  border-radius: 999px;
  background: linear-gradient(90deg, #df8b36, #f0ad5e);
}

.bound {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  z-index: 1;
}

.bound.left {
  left: 11px;
  color: rgba(255, 255, 255, 0.9);
}

.bound.right {
  right: 11px;
  color: var(--ink-muted);
}

.pill-thumb {
  position: absolute;
  top: 3px;
  left: calc(3px + (100% - 32px) * var(--ratio));
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.16);
  z-index: 2;
  pointer-events: none;
}

.pill-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
  margin: 0;
  z-index: 3;
}

/* Segmented Selectors */
.controls-card {
  gap: 12px;
}

.seg-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.seg-block + .seg-block {
  padding-top: 10px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.seg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
}

.seg-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  color: var(--ink-primary);
}

.seg-label svg {
  color: #c87b29;
}

.seg-head b {
  font-size: 12.5px;
  font-weight: 600;
  color: #b86c1e;
}

.seg-bar {
  display: grid;
  gap: 5px;
  padding: 3px;
  border-radius: 12px;
  background: #e9eef0;
}

.seg-btn {
  height: 32px;
  border-radius: 9px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
  transition: background-color 160ms ease, color 160ms ease, box-shadow 160ms ease;
}

.seg-btn.active {
  background: #ffffff;
  color: #b86819;
  box-shadow: 0 1px 4px rgba(15, 28, 36, 0.08);
}

.seg-btn:disabled {
  opacity: 0.45;
}

/* Core Toggles */
.toggle-list {
  display: flex;
  flex-direction: column;
  padding-top: 2px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.toggle-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 9px 0;
  border-top: 1px solid rgba(20, 56, 60, 0.05);
  cursor: pointer;
}

.toggle-row:first-child {
  border-top: 0;
  padding-top: 8px;
}

.toggle-row:last-child {
  padding-bottom: 2px;
}

.toggle-row.disabled {
  opacity: 0.5;
  cursor: default;
}

.t-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: #ffffff;
  color: #6b7a82;
  flex: none;
}

.t-icon.on {
  background: #fcebd5;
  color: #c86d19;
}

.t-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.t-copy b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.t-copy small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.switch-wrap {
  position: relative;
  display: inline-block;
  width: 44px;
  height: 25px;
  flex: none;
}

.switch-input {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: #d3dce0;
  position: relative;
  cursor: pointer;
  transition: background-color 180ms ease;
  margin: 0;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  transition: transform 180ms var(--ease-out);
}

.switch-input:checked {
  background: #d9822b;
}

.switch-input:checked::after {
  transform: translateX(19px);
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
