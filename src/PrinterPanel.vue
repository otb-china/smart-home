<script setup lang="ts">
import {computed, ref, watch, onUnmounted} from 'vue'
import {status, type cards, signPath, haCallHaService, notice, printCacheFor, resolvePrintCover, haSendWsMessage} from './home'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPrinterInfo, type PrinterSpoolSlot} from './capabilities'
import {AlertTriangle, Box, Camera, Droplets, Flame, Layers, Thermometer, X} from 'lucide-vue-next'
import {printerMediaPath, cachedPrintCovers, type PrintCover} from './printer'
import PrinterCamera from './PrinterCamera.vue'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'

type Card = (typeof cards.value)[number] & {glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const info = computed(() => extractPrinterInfo(props.card, online.value))

const amsGroups = computed(() => info.value.accessories.filter(g => g.slots.length > 1 || !!g.envText))
const singleSpools = computed(() => info.value.accessories.filter(g => g.slots.length === 1 && !g.envText))
const lamp = computed(() => props.card.items.find(i => i.printerPart === 'lamp'))
const speedSelect = computed(() => props.card.items.find(i => i.printerPart === 'speed'))
const cameraItem = computed(() => props.card.items.find(i => i.printerPart === 'camera'))
const coverItem = computed(() => props.card.items.find(i => i.printerPart === 'cover'))

const SPEED_LABELS: Record<string, string> = {
  silent: '静音',
  standard: '标准',
  normal: '标准',
  sport: '运动',
  ludicrous: '狂暴'
}

function speedLabel(opt: string): string {
  return SPEED_LABELS[opt.trim().toLowerCase()] ?? opt
}

const speedChoices = computed(() => {
  const item = speedSelect.value
  if (!item || !item.choices.length || ['unavailable', 'unknown'].includes(item.value)) return []
  const cur = item.value.trim().toLowerCase()
  return item.choices.map(value => ({
    value,
    label: speedLabel(value),
    active: value.trim().toLowerCase() === cur
  }))
})

const activeSpeedLabel = computed(() => {
  const hit = speedChoices.value.find(o => o.active)
  return hit?.label || info.value.speedText
})

const leftNozzle = computed(() => info.value.nozzles.find(n => n.side === 'left'))
const rightNozzle = computed(() => info.value.nozzles.find(n => n.side === 'right'))
const singleNozzle = computed(() => info.value.nozzles.find(n => n.side === 'single'))
const hasChassisHero = computed(() =>
  !!(info.value.nozzles.length || info.value.bed || info.value.chamber)
)
const chamberLit = computed(() => lamp.value?.value === 'on')
const anyNozzleHot = computed(() => info.value.nozzles.some(n => n.hot))

const hasControlsSection = computed(() =>
  !!(lamp.value || cameraItem.value || speedChoices.value.length || info.value.speedText)
)

const pending = ref(false)
async function switchLamp() {
  const item = lamp.value
  if (!online.value || pending.value || !item || !['on', 'off'].includes(item.value)) return
  pending.value = true
  try {
    await haCallHaService('light', item.value === 'on' ? 'turn_off' : 'turn_on', {}, {entity_id: item.id})
    for (let n = 0; n < 24 && lamp.value?.id === item.id && lamp.value.value === item.value && online.value; n++)
      await new Promise(resolve => setTimeout(resolve, 250))
    if (lamp.value?.id === item.id && lamp.value.value !== (item.value === 'on' ? 'off' : 'on')) notice.value = '腔灯状态未确认'
  } catch {
    notice.value = '腔灯操作失败'
  } finally {
    pending.value = false
  }
}

const speedPending = ref(false)
async function setSpeed(option: string) {
  const item = speedSelect.value
  if (!online.value || speedPending.value || !item || ['unavailable', 'unknown'].includes(item.value)) return
  if (item.value.trim().toLowerCase() === option.trim().toLowerCase()) return
  speedPending.value = true
  const target = option.trim().toLowerCase()
  try {
    await haCallHaService('select', 'select_option', {option}, {entity_id: item.id})
    for (let n = 0; n < 24 && speedSelect.value?.id === item.id && speedSelect.value.value.trim().toLowerCase() !== target && online.value; n++)
      await new Promise(resolve => setTimeout(resolve, 250))
    if (speedSelect.value?.id === item.id && speedSelect.value.value.trim().toLowerCase() !== target) {
      notice.value = info.value.printing ? '打印速度状态未确认' : '打印速度未确认（打印中才可切换）'
    }
  } catch {
    notice.value = '打印速度切换失败'
  } finally {
    speedPending.value = false
  }
}

type Media = 'camera' | 'cover'
const selected = ref<Media>()
const visible = ref(!document.hidden)
const onVisibility = () => { visible.value = !document.hidden }
document.addEventListener('visibilitychange', onVisibility)
onUnmounted(() => document.removeEventListener('visibilitychange', onVisibility))

const cameraPath = computed(() =>
  cameraItem.value && online.value && visible.value && cameraItem.value.value !== 'unavailable'
    ? printerMediaPath('camera', cameraItem.value.id)
    : ''
)

const coverPath = computed(() =>
  coverItem.value && online.value && visible.value && coverItem.value.value !== 'unavailable'
    ? printerMediaPath('cover', coverItem.value.id)
    : ''
)

// Auto-sign live cover thumbnail so the top job card mirrors Bambu Handy's model plate preview
const coverSource = ref('')
const coverFailed = ref(false)
watch(() => props.card.id, () => { selected.value = undefined })
watch([coverPath, () => coverItem.value?.value ?? ''], async ([url], _, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  coverSource.value = ''
  coverFailed.value = false
  if (!url) return
  const signed = await signPath(url, 60)
  if (!current) return
  if (signed) coverSource.value = signed
  else coverFailed.value = true
}, {immediate: true})

const history = ref<PrintCover[]>([])
const urls = ref<Record<string, string>>({})
const picked = ref<PrintCover>()
const historyHint = ref('')
const preview = computed(() => picked.value ? urls.value[picked.value.id] : coverSource.value)
const previewHint = computed(() => {
  if (picked.value) return urls.value[picked.value.id] === undefined ? '加载中…' : '暂无模型预览'
  if (!coverFailed.value && coverPath.value) return '加载中…'
  return '暂无模型预览'
})

const cache = computed(() => selected.value === 'cover' && online.value && visible.value ? printCacheFor(props.card.id) : '')
const limit = ref(12)
function moreCovers(event: Event) {
  const row = event.currentTarget as HTMLElement
  if (row.scrollLeft + row.clientWidth >= row.scrollWidth - 120 && limit.value < history.value.length) limit.value += 8
}

watch([cache, () => coverItem.value?.value ?? '', () => info.value.subtitle], async ([root], _, cleanup) => {
  let active = true
  cleanup(() => { active = false })
  picked.value = undefined
  history.value = []
  historyHint.value = ''
  limit.value = 12
  if (!root) return
  try {
    const list = await cachedPrintCovers(root, async id => {
      const result = await haSendWsMessage<{children: {media_content_id: string; can_expand: boolean}[]}>({
        type: 'media_source/browse_media',
        media_content_id: id
      })
      return result.children ?? []
    }, () => active, info.value.subtitle)
    if (active) {
      history.value = list
      if (!list.length) historyHint.value = '暂无其他模型封面'
    }
  } catch {
    if (active) historyHint.value = '暂时无法读取历史模型'
  }
})

watch(history, () => { urls.value = {} })
watch([history, limit], async ([list, count], _, cleanup) => {
  let active = true
  cleanup(() => { active = false })
  for (const item of list.slice(0, count)) {
    if (!active) return
    if (item.id in urls.value) continue
    const url = await resolvePrintCover(props.card.id, item.id).catch(() => '')
    if (active) urls.value[item.id] = url
  }
})

function toggleMedia(kind: Media) {
  if (!online.value && selected.value !== kind) return
  selected.value = selected.value === kind ? undefined : kind
}

function spoolCode(accIdx: number, slot: PrinterSpoolSlot, slotIdx: number): string {
  const prefix = String.fromCharCode(65 + Math.min(accIdx, 25))
  const m = slot.label.match(/(\d+)/)
  return `${prefix}${m ? m[1] : slotIdx + 1}`
}

function isSpoolLoaded(slot?: PrinterSpoolSlot): boolean {
  if (!slot || slot.empty) return false
  return !['空', '未进料', '待确认'].includes(slot.material)
}

function spoolFill(slot?: PrinterSpoolSlot): string {
  if (!slot || slot.empty || !slot.color) return 'var(--pr-spool-empty)'
  return slot.color
}

function spoolInk(slot?: PrinterSpoolSlot): string {
  if (!slot || slot.empty || !slot.color) return 'var(--pr-spool-empty-ink)'
  const clean = slot.color.replace('#', '')
  if (clean.length !== 6) return '#ffffff'
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return lum > 0.62 ? '#182628' : '#ffffff'
}

function isLightFilament(hex?: string): boolean {
  if (!hex) return false
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return false
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.8
}

function shortExtName(name: string): string {
  if (/左/.test(name)) return '左外置'
  if (/右/.test(name)) return '右外置'
  return name.replace(/料盘$/, '') || name
}

const clampedProgress = computed(() =>
  info.value.progress === null ? null : Math.max(0, Math.min(100, Math.round(info.value.progress)))
)
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="info.printing"
    :show-rules="card.items.some(i => i.printerPart === 'job')"
    sheet-class="printer-sheet"
    @close="emit('close')"
  >
    <!-- Shared vector shading definitions for 3D spools -->
    <svg class="pr-svg-defs" width="0" height="0" aria-hidden="true">
      <defs>
        <linearGradient id="pr-spool-cyl-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.24"/>
          <stop offset="32%" stop-color="#ffffff" stop-opacity="0.04"/>
          <stop offset="72%" stop-color="#000000" stop-opacity="0.06"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.24"/>
        </linearGradient>
      </defs>
    </svg>

    <!-- 1. Job Hero Card (Model Cover Thumbnail + Progress + Layers) -->
    <section class="pr-card pr-job-card">
      <div class="pr-job-main">
        <button
          v-if="coverItem"
          type="button"
          class="pr-thumb"
          :class="{open: selected === 'cover'}"
          :disabled="!online && selected !== 'cover'"
          :aria-pressed="selected === 'cover'"
          aria-label="查看模型预览与历史封面"
          @click="toggleMedia('cover')"
        >
          <img
            v-if="coverSource && !coverFailed"
            :src="coverSource"
            alt="当前打印模型"
            referrerpolicy="no-referrer"
            @error="coverFailed = true"
          />
          <Box v-else :size="26" :stroke-width="1.6" class="pr-thumb-ph"/>
          <span class="pr-thumb-tag" aria-hidden="true">
            <Layers :size="10" :stroke-width="2.2"/>
          </span>
        </button>
        <div v-else class="pr-thumb static" aria-hidden="true">
          <Box :size="26" :stroke-width="1.6" class="pr-thumb-ph"/>
        </div>

        <div class="pr-job-body">
          <div class="pr-job-title-row">
            <b class="pr-job-name">{{info.subtitle || info.stateText}}</b>
          </div>

          <div v-if="clampedProgress !== null" class="pr-job-stat">
            <strong class="pr-job-pct">{{clampedProgress}}<em>%</em></strong>
            <span class="pr-job-state" :class="info.tone">{{info.stateText}}</span>
          </div>
          <div v-else class="pr-job-stat idle">
            <span class="pr-state-pill" :class="info.tone">{{info.stateText}}</span>
          </div>

          <div
            v-if="clampedProgress !== null"
            class="pr-job-track"
            role="progressbar"
            :aria-valuenow="clampedProgress"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div class="pr-job-fill" :class="info.tone" :style="{width: clampedProgress + '%'}"/>
          </div>

          <div v-if="info.layerShort || info.remainText" class="pr-job-meta">
            <span v-if="info.layerShort">层 {{info.layerShort}}</span>
            <span v-if="info.layerShort && info.remainText" class="pr-dot">·</span>
            <span v-if="info.remainText">{{info.remainText}}</span>
          </div>
        </div>
      </div>

      <div v-if="info.alertText" class="pr-job-alert">
        <AlertTriangle :size="14"/>
        <span>{{info.alertText}}</span>
      </div>
      <p v-else-if="info.hintText" class="pr-job-hint">{{info.hintText}}</p>
    </section>

    <!-- Inline Expanded Model Cover + History Gallery -->
    <section v-if="selected === 'cover' && visible" class="pr-card pr-media-card">
      <div class="pr-media-head">
        <b>{{picked?.name || '当前模型'}}</b>
        <button type="button" class="pr-media-close" aria-label="收起模型预览" @click="selected = undefined">
          <X :size="14"/>
        </button>
      </div>
      <div class="pr-media-stage">
        <img
          v-if="preview && (picked || !coverFailed)"
          :key="preview"
          :src="preview"
          referrerpolicy="no-referrer"
          alt="打印模型"
          @error="picked ? urls[picked.id] = '' : coverFailed = true"
        />
        <span v-else>{{previewHint}}</span>
      </div>
      <template v-if="cache">
        <div v-if="history.length" class="pr-strip" aria-label="历史模型封面" @scroll.passive="moreCovers">
          <button type="button" :aria-pressed="!picked" @click="picked = undefined">当前</button>
          <button
            v-for="item in history.slice(0, limit)"
            :key="item.id"
            type="button"
            :aria-label="item.name"
            :aria-pressed="picked?.id === item.id"
            @click="picked = item"
          >
            <img
              v-if="urls[item.id]"
              :src="urls[item.id]"
              alt=""
              referrerpolicy="no-referrer"
              @error="urls[item.id] = ''"
            />
            <span v-else>{{item.name}}</span>
          </button>
        </div>
        <small v-else-if="historyHint" class="pr-hint">{{historyHint}}</small>
      </template>
    </section>

    <!-- 2. Printer 3D Chassis Hero with 4 Corner Floating Temperature Pills -->
    <section v-if="hasChassisHero" class="pr-chassis-stage" :class="{lit: chamberLit}" aria-label="设备温度总览">
      <svg class="pr-chassis-svg" viewBox="0 0 260 226" aria-hidden="true">
        <defs>
          <radialGradient id="pr-floor-shadow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#0e1b1d" stop-opacity="0.24"/>
            <stop offset="68%" stop-color="#0e1b1d" stop-opacity="0.08"/>
            <stop offset="100%" stop-color="#0e1b1d" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="pr-roof-grad" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stop-color="#646d71"/>
            <stop offset="65%" stop-color="#51595d"/>
            <stop offset="100%" stop-color="#41484c"/>
          </linearGradient>
          <linearGradient id="pr-front-grad" x1="0" y1="0" x2="1" y2="0.8">
            <stop offset="0%" stop-color="#596165"/>
            <stop offset="55%" stop-color="#4a5256"/>
            <stop offset="94%" stop-color="#565f63"/>
            <stop offset="100%" stop-color="#3f464a"/>
          </linearGradient>
          <linearGradient id="pr-side-grad" x1="0" y1="0" x2="1" y2="0.15">
            <stop offset="0%" stop-color="#474e52"/>
            <stop offset="48%" stop-color="#383e42"/>
            <stop offset="100%" stop-color="#2d3236"/>
          </linearGradient>
          <linearGradient id="pr-chamber-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#192023"/>
            <stop offset="55%" stop-color="#111618"/>
            <stop offset="100%" stop-color="#0c1012"/>
          </linearGradient>
          <radialGradient id="pr-chamber-glow" cx="50%" cy="6%" r="74%">
            <stop offset="0%" stop-color="#fff0cc" stop-opacity="0.52"/>
            <stop offset="38%" stop-color="#f7dca4" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#f7dca4" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="pr-glass-sheen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18"/>
            <stop offset="45%" stop-color="#ffffff" stop-opacity="0.06"/>
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="pr-handle-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#adb7bb"/>
            <stop offset="100%" stop-color="#747e83"/>
          </linearGradient>
          <clipPath id="pr-door-clip">
            <path d="M62 56 L156 53 Q158 53 158 56 L158 195 Q158 198 155 198 L63 194 Q61 194 61 191 L61 59 Q61 56 62 56 Z"/>
          </clipPath>
        </defs>

        <!-- Soft Floor Contact Shadow -->
        <ellipse cx="134" cy="209" rx="86" ry="11" fill="url(#pr-floor-shadow)"/>

        <!-- Recessed Rubber Feet -->
        <path d="M58 202 L76 203 L74 208 L60 207 Z" fill="#181c1e"/>
        <path d="M148 206 L166 207 L164 212 L150 211 Z" fill="#181c1e"/>
        <path d="M196 198 L210 194 L208 200 L197 202 Z" fill="#141719"/>

        <!-- Top Roof Surface -->
        <path d="M55 38 L167 34 L211 42 L106 46 Z" fill="url(#pr-roof-grad)"/>

        <!-- Right 3D Side Wall -->
        <path d="M167 34 L208 41 Q213 42 213 48 L213 193 Q213 198 208 200 L167 208 Z" fill="url(#pr-side-grad)"/>

        <!-- Upper-Right Smoked Side Window -->
        <path d="M175 53 L205 58 Q208 59 208 63 L208 91 Q208 95 204 95 L175 93 Q172 93 172 89 L172 56 Q172 53 175 53 Z" fill="#14181a" stroke="rgba(255,255,255,0.06)" stroke-width="0.8"/>
        <path d="M174 67 L207 70" stroke="rgba(255,255,255,0.07)" stroke-width="1.4"/>
        <path d="M174 75 L207 77" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>

        <!-- Front Chassis Bezel -->
        <path d="M58 38 L162 34 Q168 34 168 40 L168 203 Q168 208 162 208 L58 203 Q52 203 52 197 L52 44 Q52 38 58 38 Z" fill="url(#pr-front-grad)"/>
        <!-- Subtle Front-Right Chamfer Highlight -->
        <line x1="167.2" y1="36" x2="167.2" y2="206" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
        <!-- Top Bezel Subtle Model Etching -->
        <rect x="135" y="42" width="16" height="2.4" rx="1.2" fill="rgba(255,255,255,0.18)"/>

        <!-- Smoked Front Glass Chamber -->
        <path d="M62 56 L156 53 Q158 53 158 56 L158 195 Q158 198 155 198 L63 194 Q61 194 61 191 L61 59 Q61 56 62 56 Z" fill="url(#pr-chamber-bg)" stroke="#23292c" stroke-width="1.4"/>

        <!-- Chamber Interior (Clipped to Glass Opening) -->
        <g clip-path="url(#pr-door-clip)">
          <!-- Live Interior Lamp Illumination -->
          <rect v-if="chamberLit" x="60" y="52" width="100" height="148" fill="url(#pr-chamber-glow)"/>
          <!-- Subtle Interior Back Wall Depth -->
          <path d="M74 64 L148 62 L148 186 L74 184 Z" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>
          <line x1="74" y1="64" x2="61" y2="56" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>
          <line x1="148" y1="62" x2="158" y2="54" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>
          <!-- Z-Axis Vertical Rail -->
          <line x1="111" y1="64" x2="111" y2="184" stroke="rgba(255,255,255,0.06)" stroke-width="1.6"/>
          <!-- Upper XY Gantry Rails -->
          <rect x="61" y="73" width="97" height="3.2" fill="#2d363a"/>
          <rect x="61" y="80" width="97" height="2.4" fill="#242c30"/>
          <!-- Interior Dual-Extruder Carriage -->
          <rect x="112" y="61" width="26" height="30" rx="5" fill="#323c40" stroke="rgba(255,255,255,0.12)" stroke-width="0.9"/>
          <circle cx="125" cy="77" r="6.5" fill="#1e2629" stroke="#4f5e63" stroke-width="1.1"/>
          <circle cx="125" cy="77" r="2.2" fill="#6f8086"/>
          <!-- Subtle Nozzle Heat Glow Inside Chamber -->
          <ellipse v-if="anyNozzleHot" cx="125" cy="92" rx="8" ry="3.5" fill="#eda845" opacity="0.55"/>
          <!-- Interior Build Plate / Heatbed -->
          <path d="M68 156 L149 154 L156 162 L63 163 Z" :fill="chamberLit ? '#3a4448' : '#262e31'"/>
          <path d="M63 163 L156 162 L156 168 L63 169 Z" fill="#1a2023"/>
          <line v-if="info.bed?.hot" x1="68" y1="156" x2="149" y2="154" stroke="#eda845" stroke-width="1.8" opacity="0.8"/>
          <!-- Top Chamber LED Strip -->
          <rect x="68" y="57.5" width="84" height="2.2" rx="1.1" :fill="chamberLit ? '#fff2cf' : '#2b3337'"/>
          <!-- Diagonal Specular Glass Reflection -->
          <path d="M98 53 L158 52 L119 198 L61 194 Z" fill="url(#pr-glass-sheen)"/>
          <path d="M61 134 L158 64 L158 84 L61 154 Z" fill="rgba(255,255,255,0.035)"/>
        </g>

        <!-- Metallic Front Door Handle -->
        <rect x="150" y="118" width="15" height="6.5" rx="3.2" fill="url(#pr-handle-grad)" stroke="rgba(18,26,28,0.28)" stroke-width="0.6"/>

        <!-- Top-Left Angled Touchscreen -->
        <path d="M74 37 L84 36 L82 44 L73 44 Z" fill="#23282b"/>
        <path d="M63 19 L97 16 Q100 16 99 20 L95 43 Q94 46 91 46 L59 47 Q56 47 57 44 L60 22 Q61 19 63 19 Z" fill="#1c2124" stroke="#4f585c" stroke-width="1"/>
        <path d="M64 22 L95 19.5 L92 42 L61 43.5 Z" fill="#0f1517"/>
        <!-- Mini Screen UI Dial -->
        <circle cx="71.5" cy="31.5" r="5" fill="none" :stroke="info.printing ? '#36a897' : '#3a4b50'" stroke-width="1.4"/>
        <circle cx="71.5" cy="31.5" r="1.4" :fill="info.printing ? '#78d6c6' : '#5e7378'"/>
        <line x1="80" y1="27" x2="89" y2="26.5" stroke="#4e6166" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="80" y1="31.5" x2="88" y2="31" stroke="#3c4d52" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="80" y1="36" x2="86" y2="35.6" stroke="#3c4d52" stroke-width="1.3" stroke-linecap="round"/>
      </svg>

      <!-- Top-Left Pill: Left Nozzle (or Single Nozzle) -->
      <div
        v-if="leftNozzle || singleNozzle"
        class="pr-float-pill tl"
        :class="{hot: (leftNozzle || singleNozzle)!.hot, live: (leftNozzle || singleNozzle)!.active}"
        :title="(leftNozzle || singleNozzle)!.label"
        :aria-label="`${(leftNozzle || singleNozzle)!.label}温度 ${(leftNozzle || singleNozzle)!.current}${(leftNozzle || singleNozzle)!.unit}`"
      >
        <span v-if="leftNozzle" class="pr-pill-side">L</span>
        <svg class="pr-pill-ico" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M5 2.5 H13 V6.5 L10.5 9.5 H7.5 L5 6.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M6 12 Q5.2 13.7 6 15.3 M9 12 Q8.2 13.7 9 15.3 M12 12 Q11.2 13.7 12 15.3" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
        </svg>
        <b class="pr-pill-val">{{(leftNozzle || singleNozzle)!.current}}</b>
        <small class="pr-pill-tgt">{{(leftNozzle || singleNozzle)!.target !== undefined ? `/${(leftNozzle || singleNozzle)!.target}${(leftNozzle || singleNozzle)!.unit}` : (leftNozzle || singleNozzle)!.unit}}</small>
      </div>

      <!-- Top-Right Pill: Right Nozzle -->
      <div
        v-if="rightNozzle"
        class="pr-float-pill tr"
        :class="{hot: rightNozzle.hot, live: rightNozzle.active}"
        :title="rightNozzle.label"
        :aria-label="`${rightNozzle.label}温度 ${rightNozzle.current}${rightNozzle.unit}`"
      >
        <span class="pr-pill-side">R</span>
        <svg class="pr-pill-ico" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M5 2.5 H13 V6.5 L10.5 9.5 H7.5 L5 6.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M6 12 Q5.2 13.7 6 15.3 M9 12 Q8.2 13.7 9 15.3 M12 12 Q11.2 13.7 12 15.3" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
        </svg>
        <b class="pr-pill-val">{{rightNozzle.current}}</b>
        <small class="pr-pill-tgt">{{rightNozzle.target !== undefined ? `/${rightNozzle.target}${rightNozzle.unit}` : rightNozzle.unit}}</small>
      </div>

      <!-- Bottom-Left Pill: Chamber Temperature -->
      <div
        v-if="info.chamber"
        class="pr-float-pill bl"
        :class="{hot: info.chamber.hot}"
        :title="info.chamber.label"
        :aria-label="`${info.chamber.label}温度 ${info.chamber.current}${info.chamber.unit}`"
      >
        <svg class="pr-pill-ico" viewBox="0 0 18 18" aria-hidden="true">
          <rect x="2.4" y="2.4" width="13.2" height="13.2" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/>
          <path d="M6.2 6.2 Q5.4 9 6.2 11.8 M9 6.2 Q8.2 9 9 11.8 M11.8 6.2 Q11 9 11.8 11.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        <b class="pr-pill-val">{{info.chamber.current}}</b>
        <small class="pr-pill-tgt">{{info.chamber.target !== undefined ? `/${info.chamber.target}${info.chamber.unit}` : info.chamber.unit}}</small>
      </div>

      <!-- Bottom-Right Pill: Heatbed Temperature -->
      <div
        v-if="info.bed"
        class="pr-float-pill br"
        :class="{hot: info.bed.hot}"
        :title="info.bed.label"
        :aria-label="`${info.bed.label}温度 ${info.bed.current}${info.bed.unit}`"
      >
        <svg class="pr-pill-ico" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M5.5 4.8 Q4.6 7.5 5.5 10.2 M9 4.8 Q8.1 7.5 9 10.2 M12.5 4.8 Q11.6 7.5 12.5 10.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          <line x1="2.5" y1="13.8" x2="15.5" y2="13.8" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>
        </svg>
        <b class="pr-pill-val">{{info.bed.current}}</b>
        <small class="pr-pill-tgt">{{info.bed.target !== undefined ? `/${info.bed.target}${info.bed.unit}` : info.bed.unit}}</small>
      </div>
    </section>

    <!-- 3. Device Controls (Chamber Light + Live Camera + Printing Speed) -->
    <template v-if="hasControlsSection">
      <!-- Quick Interactive Row (Chamber Lamp + Live Camera) -->
      <div v-if="lamp || cameraItem" class="pr-tile-grid" :class="{single: !(lamp && cameraItem)}">
        <div v-if="lamp" class="pr-card pr-tile pr-tile-lamp">
          <span class="pr-tile-label">照明</span>
          <div class="pr-tile-row">
            <b class="pr-tile-val" :class="{on: lamp.value === 'on'}">{{lamp.value === 'on' ? '已开启' : lamp.value === 'off' ? '已关闭' : '待确认'}}</b>
            <button
              type="button"
              class="pr-switch"
              role="switch"
              aria-label="腔灯"
              :aria-checked="lamp.value === 'on'"
              :disabled="pending || !online || !['on', 'off'].includes(lamp.value)"
              @click="switchLamp"
            />
          </div>
        </div>

        <button
          v-if="cameraItem"
          type="button"
          class="pr-card pr-tile pr-tile-btn"
          :class="{active: selected === 'camera'}"
          :aria-pressed="selected === 'camera'"
          :disabled="!online && selected !== 'camera'"
          @click="toggleMedia('camera')"
        >
          <span class="pr-tile-label">实时画面</span>
          <div class="pr-tile-row">
            <b class="pr-tile-val">{{selected === 'camera' ? '收起' : '查看'}}</b>
            <span class="pr-tile-ico" :class="{active: selected === 'camera'}" aria-hidden="true">
              <Camera :size="16" :stroke-width="2"/>
            </span>
          </div>
        </button>
      </div>

      <!-- Inline Expanded Live Camera Preview -->
      <section v-if="selected === 'camera' && visible" class="pr-card pr-media-card">
        <div class="pr-media-head">
          <b>实时画面</b>
          <button type="button" class="pr-media-close" aria-label="收起实时画面" @click="selected = undefined">
            <X :size="14"/>
          </button>
        </div>
        <div class="pr-media-stage">
          <PrinterCamera v-if="cameraPath" :key="cameraPath" :entity-id="cameraItem!.id"/>
          <span v-else>摄像头暂不可用</span>
        </div>
      </section>

      <!-- Printing Speed (Interactive Segmented Switch when select entity exists, clean row otherwise) -->
      <section v-if="speedChoices.length" class="pr-card pr-speed-card">
        <div class="pr-speed-head">
          <span class="pr-tile-label">打印速度</span>
          <small class="pr-speed-cur">{{speedPending ? '切换中…' : activeSpeedLabel}}</small>
        </div>
        <div class="pr-speed-seg" role="radiogroup" aria-label="打印速度">
          <button
            v-for="opt in speedChoices"
            :key="opt.value"
            type="button"
            role="radio"
            :aria-checked="opt.active"
            :class="{active: opt.active}"
            :disabled="speedPending || !online"
            @click="setSpeed(opt.value)"
          >{{opt.label}}</button>
        </div>
      </section>
      <div v-else-if="info.speedText" class="pr-card pr-speed-row">
        <span class="pr-tile-label">打印速度</span>
        <b class="pr-tile-val">{{info.speedText}}</b>
      </div>
    </template>

    <!-- 3. Filament & Spools (AMS 3D Spools + External Spools) -->
    <template v-if="amsGroups.length || singleSpools.length">
      <div class="pr-sec-head">
        <span>耗材</span>
      </div>

      <!-- 3a. AMS Units -->
      <section v-for="(acc, accIdx) in amsGroups" :key="acc.name" class="pr-card pr-ams-card">
        <div class="pr-ams-head">
          <div class="pr-ams-title">
            <b>{{acc.name}}</b>
            <span v-if="acc.connectedNozzle" class="pr-link-tag">
              {{acc.connectedNozzle === 'left' ? '左喷嘴' : '右喷嘴'}}
            </span>
            <span v-if="acc.drying" class="pr-dry-tag">
              <Flame :size="11"/>干燥中
            </span>
          </div>
          <div v-if="acc.humText || acc.tempText || acc.envText" class="pr-env-pill">
            <template v-if="acc.humText || acc.tempText">
              <span v-if="acc.humText" class="pr-env-bit">
                <Droplets :size="12" class="pr-hum-ico"/>{{acc.humText}}
              </span>
              <i v-if="acc.humText && acc.tempText" class="pr-env-sep"/>
              <span v-if="acc.tempText" class="pr-env-bit">
                <Thermometer :size="12" class="pr-tmp-ico"/>{{acc.tempText}}
              </span>
            </template>
            <span v-else class="pr-env-bit">{{acc.envText}}</span>
          </div>
        </div>

        <div
          v-if="acc.slots.length"
          class="pr-spools-row"
          :style="{'--slot-cols': Math.min(Math.max(acc.slots.length, 2), 4)}"
        >
          <div
            v-for="(slot, slotIdx) in acc.slots"
            :key="slot.id"
            class="pr-spool-item"
            :class="{active: slot.active, empty: slot.empty}"
          >
            <span class="pr-spool-mat">{{slot.empty ? '空' : slot.material}}</span>
            <div class="pr-spool-bar" :class="{empty: slot.empty || slot.remain == null}">
              <i
                v-if="!slot.empty && slot.remain != null"
                :class="{light: isLightFilament(slot.color)}"
                :style="{width: Math.max(8, Math.min(100, slot.remain)) + '%', background: slot.color || 'var(--teal-600)'}"
              />
            </div>

            <svg class="pr-spool-svg" viewBox="0 0 66 76" aria-hidden="true">
              <rect
                v-if="slot.active"
                x="19.8"
                y="57"
                width="4.4"
                height="16"
                rx="2.2"
                :fill="spoolFill(slot)"
              />
              <ellipse cx="18" cy="36" rx="11" ry="27" class="sp-flange-back"/>
              <path
                d="M18 12 L43 12 A9 24 0 0 1 43 60 L18 60 A9 24 0 0 1 18 12 Z"
                :fill="spoolFill(slot)"
                class="sp-drum"
              />
              <path
                d="M18 12 L43 12 A9 24 0 0 1 43 60 L18 60 A9 24 0 0 1 18 12 Z"
                fill="url(#pr-spool-cyl-shade)"
              />
              <ellipse cx="46" cy="36" rx="11.5" ry="27" class="sp-flange-front"/>
              <ellipse cx="46" cy="36" rx="3.4" ry="8.5" class="sp-core-hole"/>
              <text
                x="22"
                y="40.5"
                text-anchor="middle"
                class="sp-code"
                :fill="spoolInk(slot)"
              >{{spoolCode(accIdx, slot, slotIdx)}}</text>
              <circle
                v-if="slot.active"
                cx="22"
                cy="51"
                r="2.6"
                class="sp-active-dot"
              />
            </svg>

            <small class="pr-spool-pct" :class="{live: slot.active}">
              <template v-if="slot.active">在用</template>
              <template v-else-if="!slot.empty && slot.remain != null">{{slot.remain}}%</template>
              <template v-else>{{slot.empty ? '空槽' : '已载入'}}</template>
            </small>
          </div>
        </div>
      </section>

      <!-- 3b. External Spools (Split Clean White Card with 3D Spools) -->
      <section v-if="singleSpools.length" class="pr-card pr-ext-card">
        <div class="pr-card-head">
          <span>外置料盘</span>
        </div>
        <div class="pr-ext-grid" :class="{single: singleSpools.length === 1}">
          <div
            v-for="acc in singleSpools"
            :key="acc.name"
            class="pr-ext-item"
            :class="{loaded: isSpoolLoaded(acc.slots[0]), active: acc.slots[0]?.active}"
          >
            <svg class="pr-spool-svg ext" viewBox="0 0 66 76" aria-hidden="true">
              <rect
                v-if="isSpoolLoaded(acc.slots[0])"
                x="19.8"
                y="57"
                width="4.4"
                height="16"
                rx="2.2"
                :fill="spoolFill(acc.slots[0])"
              />
              <ellipse cx="18" cy="36" rx="11" ry="27" class="sp-flange-back"/>
              <path
                d="M18 12 L43 12 A9 24 0 0 1 43 60 L18 60 A9 24 0 0 1 18 12 Z"
                :fill="spoolFill(acc.slots[0])"
                class="sp-drum"
              />
              <path
                d="M18 12 L43 12 A9 24 0 0 1 43 60 L18 60 A9 24 0 0 1 18 12 Z"
                fill="url(#pr-spool-cyl-shade)"
              />
              <ellipse cx="46" cy="36" rx="11.5" ry="27" class="sp-flange-front"/>
              <ellipse cx="46" cy="36" rx="3.4" ry="8.5" class="sp-core-hole"/>
              <text
                x="22"
                y="40.5"
                text-anchor="middle"
                class="sp-code ext"
                :fill="spoolInk(acc.slots[0])"
              >Ext</text>
            </svg>

            <div class="pr-ext-copy">
              <span class="pr-ext-side">{{shortExtName(acc.name)}}</span>
              <b class="pr-ext-mat" :class="{muted: !isSpoolLoaded(acc.slots[0])}">
                {{acc.slots[0]?.material || '空'}}
              </b>
              <em v-if="acc.slots[0]?.active" class="pr-ext-badge live">在用</em>
              <em v-else-if="isSpoolLoaded(acc.slots[0])" class="pr-ext-badge">已进料</em>
            </div>
          </div>
        </div>
      </section>
    </template>

    <AllEntitiesDrawer
      :items="card.items"
      :card-name="card.name"
      :card-room="card.room"
    />
  </DeviceSheetShell>
</template>

<style scoped>
:deep(.cap-sheet.printer-sheet) {
  background: var(--bg-base);
}

:deep(.cap-sheet.printer-sheet .sheet-sticky-top) {
  background: var(--bg-base);
}

.pr-svg-defs {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
}

.pr-card {
  --pr-spool-empty: #cfd7da;
  --pr-spool-empty-ink: #5a6c70;
  flex: none;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
}

.pr-sec-head {
  flex: none;
  padding: 4px 4px 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-muted);
  letter-spacing: 0.01em;
}

