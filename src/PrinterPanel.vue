<script setup lang="ts">
import {computed, ref, watch, onUnmounted} from 'vue'
import {status, type cards, signPath, haCallHaService, notice, printCacheFor, resolvePrintCover, haSendWsMessage} from './home'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPrinterInfo, type PrinterSpoolSlot} from './capabilities'
import {AlertTriangle, Box, Camera, ChevronDown, Droplets, Flame, Lightbulb, Thermometer, X} from 'lucide-vue-next'
import {printerMediaPath, cachedPrintCovers, formatPrintTitle, type PrintCover} from './printer'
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
const primaryLeftNozzle = computed(() => leftNozzle.value ?? singleNozzle.value)
const hasChassisHero = computed(() =>
  !!(info.value.nozzles.length || info.value.bed || info.value.chamber)
)
const chamberLit = computed(() => lamp.value?.value === 'on')
const anyNozzleHot = computed(() => info.value.nozzles.some(n => n.hot))

const hasControlsSection = computed(() =>
  !!(lamp.value || cameraItem.value || speedChoices.value.length)
)

function hasActiveTarget(target?: string): boolean {
  if (target === undefined) return false
  const n = Number.parseFloat(target)
  return Number.isFinite(n) && n > 0
}

function thermalAria(label: string, current: string, unit: string, target?: string): string {
  return hasActiveTarget(target)
    ? `${label}当前 ${current}${unit}，目标 ${target}${unit}`
    : `${label} ${current}${unit}`
}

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

// Auto-sign live cover thumbnail so the top job card shows the active model plate preview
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

function isLowSpool(slot: PrinterSpoolSlot): boolean {
  return !slot.empty && slot.remain != null && slot.remain <= 15
}

function spoolFill(slot?: PrinterSpoolSlot): string {
  if (!slot || slot.empty || !slot.color) return 'var(--pr-spool-empty)'
  return slot.color
}

function spoolInk(slot?: PrinterSpoolSlot): string {
  if (!slot || slot.empty || !slot.color) return 'var(--pr-spool-empty-ink)'
  const clean = slot.color.replace('#', '')
  if (clean.length !== 6) return 'rgba(255, 255, 255, 0.92)'
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return lum > 0.6 ? '#2c3d40' : 'rgba(255, 255, 255, 0.92)'
}

function isLightFilament(hex?: string): boolean {
  if (!hex) return false
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return false
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.78
}

function shortExtName(name: string): string {
  if (/左/.test(name)) return '左外置'
  if (/右/.test(name)) return '右外置'
  return name.replace(/料盘$/, '') || name
}

const clampedProgress = computed(() =>
  info.value.progress === null ? null : Math.max(0, Math.min(100, Math.round(info.value.progress)))
)

const isActiveJob = computed(() =>
  info.value.tone === 'running' || info.value.tone === 'paused'
)

const displayJobName = computed(() => formatPrintTitle(info.value.subtitle))

