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
const dualNozzle = computed(() => !!(leftNozzle.value && rightNozzle.value))

const nozzleSizeLabel = computed(() => {
  const sizes = [...new Set(info.value.nozzles.map(n => n.size).filter(Boolean))]
  return sizes.length === 1 ? sizes[0] : ''
})

// Resolve loaded filament colors for extruder feed-tube accents
const leftFeedColor = computed(() => {
  const ext = singleSpools.value.find(g => /左|left/i.test(g.name))?.slots[0]
  if (ext && ext.color && !ext.empty) return ext.color
  const ams = amsGroups.value.find(g => g.connectedNozzle === 'left')
  const act = ams?.slots.find(s => s.active && s.color)
  return act?.color ?? (leftNozzle.value?.loaded ? 'var(--teal-600)' : '')
})

const rightFeedColor = computed(() => {
  const ext = singleSpools.value.find(g => /右|right/i.test(g.name))?.slots[0]
  if (ext && ext.color && !ext.empty) return ext.color
  const ams = amsGroups.value.find(g => g.connectedNozzle === 'right')
  const act = ams?.slots.find(s => s.active && s.color)
  return act?.color ?? (rightNozzle.value?.loaded ? 'var(--teal-600)' : '')
})

const hasControlsOrTelemetry = computed(() =>
  !!(info.value.nozzles.length || lamp.value || cameraItem.value || info.value.bed || info.value.chamber || speedChoices.value.length || info.value.speedText)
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

    <!-- 2. Device Status & Chamber Light -->
    <template v-if="hasControlsOrTelemetry">
      <div class="pr-sec-head">
        <span>设备状态</span>
      </div>

      <!-- 2a. Nozzle & Extruder Visual Card -->
      <section v-if="info.nozzles.length" class="pr-card pr-extruder-card">
        <div class="pr-card-head">
          <span>喷嘴和挤出机</span>
          <small v-if="nozzleSizeLabel" class="pr-spec-chip">{{nozzleSizeLabel}}</small>
        </div>

        <!-- Dual-Nozzle Layout (e.g. X2D / H2D) -->
        <div v-if="dualNozzle && leftNozzle && rightNozzle" class="pr-dual-stage">
          <div class="pr-nozzle-col" :class="{hot: leftNozzle.hot, active: leftNozzle.active}">
            <span class="pr-nozzle-tag">
              <i v-if="leftNozzle.active || leftNozzle.loaded" class="pr-nozzle-dot" :class="{live: leftNozzle.active}"/>
              {{leftNozzle.label}}
            </span>
            <strong class="pr-nozzle-val">{{leftNozzle.current}}</strong>
            <small class="pr-nozzle-sub">{{leftNozzle.target !== undefined ? `/${leftNozzle.target}${leftNozzle.unit}` : leftNozzle.unit}}</small>
          </div>

          <svg class="pr-head-svg" viewBox="0 0 88 94" aria-hidden="true">
            <!-- Left & Right PTFE Tubes -->
            <rect x="30" y="3" width="6" height="24" rx="3" class="hd-tube"/>
            <rect x="52" y="3" width="6" height="24" rx="3" class="hd-tube"/>
            <rect v-if="leftFeedColor" x="32" y="5" width="2" height="20" rx="1" :fill="leftFeedColor"/>
            <rect v-if="rightFeedColor" x="54" y="5" width="2" height="20" rx="1" :fill="rightFeedColor"/>
            <!-- Toolhead Upper Collar -->
            <rect x="24" y="22" width="40" height="8" rx="3" class="hd-collar"/>
            <!-- Main Dual-Extruder Housing -->
            <rect x="17" y="28" width="54" height="44" rx="10" class="hd-body"/>
            <!-- Center Split Seam -->
            <line x1="44" y1="30" x2="44" y2="70" class="hd-seam"/>
            <!-- Left & Right Fan Vent Rings -->
            <circle cx="31" cy="51" r="8.5" class="hd-vent"/>
            <circle cx="31" cy="51" r="3.2" class="hd-vent-hub"/>
            <circle cx="57" cy="51" r="8.5" class="hd-vent"/>
            <circle cx="57" cy="51" r="3.2" class="hd-vent-hub"/>
            <!-- Upper Brand Bar Detail -->
            <rect x="24" y="34" width="14" height="3.2" rx="1.6" class="hd-bar"/>
            <rect x="50" y="34" width="14" height="3.2" rx="1.6" class="hd-bar"/>
            <!-- Bottom Heatblock Carriage -->
            <rect x="23" y="71" width="42" height="7" rx="3" class="hd-collar"/>
            <!-- Left Nozzle Tip -->
            <path d="M28 78 L38 78 L35 88 L31 88 Z" class="hd-tip" :class="{hot: leftNozzle.hot}"/>
            <!-- Right Nozzle Tip -->
            <path d="M50 78 L60 78 L57 88 L53 88 Z" class="hd-tip" :class="{hot: rightNozzle.hot}"/>
          </svg>

          <div class="pr-nozzle-col" :class="{hot: rightNozzle.hot, active: rightNozzle.active}">
            <span class="pr-nozzle-tag">
              <i v-if="rightNozzle.active || rightNozzle.loaded" class="pr-nozzle-dot" :class="{live: rightNozzle.active}"/>
              {{rightNozzle.label}}
            </span>
            <strong class="pr-nozzle-val">{{rightNozzle.current}}</strong>
            <small class="pr-nozzle-sub">{{rightNozzle.target !== undefined ? `/${rightNozzle.target}${rightNozzle.unit}` : rightNozzle.unit}}</small>
          </div>
        </div>

        <!-- Single-Nozzle Fallback (X1C / P1S / A1 / Generic) -->
        <div v-else-if="singleNozzle" class="pr-single-stage">
          <svg class="pr-head-svg single" viewBox="0 0 64 84" aria-hidden="true">
            <rect x="29" y="3" width="6" height="20" rx="3" class="hd-tube"/>
            <rect x="14" y="21" width="36" height="42" rx="9" class="hd-body"/>
            <circle cx="32" cy="44" r="9.5" class="hd-vent"/>
            <circle cx="32" cy="44" r="3.5" class="hd-vent-hub"/>
            <rect x="20" y="63" width="24" height="6" rx="2.5" class="hd-collar"/>
            <path d="M27 69 L37 69 L34 79 L30 79 Z" class="hd-tip" :class="{hot: singleNozzle.hot}"/>
          </svg>
          <div class="pr-nozzle-col left" :class="{hot: singleNozzle.hot, active: singleNozzle.active}">
            <span class="pr-nozzle-tag">{{singleNozzle.label}}</span>
            <div class="pr-nozzle-inline">
              <strong class="pr-nozzle-val">{{singleNozzle.current}}</strong>
              <small class="pr-nozzle-sub">{{singleNozzle.target !== undefined ? `/${singleNozzle.target}${singleNozzle.unit}` : singleNozzle.unit}}</small>
            </div>
          </div>
        </div>
      </section>

      <!-- 2b. Quick Interactive Row (Chamber Lamp + Live Camera) -->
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

      <!-- 2c. Thermal Read-Only Tiles (Bed / Chamber) -->
      <div v-if="info.bed || info.chamber" class="pr-tile-grid" :class="{single: !(info.bed && info.chamber)}">
        <div v-if="info.bed" class="pr-card pr-tile">
          <span class="pr-tile-label">{{info.bed.label}}</span>
          <div class="pr-tile-thermal" :class="{hot: info.bed.hot}">
            <b>{{info.bed.current}}</b>
            <small>{{info.bed.target !== undefined ? `/${info.bed.target}${info.bed.unit}` : info.bed.unit}}</small>
          </div>
        </div>

        <div v-if="info.chamber" class="pr-card pr-tile">
          <span class="pr-tile-label">{{info.chamber.label}}</span>
          <div class="pr-tile-thermal" :class="{hot: info.chamber.hot}">
            <b>{{info.chamber.current}}</b>
            <small>{{info.chamber.target !== undefined ? `/${info.chamber.target}${info.chamber.unit}` : info.chamber.unit}}</small>
          </div>
        </div>
      </div>

      <!-- 2d. Printing Speed (Interactive Segmented Switch when select entity exists, clean row otherwise) -->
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

.pr-spec-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--ink-muted);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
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

