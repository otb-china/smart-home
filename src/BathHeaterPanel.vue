<script setup lang="ts">
import {computed, ref, type Component} from 'vue'
import {
  X, Power, Flame, Droplets, Fan, Wind, Sparkles, Lightbulb, Moon,
  Minus, Plus, ChevronDown, AlertTriangle
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {
  busy, status, toggle, setNumberValue, controlClimate,
  type cards, type ClimateItem, type LightItem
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
  return s.replace(/^\*+\s*/, '').replace(/^扩展\s+/, '').trim() || raw
}

const hvacModeMap: Record<string, string> = {
  off: '已关闭',
  heat: '暖风',
  dry: '干燥',
  fan_only: '换气',
  auto: '恒温暖',
  heat_cool: '恒温暖',
  cool: '吹风'
}

function modeText(raw: string) {
  const key = raw.toLowerCase().replace(/[\s-]+/g, '_')
  return hvacModeMap[key] ?? raw
}

const climateItem = computed(() => props.card.items.find((i): i is ClimateItem => !!i.climate))
const mainLight = computed(() =>
  props.card.items.find((i): i is LightItem => !!i.light) ??
  props.card.items.find(i => (i.id.startsWith('light.') || i.id.startsWith('switch.')) && i.toggle && /(^灯$|照明|主灯)/.test(shortLabel(i.name)))
)
const nightLight = computed(() =>
  props.card.items.find(i =>
    i.id !== mainLight.value?.id &&
    (i.id.startsWith('switch.') || i.id.startsWith('light.')) &&
    i.toggle &&
    /小夜灯|夜灯/.test(shortLabel(i.name))
  )
)

const climateOn = computed(() =>
  !!climateItem.value && !['off', 'unavailable', 'unknown'].includes(climateItem.value.climate.hvacMode)
)

// Core heating / ventilation / drying mode tiles
interface ModeTile {
  key: string
  label: string
  icon: 'heat' | 'dry' | 'fan' | 'vent' | 'spark'
  tone: 'warm' | 'cool' | 'teal'
  active: boolean
  run: () => void
}

function classifyMode(label: string, raw: string): {icon: ModeTile['icon'], tone: ModeTile['tone']} {
  const s = (label + ' ' + raw).toLowerCase()
  if (/暖|制热|恒温|heat|warm/.test(s)) return {icon: 'heat', tone: 'warm'}
  if (/干燥|除湿|烘干|dry/.test(s)) return {icon: 'dry', tone: 'warm'}
  if (/换气|排风|vent/.test(s)) return {icon: 'vent', tone: 'teal'}
  if (/吹风|送风|自然风|fan|cool/.test(s)) return {icon: 'fan', tone: 'cool'}
  return {icon: 'spark', tone: 'teal'}
}

const modeTiles = computed<ModeTile[]>(() => {
  const cli = climateItem.value
  if (!cli) return []
  const c = cli.climate
  const tiles: ModeTile[] = []
  const seen = new Set<string>()

  const turnOffClimate = () => {
    if (c.hvacModes.includes('off')) void controlClimate(cli.id, 'hvac_mode', 'off')
    else if (c.canTurnOff) void controlClimate(cli.id, 'turn_off')
  }

  // If climate exposes meaningful presetModes (like 恒温暖 / 干燥 / 吹风 / 换气 / 除臭), use them as primary modes
  // when hvac_modes is only ['auto', 'off'] (like AUPU aupu.bhf_light.s01md2).
  const usefulPresets = c.presetModes.filter(p => !/^(none|off|关闭|无|待机|空闲|idle|standby)$/i.test(p.trim()))
  const activeHvac = c.hvacMode
  const presetOrder = ['恒温暖', 'AI恒温暖', '暖风', '干燥', '吹风', '换气', '除臭']
  const sortedPresets = [...usefulPresets].sort((a, b) => {
    const ia = presetOrder.indexOf(a)
    const ib = presetOrder.indexOf(b)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return 0
  })

  if (sortedPresets.length) {
    for (const p of sortedPresets) {
      const label = modeText(p)
      if (seen.has(label)) continue
      seen.add(label)
      const visual = classifyMode(label, p)
      const active = climateOn.value && c.presetMode === p
      tiles.push({
        key: 'preset:' + p,
        label,
        icon: visual.icon,
        tone: visual.tone,
        active,
        run: () => {
          if (active) turnOffClimate()
          else void controlClimate(cli.id, 'preset_mode', p)
        }
      })
    }
  }

  for (const m of c.hvacModes) {
    if (m === 'off') continue
    // Skip generic 'auto' when preset_modes already expose concrete operating modes
    if (m === 'auto' && sortedPresets.length) continue
    const label = modeText(m)
    if (seen.has(label)) continue
    seen.add(label)
    const visual = classifyMode(label, m)
    const active = activeHvac === m
    tiles.push({
      key: 'hvac:' + m,
      label,
      icon: visual.icon,
      tone: visual.tone,
      active,
      run: () => {
        if (active) turnOffClimate()
        else void controlClimate(cli.id, 'hvac_mode', m)
      }
    })
  }

  return tiles
})

// Target temperature slider (only if climate exposes target temperature)
const previewTemp = ref<number | null>(null)
const tempCtrl = computed(() => {
  const cli = climateItem.value
  if (!cli || !cli.climate.canTargetTemp || cli.climate.targetTemp === null) return null
  const c = cli.climate
  return {
    id: cli.id,
    value: c.targetTemp,
    min: c.minTemp,
    max: c.maxTemp,
    step: c.step,
    commit: (val: number) => {
      previewTemp.value = null
      const clamped = Math.max(c.minTemp, Math.min(c.maxTemp, val))
      void controlClimate(cli.id, 'temperature', clamped)
    }
  }
})

const liveTemp = computed(() => previewTemp.value ?? tempCtrl.value?.value ?? 35)
const tempRatio = computed(() => {
  const t = tempCtrl.value
  if (!t || t.max <= t.min) return 0
  return Math.max(0, Math.min(1, (liveTemp.value - t.min) / (t.max - t.min)))
})

// Gear controls (e.g. 换气档位 / 吹风档位 from select/number, or climate.fanModes)
interface GearGroup {
  id: string
  title: string
  currentLabel: string
  options: {key: string, label: string, active: boolean}[]
  pick: (key: string) => void
}

const gearGroups = computed<GearGroup[]>(() => {
  const groups: GearGroup[] = []
  const cli = climateItem.value
  if (cli && cli.climate.fanModes.length) {
    const cur = cli.climate.fanMode ?? ''
    const fmt = (v: string) => {
      const m = v.trim().match(/^(?:level[\s_-]*|档位)?(\d+)$/i)
      return m ? `${m[1]}档` : v
    }
    groups.push({
      id: cli.id + ':fan',
      title: '吹风档位',
      currentLabel: cur ? fmt(cur) : '—',
      options: cli.climate.fanModes.map(fm => ({
        key: fm,
        label: fmt(fm),
        active: cur === fm
      })),
      pick: (k) => { void controlClimate(cli.id, 'fan_mode', k) }
    })
  }
  for (const item of props.card.items) {
    const label = shortLabel(item.name)
    if (!/(换气档位|吹风档位|暖风档位|风速档位|风量档位|档位|挡位)/.test(label)) continue
    if (!isValid(item)) continue
    if (item.id.startsWith('select.') && item.choices.length > 0) {
      const fmt = (v: string) => /^\d+$/.test(v.trim()) ? `${v.trim()}档` : v
      groups.push({
        id: item.id,
        title: label,
        currentLabel: fmt(item.value),
        options: item.choices.map(opt => ({
          key: opt,
          label: fmt(opt),
          active: item.value === opt
        })),
        pick: (k) => { void toggle(item.id, k) }
      })
    } else if (item.id.startsWith('number.') && item.range) {
      const r = item.range
      const count = Math.round((r.max - r.min) / r.step)
      if (count >= 1 && count <= 6) {
        const cur = Number(item.value)
        const opts: GearGroup['options'] = []
        for (let idx = 0; idx <= count; idx++) {
          const val = Number((r.min + idx * r.step).toFixed(4))
          opts.push({
            key: String(val),
            label: !r.unit || r.unit === '档' ? `${val}档` : `${val}${r.unit}`,
            active: cur === val
          })
        }
        groups.push({
          id: item.id,
          title: label,
          currentLabel: opts.find(o => o.active)?.label ?? item.display,
          options: opts,
          pick: (k) => { void setNumberValue(item.id, Number(k)) }
        })
      }
    }
  }
  return groups
})

// Hero status & secondary info
const remainTime = computed(() => {
  if (!online.value) return ''
  const item = props.card.items.find(i => i.id.startsWith('sensor.') && isValid(i) && /剩余时间|剩余时长/.test(shortLabel(i.name)))
  if (!item) return ''
  const num = Number.parseFloat(item.value)
  if (Number.isFinite(num) && num <= 0) return ''
  return item.display
})

const faultText = computed(() => {
  if (!online.value) return ''
  const item = props.card.items.find(i => !i.id.startsWith('event.') && isValid(i) && /故障|异常/.test(shortLabel(i.name)))
  if (!item) return ''
  const val = item.display.trim()
  if (/^(无故障|正常|无|0|none|ok|no.?fault)$/i.test(val)) return ''
  return val
})

const heroState = computed(() => {
  if (!online.value) return {word: '未连接', tone: 'off' as const}
  const activeTile = modeTiles.value.find(t => t.active)
  if (activeTile) {
    return {
      word: activeTile.label.endsWith('中') ? activeTile.label : `${activeTile.label}中`,
      tone: activeTile.tone
    }
  }
  if (climateOn.value && climateItem.value) {
    const w = modeText(climateItem.value.climate.hvacMode)
    return {word: w, tone: 'warm' as const}
  }
  if (mainLight.value?.value === 'on') return {word: '照明已开', tone: 'light' as const}
  if (nightLight.value?.value === 'on') return {word: '夜灯已开', tone: 'light' as const}
  return {word: '已关闭', tone: 'off' as const}
})

function turnOffClimate() {
  const cli = climateItem.value
  if (!cli || locked.value) return
  if (cli.climate.hvacModes.includes('off')) void controlClimate(cli.id, 'hvac_mode', 'off')
  else if (cli.climate.canTurnOff) void controlClimate(cli.id, 'turn_off')
}

const showRaw = ref(false)
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box bh-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="bh-head">
          <span class="bh-icon">
            <DeviceGlyph :kind="card.glyph" :active="card.active"/>
          </span>
          <div class="bh-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭浴霸面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Hero Status -->
      <section class="bh-hero" :class="heroState.tone">
        <div class="bh-status-word">{{heroState.word}}</div>
        <div class="bh-pills">
          <span v-if="online && climateItem?.climate.currentTemp !== null && climateItem?.climate.currentTemp !== undefined" class="bh-pill">
            室温 {{climateItem.climate.currentTemp}}°C
          </span>
          <span v-if="online && climateOn && tempCtrl" class="bh-pill">
            目标 {{liveTemp}}°C
          </span>
          <span v-if="remainTime" class="bh-pill">
            剩余 {{remainTime}}
          </span>
        </div>
        <p v-if="faultText" class="bh-fault">
          <AlertTriangle :size="14"/>
          <span>{{faultText}}</span>
        </p>
      </section>

      <!-- Wind / Heat Modes -->
      <section v-if="modeTiles.length" class="bh-card">
        <div class="bh-section-head">
          <span>风暖模式</span>
          <button
            v-if="climateOn"
            type="button"
            class="bh-off-chip"
            :disabled="locked"
            @click="turnOffClimate"
          >
            <Power :size="13" :stroke-width="2.3"/>
            <span>关闭风暖</span>
          </button>
        </div>
        <div class="bh-mode-grid" :style="{gridTemplateColumns: `repeat(${Math.min(4, modeTiles.length)}, minmax(0, 1fr))`}">
          <button
            v-for="m in modeTiles"
            :key="m.key"
            type="button"
            class="bh-mode-btn"
            :class="[m.tone, {active: m.active}]"
            :disabled="locked"
            @click="m.run()"
          >
            <span class="bh-mode-tile">
              <Flame v-if="m.icon === 'heat'" :size="21" :stroke-width="2"/>
              <Droplets v-else-if="m.icon === 'dry'" :size="21" :stroke-width="2"/>
              <Wind v-else-if="m.icon === 'vent'" :size="21" :stroke-width="2"/>
              <Fan v-else-if="m.icon === 'fan'" :size="21" :stroke-width="2"/>
              <Sparkles v-else :size="20" :stroke-width="2"/>
            </span>
            <span>{{m.label}}</span>
          </button>
        </div>
      </section>

      <!-- Lighting & Night Light -->
      <section v-if="mainLight || nightLight" class="bh-card">
        <div class="bh-light-grid" :class="{single: !mainLight || !nightLight}">
          <button
            v-if="mainLight"
            type="button"
            class="bh-light-btn"
            :class="{on: mainLight.value === 'on'}"
            :disabled="locked || mainLight.powerBusy"
            @click="toggle(mainLight.id)"
          >
            <span class="bh-light-icon"><Lightbulb :size="19" :fill="mainLight.value === 'on' ? 'currentColor' : 'none'" :stroke-width="2"/></span>
            <span class="bh-light-copy">
              <b>灯光</b>
              <small>{{mainLight.value === 'on' ? '已开启' : '已关闭'}}</small>
            </span>
          </button>

          <button
            v-if="nightLight"
            type="button"
            class="bh-light-btn"
            :class="{on: nightLight.value === 'on'}"
            :disabled="locked || nightLight.powerBusy"
            @click="toggle(nightLight.id)"
          >
            <span class="bh-light-icon"><Moon :size="19" :fill="nightLight.value === 'on' ? 'currentColor' : 'none'" :stroke-width="2"/></span>
            <span class="bh-light-copy">
              <b>小夜灯</b>
              <small>{{nightLight.value === 'on' ? '已开启' : '已关闭'}}</small>
            </span>
          </button>
        </div>
      </section>

      <!-- Target Temperature Slider -->
      <section v-if="tempCtrl" class="bh-card">
        <div class="bh-temp-head">
          <div class="bh-temp-title">
            <span>温度调节</span>
            <span class="bh-sep">|</span>
            <b>{{liveTemp}}°C</b>
          </div>
          <div class="bh-temp-btns">
            <button
              type="button"
              class="temp-mini-btn"
              :disabled="locked || liveTemp <= tempCtrl.min"
              aria-label="降低目标温度"
              @click="tempCtrl.commit(liveTemp - tempCtrl.step)"
            ><Minus :size="15"/></button>
            <button
              type="button"
              class="temp-mini-btn"
              :disabled="locked || liveTemp >= tempCtrl.max"
              aria-label="升高目标温度"
              @click="tempCtrl.commit(liveTemp + tempCtrl.step)"
            ><Plus :size="15"/></button>
          </div>
        </div>
        <div class="bh-slider-wrap" data-no-sheet-dismiss>
          <div class="bh-pill-slider" :class="{disabled: locked, off: !climateOn}">
            <div class="bh-pill-track" :style="{'--ratio': String(tempRatio)}">
              <div class="bh-pill-fill"></div>
              <span class="bh-bound left">{{tempCtrl.min}}</span>
              <span class="bh-bound right">{{tempCtrl.max}}</span>
              <div class="bh-pill-thumb"></div>
            </div>
            <input
              class="pill-native"
              type="range"
              :min="tempCtrl.min"
              :max="tempCtrl.max"
              :step="tempCtrl.step"
              :value="liveTemp"
              :disabled="locked"
              aria-label="目标温度"
              @input="previewTemp = Number(($event.target as HTMLInputElement).value)"
              @change="tempCtrl.commit(Number(($event.target as HTMLInputElement).value))"
            >
          </div>
        </div>
      </section>

      <!-- Gear Selectors (e.g. 换气档位 / 吹风档位) -->
      <section v-for="g in gearGroups" :key="g.id" class="bh-card">
        <div class="bh-temp-title" style="margin-bottom: 11px;">
          <span>{{g.title}}</span>
          <span class="bh-sep">|</span>
          <b>{{g.currentLabel}}</b>
        </div>
        <div class="bh-gear-bar" :style="{gridTemplateColumns: `repeat(${g.options.length}, minmax(0, 1fr))`}">
          <button
            v-for="opt in g.options"
            :key="opt.key"
            type="button"
            class="bh-gear-btn"
            :class="{active: opt.active}"
            :disabled="locked"
            @click="g.pick(opt.key)"
          >{{opt.label}}</button>
        </div>
      </section>

      <!-- Slim Collapsible All Raw Entities -->
      <details class="all-entities" :open="showRaw" @toggle="showRaw = ($event.target as HTMLDetailsElement).open">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
        <div class="raw-list">
          <div v-for="i in card.items" :key="i.id" class="raw-row">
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

.bh-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 11px;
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

.bh-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.bh-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.bh-meta {
  flex: 1;
  min-width: 0;
}

.bh-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.bh-meta small {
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

/* Hero */
.bh-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 22px 16px 18px;
  border-radius: 20px;
  background: linear-gradient(180deg, #f3f6f7 0%, #edf2f4 100%);
  text-align: center;
}

.bh-hero.warm {
  background: linear-gradient(180deg, #fff6ec 0%, #faf5f0 100%);
}

.bh-hero.light {
  background: linear-gradient(180deg, #fffaf0 0%, #faf8f2 100%);
}

.bh-hero.teal,
.bh-hero.cool {
  background: linear-gradient(180deg, #effaf7 0%, #f3f8f8 100%);
}

.bh-status-word {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--ink-muted);
}

.bh-hero.warm .bh-status-word {
  color: #d67428;
}

.bh-hero.light .bh-status-word {
  color: #c28016;
}

.bh-hero.teal .bh-status-word,
.bh-hero.cool .bh-status-word {
  color: var(--teal-800);
}

.bh-pills {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
  margin-top: 10px;
}

.bh-pills:empty {
  display: none;
}

.bh-pill {
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.bh-fault {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 10px 0 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--danger-bg);
  color: var(--danger-text);
  font-size: 12px;
  font-weight: 600;
}

/* Cards */
.bh-card {
  flex: none;
  padding: 14px 15px;
  border-radius: 18px;
  background: #f5f7f8;
}

.bh-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.bh-off-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #fdece8;
  color: #c84b31;
  font-size: 12px;
  font-weight: 600;
}

.bh-mode-grid {
  display: grid;
  gap: 10px;
}

.bh-mode-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 2px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
}

.bh-mode-tile {
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  border-radius: 15px;
  background: #e8edf0;
  color: #5b6870;
  transition: transform 140ms var(--ease-out), background 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.bh-mode-btn:active:not(:disabled) .bh-mode-tile {
  transform: scale(0.92);
}

.bh-mode-btn.active.warm {
  color: #c8671c;
  font-weight: 600;
}

.bh-mode-btn.active.warm .bh-mode-tile {
  background: linear-gradient(135deg, #eb863c, #f4a456);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(235, 134, 60, 0.28);
}

.bh-mode-btn.active.teal,
.bh-mode-btn.active.cool {
  color: var(--teal-800);
  font-weight: 600;
}

.bh-mode-btn.active.teal .bh-mode-tile,
.bh-mode-btn.active.cool .bh-mode-tile {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(23, 142, 121, 0.24);
}

/* Light Buttons */
.bh-light-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
}

.bh-light-grid.single {
  grid-template-columns: 1fr;
}

.bh-light-btn {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 12px;
  border-radius: 14px;
  background: #ffffff;
  text-align: left;
  transition: transform 140ms var(--ease-out), background-color 180ms ease, box-shadow 180ms ease;
}

.bh-light-btn:active:not(:disabled) {
  transform: scale(0.97);
}

.bh-light-btn.on {
  background: linear-gradient(135deg, #fffaf0, #fdf2d6);
  box-shadow: inset 0 0 0 1px rgba(229, 157, 40, 0.24);
}

.bh-light-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: #eff2f4;
  color: #647178;
  flex: none;
}

.bh-light-btn.on .bh-light-icon {
  background: linear-gradient(135deg, #e59d28, #f0b84b);
  color: #ffffff;
  box-shadow: 0 3px 9px rgba(229, 157, 40, 0.25);
}

.bh-light-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.bh-light-copy b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.bh-light-copy small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.bh-light-btn.on .bh-light-copy small {
  color: #b57314;
  font-weight: 500;
}

/* Temperature Slider */
.bh-temp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.bh-temp-title {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.bh-sep {
  color: rgba(20, 56, 60, 0.22);
  font-weight: 400;
}

.bh-temp-title b {
  font-size: 14px;
  font-weight: 700;
  color: #cf7024;
  font-variant-numeric: tabular-nums;
}

.bh-temp-btns {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.temp-mini-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.08);
}

.bh-slider-wrap {
  width: 100%;
}

.bh-pill-slider {
  position: relative;
  height: 44px;
  border-radius: 999px;
  touch-action: none;
}

.bh-pill-slider.disabled {
  opacity: 0.5;
}

.bh-pill-track {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: #e6ebee;
  overflow: hidden;
  --thumb: 38px;
}

.bh-pill-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(var(--thumb) + (100% - var(--thumb)) * var(--ratio, 0));
  border-radius: 999px;
  background: linear-gradient(90deg, #ea883d, #f5aa5c);
  transition: background 180ms ease;
}

.bh-pill-slider.off .bh-pill-fill {
  background: #d9e0e3;
}

.bh-bound {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  z-index: 1;
}

.bh-bound.left {
  left: 15px;
  color: rgba(255, 255, 255, 0.88);
}

.bh-pill-slider.off .bh-bound.left {
  color: var(--ink-muted);
}

.bh-bound.right {
  right: 15px;
  color: var(--ink-muted);
}

.bh-pill-thumb {
  position: absolute;
  top: 3px;
  left: calc((100% - var(--thumb)) * var(--ratio, 0) + 3px);
  width: calc(var(--thumb) - 6px);
  height: calc(var(--thumb) - 6px);
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 7px rgba(15, 36, 40, 0.18);
  pointer-events: none;
  z-index: 2;
}

.pill-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  z-index: 3;
  cursor: pointer;
  touch-action: pan-y;
}

/* Gear Bar */
.bh-gear-bar {
  display: grid;
  gap: 6px;
  padding: 4px;
  border-radius: 999px;
  background: #ffffff;
}

.bh-gear-btn {
  height: 36px;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 600;
  transition: background-color 160ms ease, color 160ms ease;
}

.bh-gear-btn.active {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(23, 142, 121, 0.22);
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