const doneLayerLabel = computed(() => {
  const s = info.value.layerShort
  if (!s) return ''
  const m = s.match(/^(\d+)\/(\d+)$/)
  if (m && m[1] === m[2]) return `共 ${m[2]} 层`
  return `${s} 层`
})
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="info.printing"
    :show-rules="card.items.some(i => i.printerPart === 'job')"
    sheet-class="printer-sheet"
    @close="emit('close')"
  >
    <!-- Shared vector shading definitions for 3D filament spools -->
    <svg class="pr-svg-defs" width="0" height="0" aria-hidden="true">
      <defs>
        <linearGradient id="pr-spool-cyl-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.16"/>
          <stop offset="20%" stop-color="#ffffff" stop-opacity="0.32"/>
          <stop offset="42%" stop-color="#ffffff" stop-opacity="0.04"/>
          <stop offset="76%" stop-color="#000000" stop-opacity="0.08"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.28"/>
        </linearGradient>
        <linearGradient id="pr-spool-flange-shadow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.1"/>
          <stop offset="16%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="50%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="66%" stop-color="#000000" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.24"/>
        </linearGradient>
      </defs>
    </svg>

    <!-- 1. Job Summary Card (Floating 3D Model + Calm Status / Active Progress) -->
    <section class="pr-card pr-job-card" :class="{open: selected === 'cover'}">
      <component
        :is="coverItem ? 'button' : 'div'"
        :type="coverItem ? 'button' : undefined"
        class="pr-job-main"
        :class="{interactive: !!coverItem}"
        :disabled="coverItem ? (!online && selected !== 'cover') : undefined"
        :aria-expanded="coverItem ? selected === 'cover' : undefined"
        :aria-label="coverItem ? '查看模型预览与历史封面' : undefined"
        @click="coverItem ? toggleMedia('cover') : undefined"
      >
        <span class="pr-thumb" :class="{empty: !(coverSource && !coverFailed)}" aria-hidden="true">
          <img
            v-if="coverSource && !coverFailed"
            :src="coverSource"
            alt=""
            referrerpolicy="no-referrer"
            @error="coverFailed = true"
          />
          <Box v-else :size="22" :stroke-width="1.65" class="pr-thumb-ph"/>
        </span>

        <div class="pr-job-body">
          <div class="pr-job-top">
            <span class="pr-job-status" :class="info.tone">
              <i class="pr-status-dot" :class="{pulse: info.tone === 'running'}" aria-hidden="true"/>
              <span>{{info.stateText}}</span>
            </span>
            <span v-if="isActiveJob && info.remainText" class="pr-job-sub">· {{info.remainText}}</span>
            <span v-else-if="!isActiveJob && doneLayerLabel" class="pr-job-sub">· {{doneLayerLabel}}</span>

            <span class="pr-job-right">
              <strong v-if="isActiveJob && clampedProgress !== null" class="pr-job-pct">{{clampedProgress}}<em>%</em></strong>
              <ChevronDown
                v-if="coverItem"
                :size="15"
                :stroke-width="1.8"
                class="pr-job-chev"
                :class="{open: selected === 'cover'}"
                aria-hidden="true"
              />
            </span>
          </div>

          <span v-if="displayJobName" class="pr-job-name" :class="{single: isActiveJob}">{{displayJobName}}</span>

          <div
            v-if="isActiveJob && clampedProgress !== null"
            class="pr-job-prog"
          >
            <div
              class="pr-job-track"
              role="progressbar"
              :aria-valuenow="clampedProgress"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <div class="pr-job-fill" :class="info.tone" :style="{width: clampedProgress + '%'}"/>
            </div>
            <span v-if="info.layerShort" class="pr-job-layer">{{info.layerShort}} 层</span>
          </div>
        </div>
      </component>

      <div v-if="info.alertText" class="pr-job-alert">
        <AlertTriangle :size="14"/>
        <span>{{info.alertText}}</span>
      </div>
      <p v-else-if="info.hintText" class="pr-job-hint">{{info.hintText}}</p>
    </section>

    <!-- Inline Expanded Model Cover + History Gallery -->
    <section v-if="selected === 'cover' && visible" class="pr-card pr-media-card">
      <div class="pr-media-head">
        <span>{{picked ? formatPrintTitle(picked.name) : '当前模型'}}</span>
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
            :aria-label="formatPrintTitle(item.name)"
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
            <span v-else>{{formatPrintTitle(item.name)}}</span>
          </button>
        </div>
        <small v-else-if="historyHint" class="pr-hint">{{historyHint}}</small>
      </template>
    </section>

    <!-- 2. Unified Hardware Studio Card: 3D Printer Chassis + Symmetric Corner Thermal Telemetry -->
    <section v-if="hasChassisHero" class="pr-card pr-stage-card" :class="{lit: chamberLit}" aria-label="设备温度总览">
      <div class="pr-stage-grid">
        <!-- Left Telemetry Column: Left/Single Nozzle (Top) & Chamber (Bottom) -->
        <div class="pr-therm-col left">
          <div
            v-if="primaryLeftNozzle"
            class="pr-therm"
            :class="{hot: primaryLeftNozzle.hot, live: primaryLeftNozzle.active}"
            :aria-label="thermalAria(primaryLeftNozzle.label, primaryLeftNozzle.current, primaryLeftNozzle.unit, primaryLeftNozzle.target)"
          >
            <span class="pr-therm-label">
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M5.2 2.6 H12.8 V6.6 L10.3 9.6 H7.7 L5.2 6.6 Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/>
                <path d="M6.2 12.2 Q5.4 13.8 6.2 15.2 M9 12.2 Q8.2 13.8 9 15.2 M11.8 12.2 Q11 13.8 11.8 15.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
              </svg>
              <span>{{primaryLeftNozzle.label}}</span>
              <i v-if="primaryLeftNozzle.active" class="pr-therm-dot" aria-hidden="true"/>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{primaryLeftNozzle.current}}</span>
              <em class="pr-therm-unit">{{primaryLeftNozzle.unit}}</em>
            </div>
            <span v-if="hasActiveTarget(primaryLeftNozzle.target)" class="pr-therm-tgt">
              目标 {{primaryLeftNozzle.target}}°
            </span>
          </div>
          <span v-else class="pr-therm-spacer" aria-hidden="true"/>

          <div
            v-if="info.chamber"
            class="pr-therm"
            :class="{hot: info.chamber.hot}"
            :aria-label="thermalAria('腔温', info.chamber.current, info.chamber.unit, info.chamber.target)"
          >
            <span class="pr-therm-label">
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <rect x="2.5" y="2.5" width="13" height="13" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.4"/>
                <path d="M6.4 6.2 Q5.6 9 6.4 11.8 M9 6.2 Q8.2 9 9 11.8 M11.6 6.2 Q10.8 9 11.6 11.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
              <span>腔温</span>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{info.chamber.current}}</span>
              <em class="pr-therm-unit">{{info.chamber.unit}}</em>
            </div>
            <span v-if="hasActiveTarget(info.chamber.target)" class="pr-therm-tgt">
              目标 {{info.chamber.target}}°
            </span>
          </div>
        </div>

        <!-- Center 3D Precision Printer Illustration (True 3/4 Isometric Perspective) -->
        <div class="pr-chassis-wrap">
          <svg class="pr-chassis-svg" viewBox="0 0 224 220" aria-hidden="true">
            <defs>
              <radialGradient id="pr-floor-shadow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#12272a" stop-opacity="0.22"/>
                <stop offset="56%" stop-color="#12272a" stop-opacity="0.09"/>
                <stop offset="100%" stop-color="#12272a" stop-opacity="0"/>
              </radialGradient>
              <linearGradient id="pr-roof-metal" x1="0" y1="0" x2="1" y2="0.6">
                <stop offset="0%" stop-color="#9aa7ad"/>
                <stop offset="52%" stop-color="#7f8c92"/>
                <stop offset="100%" stop-color="#69757b"/>
              </linearGradient>
              <linearGradient id="pr-roof-glass" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#3c474d"/>
                <stop offset="55%" stop-color="#2a3338"/>
                <stop offset="100%" stop-color="#20282c"/>
              </linearGradient>
              <linearGradient id="pr-front-metal" x1="0" y1="0" x2="1" y2="0.35">
                <stop offset="0%" stop-color="#768389"/>
                <stop offset="48%" stop-color="#5d696f"/>
                <stop offset="92%" stop-color="#6a777d"/>
                <stop offset="100%" stop-color="#4e595f"/>
              </linearGradient>
              <linearGradient id="pr-side-metal" x1="0" y1="0" x2="1" y2="0.2">
                <stop offset="0%" stop-color="#4e585e"/>
                <stop offset="55%" stop-color="#3f484d"/>
                <stop offset="100%" stop-color="#333b40"/>
              </linearGradient>
              <linearGradient id="pr-chamber-wall" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#283338"/>
                <stop offset="54%" stop-color="#1d262a"/>
                <stop offset="100%" stop-color="#151c1f"/>
              </linearGradient>
              <radialGradient id="pr-chamber-glow" cx="50%" cy="6%" r="78%">
                <stop offset="0%" stop-color="#fff4d6" stop-opacity="0.62"/>
                <stop offset="42%" stop-color="#f8dfa4" stop-opacity="0.24"/>
                <stop offset="100%" stop-color="#f8dfa4" stop-opacity="0"/>
              </radialGradient>
              <radialGradient id="pr-nozzle-heat" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#f6ae3c" stop-opacity="0.72"/>
                <stop offset="100%" stop-color="#f6ae3c" stop-opacity="0"/>
              </radialGradient>
              <linearGradient id="pr-glass-sheen" x1="0" y1="0" x2="0.9" y2="1">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.2"/>
                <stop offset="42%" stop-color="#ffffff" stop-opacity="0.06"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="pr-handle-metal" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#d2dce0"/>
                <stop offset="60%" stop-color="#a5b2b8"/>
                <stop offset="100%" stop-color="#7f8c92"/>
              </linearGradient>
              <clipPath id="pr-door-clip">
                <path d="M48 56.8 L132 63.2 Q134 63.4 134 65.4 L134 182.4 Q134 184.4 132 184.2 L48 177.8 Q46 177.6 46 175.6 L46 58.6 Q46 56.6 48 56.8 Z"/>
              </clipPath>
            </defs>

            <!-- Soft Studio Plinth Contact Shadow -->
            <ellipse cx="114" cy="196" rx="75" ry="13" fill="url(#pr-floor-shadow)"/>

            <!-- Precision Rubber Feet -->
            <path d="M43 189 L57 190.1 L55.5 195.4 L44.5 194.5 Z" fill="#232a2e"/>
            <path d="M126 195.5 L140 196.6 L138.5 202 L127.5 201.1 Z" fill="#232a2e"/>
            <path d="M170 186.8 L183 182.4 L181.5 188 L171.2 191.5 Z" fill="#1b2124"/>

            <!-- Top Brushed Aluminum Roof Frame -->
            <path d="M82 24 L186 32 L142 47 L38 39 Z" fill="url(#pr-roof-metal)"/>
            <!-- Recessed Tinted Top Glass Lid -->
            <path d="M84 27 L171 33.7 L140 44.2 L53 37.5 Z" fill="url(#pr-roof-glass)" stroke="rgba(255,255,255,0.16)" stroke-width="0.7"/>
            <path d="M84 27 L124 30.1 L93 40.6 L53 37.5 Z" fill="rgba(255,255,255,0.06)"/>

            <!-- Right 3D Brushed Side Panel -->
            <path d="M142 47 L186 32 L186 179 Q186 182 183 183 L142 197 Z" fill="url(#pr-side-metal)"/>
            <!-- Signature Smoked Side Observation Window -->
            <path d="M150 61.5 Q150 59.5 152 58.8 L176 50.7 Q178 50 178 52 L178 97 Q178 99 176 99.7 L152 107.8 Q150 108.5 150 106.5 Z" fill="#1a2226" stroke="rgba(255,255,255,0.1)" stroke-width="0.75"/>
            <path d="M152 72 L176 63.8 L176 74 L152 82.2 Z" fill="rgba(255,255,255,0.045)"/>
            <!-- Subtle Lower Side Ventilation Louvers -->
            <path d="M152 162 L176 153.8 M152 168 L176 159.8 M152 174 L176 165.8" stroke="rgba(14,20,24,0.42)" stroke-width="1.35" stroke-linecap="round"/>

            <!-- Front Anodized Aluminum Chassis Bezel -->
            <path d="M38 39 L142 47 L142 197 L40.8 189.2 Q38 189 38 186.2 Z" fill="url(#pr-front-metal)"/>
            <!-- Machined Chamfer Specular Catchlights -->
            <line x1="38.5" y1="39.3" x2="141.6" y2="47.2" stroke="rgba(255,255,255,0.34)" stroke-width="0.9"/>
            <line x1="141.5" y1="47.5" x2="141.5" y2="196.4" stroke="rgba(255,255,255,0.22)" stroke-width="0.9"/>
            <line x1="142.2" y1="47" x2="185.6" y2="32.2" stroke="rgba(255,255,255,0.14)" stroke-width="0.8"/>
            <!-- Subtle Front Upper Brand Accent Line -->
            <path d="M111 52.2 L131 53.7" stroke="rgba(255,255,255,0.3)" stroke-width="1.9" stroke-linecap="round"/>

            <!-- Smoked Front Glass Door Frame -->
            <path d="M48 56.8 L132 63.2 Q134 63.4 134 65.4 L134 182.4 Q134 184.4 132 184.2 L48 177.8 Q46 177.6 46 175.6 L46 58.6 Q46 56.6 48 56.8 Z" fill="url(#pr-chamber-wall)" stroke="#2e383d" stroke-width="1.2"/>

            <!-- Chamber Precision Interior (Clipped to Glass Door) -->
            <g clip-path="url(#pr-door-clip)">
              <!-- Live Overhead Chamber Light Illumination -->
              <rect v-if="chamberLit" x="45" y="55" width="90" height="132" fill="url(#pr-chamber-glow)"/>
              <!-- Interior Depth Walls (Exact Parallel 3D Projection) -->
              <path d="M64 64 L134 69.4 M64 64 L64 169 L134 174.4 M46 177.6 L64 169" fill="none" stroke="rgba(255,255,255,0.065)" stroke-width="0.9"/>
              <!-- Twin Z-Axis Chrome Leadscrews -->
              <line x1="69" y1="65" x2="69" y2="169" stroke="rgba(210,224,230,0.12)" stroke-width="1.45"/>
              <line x1="120" y1="69" x2="120" y2="173" stroke="rgba(210,224,230,0.1)" stroke-width="1.35"/>

              <!-- Overhead LED Strip -->
              <path d="M55 60.5 L125 65.9 L125 68.1 L55 62.7 Z" :fill="chamberLit ? '#fff5d8' : '#39464c'"/>

              <!-- Upper Carbon XY Gantry Rails -->
              <path d="M46 76.5 L134 83.3" stroke="#445158" stroke-width="2.6"/>
              <path d="M46 82.8 L134 89.6" stroke="#354046" stroke-width="2"/>

              <!-- Precision Dual-Extruder Toolhead -->
              <path d="M82 71.2 L106 73.1 Q108 73.3 108 75.3 L108 98.2 Q108 100.2 106 100 L82 98.1 Q80 97.9 80 95.9 L80 73 Q80 71 82 71.2 Z" :fill="chamberLit ? '#54636a' : '#3e4a50'" stroke="rgba(255,255,255,0.18)" stroke-width="0.85"/>
              <!-- Cooling Duct Ring -->
              <circle cx="94" cy="85.8" r="6" fill="#232c31" stroke="#6d7e85" stroke-width="1.1"/>
              <circle cx="94" cy="85.8" r="2.1" :fill="info.printing ? '#49c6b4' : '#8598a0'"/>
              <!-- Dual Nozzle Tips -->
              <path d="M89.5 98.8 L91.5 99 L90.8 102.3 L90.1 102.2 Z M96.5 99.4 L98.5 99.6 L97.8 102.9 L97.1 102.8 Z" fill="#9fb0b7"/>
              <!-- Subtle Thermal Glow Under Hot Nozzle -->
              <ellipse v-if="anyNozzleHot" cx="94" cy="103.5" rx="13" ry="4.8" fill="url(#pr-nozzle-heat)"/>

              <!-- Textured PEI Build Plate / Heatbed (True Parallel 3D Slab) -->
              <path d="M65 145.5 L131 150.6 L117 158.6 L51 153.5 Z" :fill="chamberLit ? '#4c5960' : '#333f45'" stroke="rgba(255,255,255,0.12)" stroke-width="0.8"/>
              <path d="M51 153.5 L117 158.6 L117 162.8 L51 157.7 Z" fill="#222b2f"/>
              <path d="M117 158.6 L131 150.6 L131 154.8 L117 162.8 Z" fill="#1a2125"/>
              <!-- Heated Bed Edge Accent -->
              <path v-if="info.bed?.hot" d="M53 153.7 L116 158.5" stroke="#f2a93b" stroke-width="1.9" stroke-linecap="round" opacity="0.9"/>

              <!-- Crisp Specular Front Glass Reflection -->
              <path d="M77 58.9 L134 63.3 L103 182.1 L46 177.6 Z" fill="url(#pr-glass-sheen)"/>
              <path d="M46 124 L134 74 L134 89 L46 139 Z" fill="rgba(255,255,255,0.035)"/>
            </g>

            <!-- Flush Vertical Brushed Aluminum Door Handle + Soft Shadow -->
            <rect x="124.2" y="107" width="3.5" height="32" rx="1.75" fill="rgba(8,14,18,0.42)"/>
            <rect x="125.6" y="106" width="3.5" height="32" rx="1.75" fill="url(#pr-handle-metal)" stroke="rgba(16,24,28,0.28)" stroke-width="0.5"/>

            <!-- Sleek Flush Angled Touchscreen (Perspective-Matched to Top Bezel) -->
            <path d="M47 22.8 L79.5 25.3 Q82 25.5 81.6 28 L79.5 40.2 Q79.2 42.4 76.8 42.2 L46.2 39.8 Q43.8 39.6 44.2 37.2 L45.3 25 Q45.5 22.7 47 22.8 Z" fill="#232b2f" stroke="#76848a" stroke-width="0.9"/>
            <line x1="47.2" y1="23.4" x2="79.2" y2="25.9" stroke="rgba(255,255,255,0.26)" stroke-width="0.7"/>
            <path d="M47.8 25.2 L78.4 27.6 L76.7 39.5 L46.5 37.2 Z" fill="#131b1e"/>
            <!-- Mini Display Status Ring & Telemetry Bars -->
            <circle cx="55.2" cy="31.9" r="3.9" fill="none" :stroke="info.printing ? '#3ac2ae' : '#4a6066'" stroke-width="1.35"/>
            <circle cx="55.2" cy="31.9" r="1.2" :fill="info.printing ? '#80e2d2' : '#738b91'"/>
            <line x1="62.2" y1="29.4" x2="73.2" y2="30.2" stroke="#5f757b" stroke-width="1.35" stroke-linecap="round"/>
            <line x1="62" y1="33.1" x2="71.2" y2="33.8" stroke="#475a60" stroke-width="1.25" stroke-linecap="round"/>
            <line x1="61.7" y1="36.5" x2="68.5" y2="37" stroke="#3c4d52" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </div>

        <!-- Right Telemetry Column: Right Nozzle (Top) & Heatbed (Bottom) -->
        <div class="pr-therm-col right">
          <div
            v-if="rightNozzle"
            class="pr-therm right"
            :class="{hot: rightNozzle.hot, live: rightNozzle.active}"
            :aria-label="thermalAria(rightNozzle.label, rightNozzle.current, rightNozzle.unit, rightNozzle.target)"
          >
            <span class="pr-therm-label">
              <i v-if="rightNozzle.active" class="pr-therm-dot" aria-hidden="true"/>
              <span>{{rightNozzle.label}}</span>
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M5.2 2.6 H12.8 V6.6 L10.3 9.6 H7.7 L5.2 6.6 Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/>
                <path d="M6.2 12.2 Q5.4 13.8 6.2 15.2 M9 12.2 Q8.2 13.8 9 15.2 M11.8 12.2 Q11 13.8 11.8 15.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
              </svg>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{rightNozzle.current}}</span>
              <em class="pr-therm-unit">{{rightNozzle.unit}}</em>
            </div>
            <span v-if="hasActiveTarget(rightNozzle.target)" class="pr-therm-tgt">
              目标 {{rightNozzle.target}}°
            </span>
          </div>
          <span v-else class="pr-therm-spacer" aria-hidden="true"/>

          <div
            v-if="info.bed"
            class="pr-therm right"
            :class="{hot: info.bed.hot}"
            :aria-label="thermalAria('热床', info.bed.current, info.bed.unit, info.bed.target)"
          >
            <span class="pr-therm-label">
              <span>热床</span>
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M5.6 4.8 Q4.7 7.4 5.6 10 M9 4.8 Q8.1 7.4 9 10 M12.4 4.8 Q11.5 7.4 12.4 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                <line x1="2.6" y1="13.8" x2="15.4" y2="13.8" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>
              </svg>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{info.bed.current}}</span>
              <em class="pr-therm-unit">{{info.bed.unit}}</em>
            </div>
            <span v-if="hasActiveTarget(info.bed.target)" class="pr-therm-tgt">
              目标 {{info.bed.target}}°
            </span>
          </div>
        </div>
      </div>
    </section>

    <!-- 3. Tactile Quick Controls (Chamber Light + Live Camera + Printing Speed) -->
    <template v-if="hasControlsSection">
      <div v-if="lamp || cameraItem" class="pr-tile-grid" :class="{single: !(lamp && cameraItem)}">
        <button
          v-if="lamp"
          type="button"
          class="pr-card pr-ctrl-tile pr-lamp-tile"
          :class="{on: lamp.value === 'on'}"
          role="switch"
          aria-label="腔灯照明"
          :aria-checked="lamp.value === 'on'"
          :disabled="pending || !online || !['on', 'off'].includes(lamp.value)"
          @click="switchLamp"
        >
          <span class="pr-ctrl-ico lamp" :class="{on: lamp.value === 'on'}" aria-hidden="true">
            <Lightbulb :size="17" :stroke-width="1.75"/>
          </span>
          <span class="pr-ctrl-copy">
            <span class="pr-ctrl-title">照明</span>
            <small :class="{on: lamp.value === 'on'}">{{lamp.value === 'on' ? '已开启' : lamp.value === 'off' ? '已关闭' : '待确认'}}</small>
          </span>
          <span class="pr-switch" :data-on="lamp.value === 'on' ? 'true' : 'false'" aria-hidden="true"/>
        </button>

        <button
          v-if="cameraItem"
          type="button"
          class="pr-card pr-ctrl-tile pr-cam-tile"
          :class="{active: selected === 'camera'}"
          :aria-pressed="selected === 'camera'"
          :disabled="!online && selected !== 'camera'"
          @click="toggleMedia('camera')"
        >
          <span class="pr-ctrl-ico cam" :class="{active: selected === 'camera'}" aria-hidden="true">
            <Camera :size="17" :stroke-width="1.75"/>
          </span>
          <span class="pr-ctrl-copy">
            <span class="pr-ctrl-title">实时画面</span>
            <small :class="{active: selected === 'camera'}">{{selected === 'camera' ? '点击收起' : '查看舱内'}}</small>
          </span>
          <ChevronDown :size="15" :stroke-width="1.8" class="pr-ctrl-chev" :class="{open: selected === 'camera'}" aria-hidden="true"/>
        </button>
      </div>

      <!-- Inline Expanded Live Camera Preview -->
      <section v-if="selected === 'camera' && visible" class="pr-card pr-media-card">
        <div class="pr-media-head">
          <span>实时画面</span>
          <button type="button" class="pr-media-close" aria-label="收起实时画面" @click="selected = undefined">
            <X :size="14"/>
          </button>
        </div>
        <div class="pr-media-stage">
          <PrinterCamera v-if="cameraPath" :key="cameraPath" :entity-id="cameraItem!.id"/>
          <span v-else>摄像头暂不可用</span>
        </div>
      </section>

      <section v-if="speedChoices.length" class="pr-card pr-speed-card">
        <div class="pr-speed-head">
          <span class="pr-speed-title">打印速度</span>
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
    </template>

    <!-- 4. Filament & Spools (AMS 3D Spools + External Spools) -->
    <template v-if="amsGroups.length || singleSpools.length">
      <div class="pr-sec-head">
        <span>耗材</span>
      </div>

      <!-- 4a. AMS Units -->
      <section v-for="(acc, accIdx) in amsGroups" :key="acc.name" class="pr-card pr-ams-card">
        <div class="pr-ams-head">
          <div class="pr-ams-title">
            <span class="pr-ams-name">{{acc.name}}</span>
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

            <svg class="pr-spool-svg" viewBox="0 0 72 78" aria-hidden="true">
              <ellipse cx="36" cy="69" rx="21" ry="3.8" class="sp-shadow"/>
              <rect
                v-if="slot.active"
                x="24"
                y="58"
                width="4"
                height="16"
                rx="2"
                :fill="spoolFill(slot)"
              />
              <ellipse cx="19" cy="36" rx="8.4" ry="25.5" class="sp-flange-back"/>
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                :fill="spoolFill(slot)"
                class="sp-drum"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-cyl-shade)"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-flange-shadow)"
              />
              <ellipse cx="48.6" cy="36" rx="8.5" ry="25.5" class="sp-flange-edge"/>
              <ellipse cx="50.4" cy="36" rx="8.4" ry="25.5" class="sp-flange-front"/>
              <ellipse cx="50.4" cy="36" rx="4.6" ry="14" class="sp-hub-ring"/>
              <ellipse cx="50.4" cy="36" rx="2.5" ry="7.6" class="sp-core-hole"/>
              <text
                x="26"
                y="40.2"
                text-anchor="middle"
                class="sp-code"
                :fill="spoolInk(slot)"
              >{{spoolCode(accIdx, slot, slotIdx)}}</text>
              <circle
                v-if="slot.active"
                cx="26"
                cy="50.2"
                r="2.5"
                class="sp-active-dot"
              />
            </svg>

            <div class="pr-spool-foot">
              <small class="pr-spool-pct" :class="{live: slot.active, low: isLowSpool(slot)}">
                <template v-if="slot.active">在用</template>
                <template v-else-if="!slot.empty && slot.remain != null">{{slot.remain}}%</template>
                <template v-else>{{slot.empty ? '空槽' : '已载入'}}</template>
              </small>
              <div class="pr-spool-bar" :class="{empty: slot.empty || slot.remain == null}">
                <i
                  v-if="!slot.empty && slot.remain != null"
                  :class="{light: isLightFilament(slot.color)}"
                  :style="{width: Math.max(16, Math.min(100, slot.remain)) + '%', background: slot.color || 'var(--teal-600)'}"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 4b. External Spools Card -->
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
            <svg class="pr-spool-svg ext" viewBox="0 0 72 78" aria-hidden="true">
              <ellipse cx="36" cy="69" rx="21" ry="3.8" class="sp-shadow"/>
              <rect
                v-if="isSpoolLoaded(acc.slots[0])"
                x="24"
                y="58"
                width="4"
                height="16"
                rx="2"
                :fill="spoolFill(acc.slots[0])"
              />
              <ellipse cx="19" cy="36" rx="8.4" ry="25.5" class="sp-flange-back"/>
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                :fill="spoolFill(acc.slots[0])"
                class="sp-drum"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-cyl-shade)"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-flange-shadow)"
              />
              <ellipse cx="48.6" cy="36" rx="8.5" ry="25.5" class="sp-flange-edge"/>
              <ellipse cx="50.4" cy="36" rx="8.4" ry="25.5" class="sp-flange-front"/>
              <ellipse cx="50.4" cy="36" rx="4.6" ry="14" class="sp-hub-ring"/>
              <ellipse cx="50.4" cy="36" rx="2.5" ry="7.6" class="sp-core-hole"/>
              <text
                x="26"
                y="40.2"
                text-anchor="middle"
                class="sp-code ext"
                :fill="spoolInk(acc.slots[0])"
              >Ext</text>
            </svg>

            <div class="pr-ext-copy">
              <span class="pr-ext-side">{{shortExtName(acc.name)}}</span>
              <span class="pr-ext-mat" :class="{muted: !isSpoolLoaded(acc.slots[0])}">
                {{acc.slots[0]?.material || '空'}}
              </span>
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
  --pr-ink-title: #324448;
  --pr-ink-file: #3d5054;
  --pr-ink-body: #56686c;
  --pr-ink-muted: #829296;
  --pr-ink-soft: #9aa8ac;
  --pr-ok-ink: #2b7a72;
  --pr-warn-ink: #b27830;
  --pr-spool-empty: #cfd8db;
  --pr-spool-empty-ink: #5f7175;
  flex: none;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
}