/* 2a. Nozzle & Extruder Card */
.pr-extruder-card {
  padding: 13px 15px 15px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-dual-stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 2px 0;
}

.pr-single-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 22px;
  padding: 2px 0;
}

.pr-nozzle-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.pr-nozzle-col.left {
  align-items: flex-start;
}

.pr-nozzle-inline {
  display: flex;
  align-items: baseline;
  gap: 3px;
}

.pr-nozzle-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-muted);
  margin-bottom: 2px;
}

.pr-nozzle-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-muted);
  opacity: 0.65;
}

.pr-nozzle-dot.live {
  background: var(--teal-600);
  opacity: 1;
}

.pr-nozzle-val {
  font-size: 27px;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.025em;
  font-variant-numeric: tabular-nums;
  color: var(--ink-primary);
}

.pr-nozzle-col.hot .pr-nozzle-val {
  color: var(--amber-600);
}

.pr-nozzle-sub {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.pr-head-svg {
  width: 82px;
  height: 88px;
  flex: none;
}

.pr-head-svg.single {
  width: 62px;
  height: 80px;
}

.hd-tube {
  fill: #e3eaec;
  stroke: #c4d0d3;
  stroke-width: 1;
}

.hd-collar {
  fill: #cad5d8;
}

.hd-body {
  fill: #374a4f;
}

.hd-seam {
  stroke: rgba(255, 255, 255, 0.14);
  stroke-width: 1;
}

.hd-vent {
  fill: #243438;
  stroke: #5b7176;
  stroke-width: 1.4;
}

.hd-vent-hub {
  fill: #7f959a;
}

.hd-bar {
  fill: #5a7075;
}

.hd-tip {
  fill: #98a9ae;
  transition: fill 200ms ease;
}

.hd-tip.hot {
  fill: var(--amber-500);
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

.pr-tile-thermal {
  display: flex;
  align-items: baseline;
  gap: 2px;
  font-variant-numeric: tabular-nums;
}

.pr-tile-thermal b {
  font-size: 19px;
  font-weight: 700;
  line-height: 1.1;
  color: var(--ink-primary);
}

.pr-tile-thermal.hot b {
  color: var(--amber-600);
}

.pr-tile-thermal small {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-muted);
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