.pr-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

/* 1. Job Hero Card */
.pr-job-card {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-job-main {
  display: flex;
  align-items: center;
  gap: 14px;
}

.pr-thumb {
  position: relative;
  width: 82px;
  height: 82px;
  border-radius: 15px;
  background: var(--surface-soft);
  display: grid;
  place-items: center;
  overflow: hidden;
  flex: none;
  padding: 4px;
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.pr-thumb.open {
  box-shadow: inset 0 0 0 2px var(--teal-600);
}

.pr-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

.pr-thumb-ph {
  color: var(--ink-muted);
  opacity: 0.65;
}

.pr-thumb-tag {
  position: absolute;
  right: 5px;
  bottom: 5px;
  width: 20px;
  height: 20px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.88);
  color: var(--ink-secondary);
  box-shadow: 0 1px 4px rgba(18, 42, 46, 0.14);
}

.pr-thumb.open .pr-thumb-tag {
  background: var(--teal-600);
  color: #ffffff;
}

.pr-job-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pr-job-title-row {
  display: flex;
  align-items: center;
  min-width: 0;
}

.pr-job-name {
  font-size: 14.5px;
  font-weight: 650;
  line-height: 1.3;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pr-job-stat {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.pr-job-stat.idle {
  margin-top: 2px;
}

.pr-job-pct {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--ink-primary);
}

.pr-job-pct em {
  font-style: normal;
  font-size: 13px;
  font-weight: 600;
  margin-left: 1px;
  color: var(--ink-secondary);
}

.pr-job-state {
  font-size: 13px;
  font-weight: 650;
  color: var(--teal-700);
}

.pr-job-state.paused {
  color: var(--amber-600);
}

.pr-job-state.warn {
  color: var(--danger-text);
}

.pr-job-state.idle,
.pr-job-state.unknown {
  color: var(--ink-secondary);
}

.pr-state-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: var(--surface-soft);
  color: var(--ink-secondary);
}

.pr-state-pill.running,
.pr-state-pill.done {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.pr-state-pill.paused {
  background: var(--warn-bg);
  color: var(--warn-text);
}

.pr-state-pill.warn {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.pr-job-track {
  height: 6px;
  border-radius: 999px;
  background: rgba(25, 94, 90, 0.1);
  overflow: hidden;
}

.pr-job-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--teal-700), var(--teal-500));
  transition: width 260ms var(--ease-out);
}