.pr-sec-head {
  flex: none;
  padding: 2px 4px 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  letter-spacing: 0.02em;
}

.pr-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-body);
}

/* 1. Job Summary Card */
.pr-job-card {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: transform var(--t-fast) var(--ease-out), box-shadow var(--t-fast) ease;
}

.pr-job-card:has(.pr-job-main.interactive:active:not(:disabled)) {
  transform: scale(0.985);
}

.pr-job-card.open {
  box-shadow: inset 0 0 0 1.5px var(--teal-600), var(--shadow-xs);
}

.pr-job-main {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  min-width: 0;
}

.pr-job-main:active:not(:disabled) {
  transform: none;
}

.pr-thumb {
  width: 60px;
  height: 60px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  flex: none;
  padding: 1px;
}

.pr-thumb.empty {
  width: 48px;
  height: 48px;
  background: var(--surface-soft);
}

.pr-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 10px;
  display: block;
  filter: drop-shadow(0 4px 10px rgba(18, 42, 46, 0.13));
}

.pr-thumb-ph {
  color: var(--ink-muted);
  opacity: 0.72;
}

.pr-job-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.pr-job-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.pr-job-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  color: var(--pr-ink-body);
  flex: none;
}

.pr-job-status.running,
.pr-job-status.done {
  color: var(--pr-ok-ink);
}

.pr-job-status.paused {
  color: var(--pr-warn-ink);
}

.pr-job-status.warn {
  color: var(--danger-text);
}

.pr-status-dot {
  width: 5.5px;
  height: 5.5px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
}

.pr-status-dot.pulse {
  animation: pr-pulse 1.8s ease-in-out infinite;
}

@keyframes pr-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.42; transform: scale(0.8); }
}

.pr-job-sub {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--pr-ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pr-job-right {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
}

.pr-job-pct {
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--pr-ink-title);
}

.pr-job-pct em {
  font-style: normal;
  font-size: 11px;
  font-weight: 400;
  margin-left: 1px;
  color: var(--pr-ink-soft);
}

.pr-job-chev {
  color: var(--pr-ink-soft);
  flex: none;
  transition: transform 200ms var(--ease-out), color 180ms ease;
}

.pr-job-chev.open {
  transform: rotate(180deg);
  color: var(--pr-ok-ink);
}

.pr-job-name {
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.45;
  letter-spacing: -0.005em;
  color: var(--pr-ink-file);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.pr-job-name.single {
  display: block;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.pr-job-prog {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 1px;
}

.pr-job-track {
  flex: 1;
  min-width: 0;
  height: 4.5px;
  border-radius: 999px;
  background: rgba(25, 94, 90, 0.09);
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

.pr-job-layer {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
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
  animation: pr-reveal 180ms var(--ease-out);
}

@keyframes pr-reveal {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.pr-media-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pr-media-head span {
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-title);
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
  flex: 0 0 56px;
  height: 56px;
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

/* 2. Unified Hardware Studio Card (3D Printer + Symmetric Corner Thermal Telemetry) */
.pr-stage-card {
  padding: 13px 16px 12px;
  background:
    radial-gradient(ellipse 66% 74% at 50% 48%, rgba(231, 242, 240, 0.56) 0%, rgba(255, 255, 255, 0) 74%),
    #ffffff;
  overflow: hidden;
}

.pr-stage-card.lit {
  background:
    radial-gradient(ellipse 64% 72% at 50% 44%, rgba(252, 240, 214, 0.55) 0%, rgba(255, 255, 255, 0) 74%),
    #ffffff;
}

.pr-stage-grid {
  display: grid;
  grid-template-columns: minmax(74px, 1fr) auto minmax(74px, 1fr);
  align-items: stretch;
  gap: 6px;
}

.pr-chassis-wrap {
  display: grid;
  place-items: center;
}

.pr-chassis-svg {
  width: 162px;
  height: 160px;
  display: block;
  overflow: visible;
}

.pr-therm-col {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 10px 0 8px;
  gap: 14px;
  min-width: 0;
}

.pr-therm-col.left {
  align-items: flex-start;
  text-align: left;
}

.pr-therm-col.right {
  align-items: flex-end;
  text-align: right;
}

.pr-therm-spacer {
  flex: 1;
}

.pr-therm {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.pr-therm.right {
  align-items: flex-end;
}

.pr-therm-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.2;
  color: var(--pr-ink-muted);
  white-space: nowrap;
}

.pr-therm-ico {
  width: 13px;
  height: 13px;
  color: var(--pr-ink-soft);
  flex: none;
}

.pr-therm.hot .pr-therm-ico,
.pr-therm.hot .pr-therm-label {
  color: var(--pr-warn-ink);
}

.pr-therm.live .pr-therm-label {
  color: var(--pr-ok-ink);
}

.pr-therm-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--pr-ok-ink);
  flex: none;
}

.pr-therm-val-row {
  display: inline-flex;
  align-items: baseline;
  gap: 1.5px;
  font-variant-numeric: tabular-nums;
}

.pr-therm-val {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.08;
  letter-spacing: -0.025em;
  color: var(--pr-ink-title);
}

.pr-therm.hot .pr-therm-val {
  color: var(--pr-warn-ink);
}

.pr-therm-unit {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 400;
  color: var(--pr-ink-soft);
}

.pr-therm.hot .pr-therm-unit {
  color: var(--pr-warn-ink);
  opacity: 0.78;
}

.pr-therm-tgt {
  display: inline-flex;
  align-items: center;
  margin-top: 1px;
  padding: 1.5px 6px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--pr-warn-ink);
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* 3. Tactile Quick Control Tiles */
.pr-tile-grid {
  flex: none;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.pr-tile-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.pr-ctrl-tile {
  padding: 12px 12px;
  min-height: 60px;
  display: flex;
  align-items: center;
  gap: 9px;
  text-align: left;
  min-width: 0;
}

.pr-cam-tile.active {
  box-shadow: inset 0 0 0 1.5px var(--teal-600), var(--shadow-xs);
}

.pr-ctrl-ico {
  width: 34px;
  height: 34px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  background: var(--surface-soft);
  color: var(--pr-ink-body);
  flex: none;
  transition: background-color 180ms ease, color 180ms ease;
}

.pr-ctrl-ico.lamp.on {
  background: var(--amber-100);
  color: var(--pr-warn-ink);
}

.pr-ctrl-ico.cam.active {
  background: var(--ok-bg);
  color: var(--pr-ok-ink);
}

.pr-ctrl-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1.5px;
}

.pr-ctrl-title {
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.25;
  color: var(--pr-ink-title);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pr-ctrl-copy small {
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.25;
  color: var(--pr-ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pr-ctrl-copy small.on {
  color: var(--pr-warn-ink);
  font-weight: 500;
}

.pr-ctrl-copy small.active {
  color: var(--pr-ok-ink);
  font-weight: 500;
}

.pr-ctrl-chev {
  color: var(--pr-ink-soft);
  flex: none;
  transition: transform 200ms var(--ease-out), color 180ms ease;
}

.pr-ctrl-chev.open {
  transform: rotate(180deg);
  color: var(--pr-ok-ink);
}

/* Unified 栖光 Pill Switch */
.pr-switch {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  background: #dce3e5;
  flex: none;
  transition: background-color 180ms ease;
}

.pr-switch::after {
  content: '';
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.18);
  transition: transform 180ms var(--ease-out);
}

.pr-switch[data-on="true"] {
  background: var(--teal-700);
}

.pr-switch[data-on="true"]::after {
  transform: translateX(16px);
}

/* Printing Speed Card */
.pr-speed-card {
  padding: 12px 14px 14px;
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

.pr-speed-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-body);
}

.pr-speed-cur {
  font-size: 12px;
  font-weight: 500;
  color: var(--pr-ok-ink);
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
  min-height: 34px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-body);
}

.pr-speed-seg button.active {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

/* 4a. AMS 3D Spools Card */
.pr-ams-card {
  padding: 14px 14px 15px;
  display: flex;
  flex-direction: column;
  gap: 13px;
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

.pr-ams-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--pr-ink-title);
}

.pr-link-tag {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--teal-50);
  color: var(--pr-ok-ink);
  font-size: 11px;
  font-weight: 500;
}

.pr-dry-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--pr-warn-ink);
  font-size: 11px;
  font-weight: 500;
}