.pr-job-fill.paused,
.pr-job-fill.warn {
  background: linear-gradient(90deg, var(--amber-600), var(--amber-400));
}

.pr-job-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.pr-dot {
  opacity: 0.6;
}

.pr-job-alert {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 11px;
  border-radius: 12px;
  background: var(--warn-bg);
  color: var(--warn-text);
  font-size: 12.5px;
  font-weight: 500;
}

.pr-job-hint {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

/* Inline Expanded Media (Camera / Cover History) */
.pr-media-card {
  padding: 12px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-media-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pr-media-head b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-media-close {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.pr-media-stage {
  display: grid;
  place-items: center;
  min-height: 76px;
  border-radius: 14px;
  background: var(--surface-soft);
  overflow: hidden;
  color: var(--ink-muted);
  font-size: 12.5px;
}

.pr-media-stage img {
  display: block;
  width: 100%;
  max-height: 30vh;
  object-fit: contain;
}

.pr-strip {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 2px 0;
  overscroll-behavior-x: contain;
}

.pr-strip button {
  flex: 0 0 58px;
  height: 58px;
  overflow: hidden;
  padding: 4px;
  border-radius: 13px;
  border: 2px solid transparent;
  background: var(--surface-soft);
  color: var(--ink-primary);
  font-size: 12px;
  font-weight: 500;
}

.pr-strip button[aria-pressed="true"] {
  border-color: var(--teal-600);
  color: var(--teal-700);
}

.pr-strip img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.pr-strip span {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.pr-hint {
  display: block;
  color: var(--ink-muted);
  font-size: 12px;
  text-align: center;
}

/* 2. Printer 3D Chassis Hero & 4 Frosted Floating Temperature Pills */
.pr-chassis-stage {
  position: relative;
  flex: none;
  width: 100%;
  max-width: 356px;
  height: 196px;
  margin: 2px auto 0;
  display: grid;
  place-items: center;
}

.pr-chassis-svg {
  width: 214px;
  height: 186px;
  display: block;
  overflow: visible;
}

.pr-float-pill {
  position: absolute;
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  height: 36px;
  padding: 0 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.92);
  box-shadow: 0 4px 14px rgba(18, 42, 46, 0.08), 0 1px 2px rgba(18, 42, 46, 0.04);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pr-float-pill.tl {
  top: 26px;
  left: 0;
}

.pr-float-pill.tr {
  top: 26px;
  right: 0;
}

.pr-float-pill.bl {
  bottom: 22px;
  left: 0;
}

.pr-float-pill.br {
  bottom: 22px;
  right: 0;
}

.pr-float-pill.live {
  border-color: rgba(25, 94, 90, 0.35);
}

.pr-float-pill.hot {
  border-color: rgba(223, 142, 34, 0.36);
}

.pr-pill-side {
  align-self: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
  margin-right: 1px;
}

.pr-pill-ico {
  align-self: center;
  width: 15px;
  height: 15px;
  color: var(--ink-secondary);
  flex: none;
  margin-right: 3px;
}

.pr-float-pill.hot .pr-pill-ico {
  color: var(--amber-600);
}

.pr-pill-val {
  align-self: center;
  font-size: 17px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
}

.pr-float-pill.hot .pr-pill-val {
  color: var(--amber-600);
}

.pr-pill-tgt {
  align-self: center;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}

/* 2b & 2c. 2-Column Tiles */
.pr-tile-grid {
  flex: none;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.pr-tile-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.pr-tile {
  padding: 12px 14px;
  border-radius: 18px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  min-height: 74px;
  text-align: left;
}

.pr-tile-btn.active {
  box-shadow: inset 0 0 0 1.5px var(--teal-600), var(--shadow-xs);
}

.pr-tile-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}

.pr-tile-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pr-tile-val {
  font-size: 16px;
  font-weight: 650;
  line-height: 1.2;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-tile-val.on {
  color: var(--teal-700);
}

.pr-tile-val.muted {
  color: var(--ink-secondary);
  font-weight: 600;
}

.pr-tile-ico {
  width: 30px;
  height: 30px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.pr-tile-ico.active {
  background: var(--ok-bg);
  color: var(--teal-700);
}

/* 2d. Printing Speed Card */
.pr-speed-card {
  padding: 12px 14px 14px;
  border-radius: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-speed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pr-speed-cur {
  font-size: 12px;
  font-weight: 600;
  color: var(--teal-700);
}

.pr-speed-seg {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 4px;
  padding: 4px;
  border-radius: 13px;
  background: var(--surface-soft);
}

.pr-speed-seg button {
  min-height: 36px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.pr-speed-seg button.active {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.pr-speed-row {
  padding: 13px 15px;
  border-radius: 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

/* Unified 栖光 Pill Switch */
.pr-switch {
  position: relative;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  background: #dfe5e6;
  flex: none;
  transition: background-color 180ms ease;
}

.pr-switch:active {
  transform: none;
}

.pr-switch::before {
  content: '';
  position: absolute;
  inset: -8px -4px;
}

.pr-switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  transition: transform 180ms var(--ease-out);
}

.pr-switch[aria-checked="true"] {
  background: var(--teal-700);
}

.pr-switch[aria-checked="true"]::after {
  transform: translateX(18px);
}

/* 3a. AMS 3D Spools Card */
.pr-ams-card {
  padding: 14px 14px 15px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pr-ams-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.pr-ams-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.pr-ams-title b {
  font-size: 14px;
  font-weight: 650;
  color: var(--ink-primary);
}

.pr-link-tag {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  font-size: 11px;
  font-weight: 600;
}

.pr-dry-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--warn-text);
  font-size: 11px;
  font-weight: 600;
}

.pr-env-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--surface-soft);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.pr-env-bit {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.pr-hum-ico {
  color: #3a85c7;
}

.pr-tmp-ico {
  color: var(--amber-600);
}

.pr-env-sep {
  width: 1px;
  height: 10px;
  background: var(--border-default);
}

.pr-spools-row {
  display: grid;
  grid-template-columns: repeat(var(--slot-cols, 4), minmax(0, 1fr));
  gap: 6px;
}

.pr-spool-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 6px 2px 4px;
  border-radius: 14px;
  min-width: 0;
}

.pr-spool-item.active {
  background: var(--ok-bg);
}

.pr-spool-item.empty {
  opacity: 0.62;
}

.pr-spool-mat {
  font-size: 11.5px;
  font-weight: 650;
  color: var(--ink-secondary);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-spool-bar {
  width: 34px;
  height: 4px;
  border-radius: 999px;
  background: rgba(18, 42, 46, 0.09);
  overflow: hidden;
}

.pr-spool-bar.empty {
  background: rgba(18, 42, 46, 0.06);
}

.pr-spool-bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
}

.pr-spool-bar i.light {
  box-shadow: inset 0 0 0 0.75px rgba(18, 42, 46, 0.2);
}

.pr-spool-svg {
  width: min(56px, 100%);
  height: auto;
  aspect-ratio: 66 / 76;
  display: block;
  flex: none;
}

.pr-spool-svg.ext {
  width: 48px;
}

.sp-flange-back {
  fill: #8c999e;
}

.sp-flange-front {
  fill: #c8d1d4;
  stroke: rgba(18, 42, 46, 0.08);
  stroke-width: 0.7;
}

.sp-core-hole {
  fill: #5b696e;
}

.sp-drum {
  stroke: rgba(18, 42, 46, 0.12);
  stroke-width: 0.8;
}

.sp-code {
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.sp-code.ext {
  font-size: 10.5px;
}

.sp-active-dot {
  fill: var(--teal-500);
  stroke: #ffffff;
  stroke-width: 1.2;
}

.pr-spool-pct {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.pr-spool-pct.live {
  color: var(--teal-700);
  font-weight: 650;
}

/* 3b. External Spools Card */
.pr-ext-card {
  padding: 13px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-ext-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  position: relative;
}

.pr-ext-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.pr-ext-grid:not(.single)::before {
  content: '';
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 50%;
  width: 1px;
  background: var(--border-subtle);
}

.pr-ext-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 8px;
  min-width: 0;
}

.pr-ext-item:first-child {
  padding-left: 2px;
}

.pr-ext-item:last-child:not(:first-child) {
  padding-left: 14px;
}

.pr-ext-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}

.pr-ext-side {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.pr-ext-badge {
  font-style: normal;
  margin-top: 2px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  background: var(--surface-soft);
  color: var(--ink-secondary);
}

.pr-ext-badge.live {
  background: var(--ok-bg);
  color: var(--teal-700);
}

.pr-ext-mat {
  font-size: 14.5px;
  font-weight: 650;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-ext-mat.muted {
  color: var(--ink-muted);
  font-weight: 500;
}
</style>