.pr-env-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--surface-soft);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--pr-ink-body);
  font-variant-numeric: tabular-nums;
}

.pr-env-bit {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.pr-hum-ico {
  color: #4b8ec7;
}

.pr-tmp-ico {
  color: var(--pr-warn-ink);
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
  gap: 4px;
  padding: 7px 2px 6px;
  border-radius: 14px;
  min-width: 0;
}

.pr-spool-item.active {
  background: var(--teal-50);
  box-shadow: inset 0 0 0 1px rgba(25, 94, 90, 0.14);
}

.pr-spool-item.empty {
  opacity: 0.56;
}

.pr-spool-mat {
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.015em;
  color: var(--pr-ink-body);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-spool-item.empty .pr-spool-mat {
  color: var(--pr-ink-muted);
}

.pr-spool-svg {
  width: min(60px, 100%);
  height: auto;
  aspect-ratio: 72 / 78;
  display: block;
  flex: none;
}

.pr-spool-svg.ext {
  width: 50px;
}

.sp-shadow {
  fill: rgba(18, 42, 46, 0.11);
}

.sp-flange-back {
  fill: #8d9ba0;
}

.sp-flange-edge {
  fill: #9aa7ac;
}

.sp-flange-front {
  fill: #dce4e7;
  stroke: rgba(18, 42, 46, 0.09);
  stroke-width: 0.65;
}

.sp-hub-ring {
  fill: #c1ccd0;
  stroke: rgba(255, 255, 255, 0.5);
  stroke-width: 0.6;
}

.sp-core-hole {
  fill: #5a686e;
}

.sp-drum {
  stroke: rgba(18, 42, 46, 0.12);
  stroke-width: 0.75;
}

.sp-code {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.sp-code.ext {
  font-size: 10px;
}

.sp-active-dot {
  fill: var(--teal-500);
  stroke: #ffffff;
  stroke-width: 1.25;
}

.pr-spool-foot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 100%;
}

.pr-spool-pct {
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.1;
  color: var(--pr-ink-muted);
  font-variant-numeric: tabular-nums;
}

.pr-spool-pct.live {
  color: var(--pr-ok-ink);
  font-weight: 500;
}

.pr-spool-pct.low {
  color: var(--pr-warn-ink);
  font-weight: 500;
}

.pr-spool-item.empty .pr-spool-pct {
  color: var(--pr-ink-soft);
  font-weight: 400;
}

.pr-spool-bar {
  width: 38px;
  height: 3.5px;
  border-radius: 999px;
  background: rgba(18, 42, 46, 0.085);
  overflow: hidden;
}

.pr-spool-bar.empty {
  background: rgba(18, 42, 46, 0.05);
}

.pr-spool-bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
}

.pr-spool-bar i.light {
  box-shadow: inset 0 0 0 0.75px rgba(18, 42, 46, 0.22);
}

/* 4b. External Spools Card */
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
  gap: 9px;
  padding: 4px 8px;
  min-width: 0;
}

.pr-ext-item:not(.loaded) .pr-spool-svg {
  opacity: 0.56;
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
  font-weight: 400;
  color: var(--pr-ink-muted);
}

.pr-ext-mat {
  font-size: 14px;
  font-weight: 500;
  color: var(--pr-ink-title);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-ext-mat.muted {
  color: var(--pr-ink-muted);
  font-weight: 400;
}

.pr-ext-badge {
  font-style: normal;
  margin-top: 2px;
  padding: 1.5px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  background: var(--surface-soft);
  color: var(--pr-ink-body);
}

.pr-ext-badge.live {
  background: var(--ok-bg);
  color: var(--pr-ok-ink);
}

@media (max-width: 374px) {
  .pr-stage-card {
    padding: 12px 12px 11px;
  }

  .pr-chassis-svg {
    width: 142px;
    height: 140px;
  }

  .pr-therm-val {
    font-size: 19px;
  }

  .pr-ctrl-tile {
    padding: 11px 11px;
    gap: 8px;
  }

  .pr-ctrl-ico {
    width: 32px;
    height: 32px;
    border-radius: 10px;
  }
}
</style>
